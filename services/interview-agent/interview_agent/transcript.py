"""The interview transcript, as the agent hears and says it."""

import time
from collections.abc import Callable
from typing import Literal

Role = Literal["interviewer", "candidate"]

#: The model's roles mapped to ours; anything else (system, tools) is left out.
ROLES: dict[str, Role] = {"assistant": "interviewer", "user": "candidate"}

MAX_ENTRIES = 400
MAX_TEXT = 4000


class Transcript:
    """Collects turns with their time from the start of the interview, in seconds."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._start = clock()
        self._entries: list[dict[str, object]] = []

    def add(self, model_role: str, text: str | None) -> None:
        role = ROLES.get(model_role)
        text = (text or "").strip()
        if role is None or not text or len(self._entries) >= MAX_ENTRIES:
            return
        at = round(self._clock() - self._start, 1)
        self._entries.append({"role": role, "text": text[:MAX_TEXT], "at": at})

    def elapsed(self) -> float:
        return self._clock() - self._start

    def entries(self) -> list[dict[str, object]]:
        return list(self._entries)

    def __len__(self) -> int:
        return len(self._entries)
