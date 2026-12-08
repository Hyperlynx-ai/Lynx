"""Reporting back to apps/api with the interview's key (ADR 0013).

The agent never touches the database: it asks apps/api what the interview is
(kind, track, who the candidate is, and for a job interview the job), says
when it started, and sends the transcript when it ends. apps/api checks the key against its hash.
"""

import asyncio
import logging
from dataclasses import dataclass
from typing import Any, Literal

import httpx

from .job import InterviewJob

log = logging.getLogger("lynx.interview")

EndStatus = Literal["completed", "abandoned", "no_show", "failed"]

#: services/ai tries up to three models (25 s each) before giving up.
PLAN_TIMEOUT_SECONDS = 120.0


@dataclass(frozen=True)
class InterviewContext:
    kind: str
    track: str
    first_name: str | None
    minutes: int
    #: The candidate's LiveKit identity, the only participant Lynx listens to.
    candidate_identity: str
    #: The job a job-track interview is for (5.7); None on other tracks.
    job_title: str | None = None
    job_company: str | None = None


class LynxApi:
    def __init__(
        self,
        job: InterviewJob,
        transport: httpx.AsyncBaseTransport | None = None,
        retry_delay: float = 2.0,
    ) -> None:
        self._job = job
        self._retry_delay = retry_delay
        self._client = httpx.AsyncClient(
            base_url=f"{job.api_url}/agent/interviews/{job.interview_id}",
            headers={"Authorization": f"Bearer {job.key}"},
            timeout=httpx.Timeout(15.0),
            transport=transport,
        )

    async def aclose(self) -> None:
        await self._client.aclose()

    async def _request(
        self,
        method: str,
        path: str,
        json: object = None,
        tries: int = 3,
        http_timeout_s: float | None = None,
    ) -> httpx.Response:
        """Up to `tries` tries on network errors and 5xx; 4xx fails at once."""
        last: Exception | None = None
        for attempt in range(tries):
            try:
                res = await self._client.request(
                    method, path, json=json, timeout=http_timeout_s or httpx.USE_CLIENT_DEFAULT
                )
                if res.status_code < 500:
                    res.raise_for_status()
                    return res
                last = httpx.HTTPStatusError("server error", request=res.request, response=res)
            except httpx.TransportError as error:
                last = error
            if attempt < tries - 1:
                await asyncio.sleep(self._retry_delay * (attempt + 1))
        assert last is not None
        raise last

    async def context(self) -> InterviewContext:
        data = (await self._request("GET", "/context")).json()
        job = data.get("job") or {}
        return InterviewContext(
            kind=str(data["kind"]),
            track=str(data["track"]),
            first_name=data.get("firstName") or None,
            minutes=int(data["minutes"]),
            candidate_identity=str(data["candidateIdentity"]),
            job_title=job.get("title") or None,
            job_company=job.get("company") or None,
        )

    async def plan(self, http_timeout_s: float = PLAN_TIMEOUT_SECONDS) -> dict[str, Any]:
        """The questions services/ai planned from the candidate's CV and profile
        (5.3). One try only: each try is an AI call on the candidate's daily cap."""
        res = await self._request("GET", "/plan", tries=1, http_timeout_s=http_timeout_s)
        return dict(res.json()["plan"])

    async def started(self, model: str) -> None:
        await self._request("POST", "/started", {"model": model})

    async def finished(
        self,
        status: EndStatus,
        transcript: list[dict[str, object]],
        duration_s: int,
        reason: str,
        plan: dict[str, Any] | None = None,
    ) -> None:
        body: dict[str, Any] = {
            "status": status,
            "transcript": transcript,
            "durationS": max(0, duration_s),
            "reason": reason[:60],
        }
        if plan is not None:
            body["plan"] = plan
        await self._request("POST", "/finished", body)
