"""candidate_rerank: Lynx's second look at a recruiter's top results (6.2).

The first ranking is by meaning (embeddings) or keywords and arrives at
once. apps/api then sends the top candidates' search documents (no names, no
contact details: see document.py) with the recruiter's query, and, for "Find
candidates for this job", the job's title and description. The model returns
a fit (0-100) and one line on why for each candidate, by number; apps/api
re-orders the top results with it (`POST /v1/search/rerank`).

Protected words never reach the model: apps/api sends the query as
read_query left it.
"""

from typing import Annotated, Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from pydantic_ai import Agent

from ..security import require_service_token
from ..tasks import Usage, make_agent, run_task

MAX_CANDIDATES = 30
DOCUMENT_CHARS = 4000

router = APIRouter(prefix="/v1/search", dependencies=[Depends(require_service_token)])


class CandidateFit(BaseModel):
    candidate: int = Field(description="The candidate's number in the list")
    fit: int = Field(ge=0, le=100)
    reason: str = Field(max_length=300)


class CandidateRerank(BaseModel):
    items: list[CandidateFit]


class RerankJob(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=6000)


class RerankRequest(BaseModel):
    query: str = Field(default="", max_length=300)
    job: RerankJob | None = None
    #: Search documents in their first-ranking order.
    candidates: list[str] = Field(min_length=1, max_length=MAX_CANDIDATES)


class RerankResponse(BaseModel):
    items: list[CandidateFit]
    usage: Usage


def rerank_input(body: RerankRequest) -> str:
    parts = [f"<search>\n{body.query.strip() or '(no words: filters only)'}\n</search>"]
    if body.job:
        description = " ".join(body.job.description.split())[:3000]
        parts.append(f"<job>\nTitle: {body.job.title}\n{description}\n</job>")
    listing = [
        f"{i}. " + " | ".join(line.strip() for line in doc[:DOCUMENT_CHARS].splitlines() if line)
        for i, doc in enumerate(body.candidates, 1)
    ]
    parts.append("<candidates>\n" + "\n".join(listing) + "\n</candidates>")
    return "\n\n".join(parts)


def keep_valid(output: CandidateRerank, count: int) -> list[CandidateFit]:
    """One verdict per listed number, in list order; others dropped."""
    seen: dict[int, CandidateFit] = {}
    for item in output.items:
        if 1 <= item.candidate <= count and item.candidate not in seen:
            seen[item.candidate] = CandidateFit(
                candidate=item.candidate, fit=item.fit, reason=" ".join(item.reason.split())
            )
    return [seen[n] for n in sorted(seen)]


def get_candidate_rerank_agent() -> Agent[None, CandidateRerank]:
    """The re-ranking agent. Tests replace it."""
    return make_agent("candidate_rerank", CandidateRerank)


@router.post("/rerank")
async def candidate_rerank(
    body: RerankRequest,
    agent: Annotated[Any, Depends(get_candidate_rerank_agent)],
) -> RerankResponse:
    output, usage = await run_task("candidate_rerank", agent, rerank_input(body))
    return RerankResponse(items=keep_valid(output, len(body.candidates)), usage=usage)
