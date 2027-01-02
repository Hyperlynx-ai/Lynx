"""The nightly run: drafts that are due, for customers whose form is complete.

    python -m lynx_ai.results                       # everything that is due
    python -m lynx_ai.results --customer <enrolment id>

GitHub Actions runs it several times a night (.github/workflows/results.yml).
public.draft_states() says what is due. A draft that fails is tried again on the
next run, three times in all. When the AI provider refuses every request (no
credit left, say), the run stops and that counts against no draft. Prints counts
only (workflow logs are public).
"""

import argparse
import asyncio
import json
import os
import time
from collections import Counter
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Literal

from sqlalchemy import Engine, text

from ..cv import CvData
from ..db import get_engine
from ..tasks import Usage, log_calls, provider_refuses
from .cv import cv_writer
from .facts import Customer, Form, Question
from .linkedin import linkedin_writer
from .roadmap import roadmap_writer
from .write import Writer, Written, write

#: Documents written at the same time.
AT_ONCE = 4
#: One document's share: three drafts and three checks, each with a slow model.
DOCUMENT_SECONDS = 900.0
#: One run never looks at more than this.
MOST = 500

Kind = Literal["cv", "linkedin", "roadmap"]


@dataclass(frozen=True)
class Due:
    enrolment_id: str
    kind: Kind
    #: The posting a CV is for, counted from 1; 0 for the others.
    target: int
    facts_at: datetime


def writer_for(customer: Customer, due: Due) -> Writer[Any]:
    if due.kind == "cv":
        return cv_writer(customer, due.target - 1)
    return linkedin_writer(customer) if due.kind == "linkedin" else roadmap_writer(customer)


class Results:
    def __init__(self, engine: Engine) -> None:
        self.engine = engine
        #: The AI provider refuses everything: no use in going on.
        self.refused = False

    def due(self, enrolment_id: str | None) -> list[Due]:
        with self.engine.connect() as conn:
            rows = conn.execute(
                text(
                    "select enrolment_id::text, kind, target, facts_at"
                    " from public.draft_states(cast(:customer as uuid)) where state = 'due'"
                    " order by due_at, enrolment_id, kind, target limit :most"
                ),
                {"customer": enrolment_id, "most": MOST},
            )
            return [Due(**row) for row in rows.mappings()]

    def customer(self, enrolment_id: str) -> tuple[str, Customer]:
        """Their account's id, and what we know about them."""
        with self.engine.connect() as conn:
            row = (
                conn.execute(
                    text(
                        "select user_id::text, answers, cv_data, linkedin_data"
                        " from public.intakes where enrolment_id = :id"
                    ),
                    {"id": enrolment_id},
                )
                .mappings()
                .one()
            )
            asked = conn.execute(
                text(
                    "select question, answer from public.intake_questions"
                    " where enrolment_id = :id and answer is not null order by asked_at"
                ),
                {"id": enrolment_id},
            )
            answers = [Question(question=q, answer=a) for q, a in asked.tuples()]
        return row["user_id"], Customer(
            form=Form.model_validate(row["answers"]),
            cv=CvData.model_validate(row["cv_data"]),
            linkedin=CvData.model_validate(row["linkedin_data"] or {}),
            answers=answers,
        )

    def keep(self, due: Due, written: Written) -> bool:
        """False when the customer told us something new in the meantime."""
        with self.engine.begin() as conn:
            kept = conn.execute(
                text(
                    "select public.draft_add(cast(:id as uuid), :kind, cast(:target as smallint),"
                    " :facts_at, cast(:data as jsonb), cast(:checks as jsonb), :open)"
                ),
                {
                    "id": due.enrolment_id,
                    "kind": due.kind,
                    "target": due.target,
                    "facts_at": due.facts_at,
                    "data": written.document.model_dump_json(),
                    "checks": json.dumps([check.model_dump() for check in written.checks]),
                    "open": written.open,
                },
            ).scalar()
        return kept is not None

    def failed(self, due: Due) -> None:
        with self.engine.begin() as conn:
            conn.execute(
                text(
                    "select public.draft_failed(cast(:id as uuid), :kind,"
                    " cast(:target as smallint), :facts_at)"
                ),
                {
                    "id": due.enrolment_id,
                    "kind": due.kind,
                    "target": due.target,
                    "facts_at": due.facts_at,
                },
            )

    def log(self, user_id: str, usages: list[Usage], failed: str | None = None) -> None:
        log_calls(self.engine, user_id, usages, failed)

    async def draft(self, due: Due) -> str:
        """Writes one document, and says how it went."""
        try:
            user_id, customer = self.customer(due.enrolment_id)
            writer = writer_for(customer, due)
            try:
                async with asyncio.timeout(DOCUMENT_SECONDS):
                    written = await write(writer)
            except Exception:
                self.log(user_id, [], failed=writer.task)
                raise
            self.log(user_id, written.usages)
            if not self.keep(due, written):
                return "outdated"
            return "to look at" if written.open else "clean"
        except Exception as error:  # one document must not stop the others; no details logged
            if provider_refuses(error):
                self.refused = True
                return "refused"
            self.failed(due)
            return "failed"

    async def draft_all(self, waiting: list[Due], budget_s: float) -> Counter[str]:
        """Writes AT_ONCE documents at a time, and starts none after the time budget
        or once the AI provider refuses."""
        done: Counter[str] = Counter()
        until = time.monotonic() + budget_s
        left = iter(waiting)

        async def worker() -> None:
            for due in left:
                if self.refused or time.monotonic() > until:
                    return
                done[await self.draft(due)] += 1

        await asyncio.gather(*(worker() for _ in range(AT_ONCE)))
        return done


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m lynx_ai.results")
    parser.add_argument("--customer", help="only this enrolment")
    parser.add_argument("--minutes", type=float, default=40, help="time budget (default 40)")
    args = parser.parse_args(argv)

    if not os.environ.get("GOOGLE_API_KEY"):
        print("Skipped: GOOGLE_API_KEY is not set.")
        return 0
    results = Results(get_engine())
    waiting = results.due(args.customer)
    done = asyncio.run(results.draft_all(waiting, args.minutes * 60))
    print(
        f"{len(waiting)} drafts due: {done['clean']} written without open points,"
        f" {done['to look at']} with some, {done['outdated']} outdated before they were done,"
        f" {done['failed']} failed,"
        f" {len(waiting) - done.total() + done['refused']} left for the next run."
    )
    if results.refused:
        print("Stopped: the AI provider refuses our requests. Check its credit and its key.")
        return 1
    return 1 if done["failed"] and done["failed"] == done.total() else 0
