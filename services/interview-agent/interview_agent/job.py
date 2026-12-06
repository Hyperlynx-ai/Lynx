"""The job apps/api hands the agent when it dispatches it (ADR 0013).

apps/api creates the interview, then dispatches this agent to the room with
job metadata: the interview's id, the API to report back to, and a
per-interview key. Dispatch metadata goes only to the agent (never into the
candidate's token), and only someone with the LiveKit API secret can
dispatch, but the agent still checks the address against an allowlist before
sending the key anywhere.
"""

import json
import re
from dataclasses import dataclass
from urllib.parse import urlsplit

from .config import host_allowed

_UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
_KEY = re.compile(r"^[A-Za-z0-9_-]{32,128}$")


@dataclass(frozen=True)
class InterviewJob:
    interview_id: str
    api_url: str
    key: str

    def __repr__(self) -> str:  # never print the key
        return f"InterviewJob(interview_id={self.interview_id!r}, api_url={self.api_url!r})"


def parse_job_metadata(raw: str, allowed_hosts: tuple[str, ...]) -> InterviewJob:
    """Reads and checks the dispatch metadata. Raises ValueError if anything is off."""
    try:
        data = json.loads(raw or "")
    except json.JSONDecodeError as error:
        raise ValueError("job metadata isn't JSON") from error
    if not isinstance(data, dict):
        raise ValueError("job metadata isn't an object")

    interview_id = str(data.get("interview_id") or "").lower()
    if not _UUID.match(interview_id):
        raise ValueError("job metadata has no valid interview_id")

    key = str(data.get("key") or "")
    if not _KEY.match(key):
        raise ValueError("job metadata has no valid key")

    url = urlsplit(str(data.get("api_url") or ""))
    host = url.hostname or ""
    local = host in {"localhost", "127.0.0.1"}
    if url.scheme not in (("http", "https") if local else ("https",)):
        raise ValueError("api_url must use https (http only for localhost)")
    if not host or not host_allowed(host, allowed_hosts):
        raise ValueError(f"api_url host {host!r} is not allowed")
    if url.query or url.fragment or url.username or url.password:
        raise ValueError("api_url must be a plain base URL")
    base = f"{url.scheme}://{url.netloc}{url.path.rstrip('/')}"
    return InterviewJob(interview_id=interview_id, api_url=base, key=key)
