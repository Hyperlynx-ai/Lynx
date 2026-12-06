"""Reporting back to apps/api with the interview's key (ADR 0013).

The agent never touches the database: it asks apps/api what the interview is
(kind, track, who the candidate is), says when it started, and sends the
transcript when it ends. apps/api checks the key against its hash.
"""

import asyncio
import logging
from dataclasses import dataclass
from typing import Literal

import httpx

from .job import InterviewJob

log = logging.getLogger("lynx.interview")

EndStatus = Literal["completed", "abandoned", "no_show", "failed"]


@dataclass(frozen=True)
class InterviewContext:
    kind: str
    track: str
    first_name: str | None
    minutes: int
    #: The candidate's LiveKit identity, the only participant Lynx listens to.
    candidate_identity: str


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

    async def _request(self, method: str, path: str, json: object = None) -> httpx.Response:
        """Up to three tries on network errors and 5xx; 4xx fails at once."""
        last: Exception | None = None
        for attempt in range(3):
            try:
                res = await self._client.request(method, path, json=json)
                if res.status_code < 500:
                    res.raise_for_status()
                    return res
                last = httpx.HTTPStatusError("server error", request=res.request, response=res)
            except httpx.TransportError as error:
                last = error
            if attempt < 2:
                await asyncio.sleep(self._retry_delay * (attempt + 1))
        assert last is not None
        raise last

    async def context(self) -> InterviewContext:
        data = (await self._request("GET", "/context")).json()
        return InterviewContext(
            kind=str(data["kind"]),
            track=str(data["track"]),
            first_name=data.get("firstName") or None,
            minutes=int(data["minutes"]),
            candidate_identity=str(data["candidateIdentity"]),
        )

    async def started(self, model: str) -> None:
        await self._request("POST", "/started", {"model": model})

    async def finished(
        self,
        status: EndStatus,
        transcript: list[dict[str, object]],
        duration_s: int,
        reason: str,
    ) -> None:
        await self._request(
            "POST",
            "/finished",
            {
                "status": status,
                "transcript": transcript,
                "durationS": max(0, duration_s),
                "reason": reason[:60],
            },
        )
