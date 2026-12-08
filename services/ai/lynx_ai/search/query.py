"""Reading a recruiter's candidate search (chunk 6.2, ADR 0014).

A recruiter types a plain query, such as "React developer in Dubai or Berlin,
3+ years, verified". `read_query` reads it without an AI model, so it is fast,
free and the same every time:

- the countries it names (by country or city) become a country filter;
- "3+ years", "at least 5 years", "2-4 years of experience" become a minimum;
- "verified" asks for Lynx Verified candidates only;
- words about age, gender, family, religion, nationality, health or looks
  are dropped and reported back, because a search may never use them (policy
  AI-05); the search documents hold none of these anyway.

What is left is embedded as a search query (`POST /v1/search/query`). If the
embedding service fails, the endpoint still answers, without an embedding,
and apps/api falls back to keywords.
"""

import os
import re
import time
from dataclasses import dataclass, field
from typing import Annotated

import httpx
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from ..jobs.countries import country_mentions
from ..jobs.embed import DIMENSIONS, MODEL, URL
from ..security import require_service_token
from ..tasks import Usage

MAX_YEARS = 50
#: A search's embedding has to arrive quickly: one try, a short timeout.
EMBED_TIMEOUT_S = 8.0

_UNIT = r"(?:years?|yrs?)"
_NOT_AGE = r"(?![\s-]*old)"
_NUMBER = r"(\d{1,2}(?:\.\d)?)"
#: "of experience" after a number of years.
_TAIL = r"(?:'|’)?(?:\s+of)?(?:\s+(?:experience|exp)\b)?"
_AT_LEAST = r"\b(?:at\s+least|min(?:imum)?\.?(?:\s+of)?|more\s+than|over)\s+"
#: Ways to say a minimum of years; group 1 is the number. The phrase is removed.
_YEARS: list[re.Pattern[str]] = [
    re.compile(rf"{_NUMBER}\s*(?:-|–|to)\s*\d{{1,2}}\s*{_UNIT}{_NOT_AGE}{_TAIL}", re.I),
    re.compile(rf"{_NUMBER}\s*\+\s*{_UNIT}?{_NOT_AGE}{_TAIL}", re.I),
    re.compile(rf"{_AT_LEAST}{_NUMBER}\s*{_UNIT}{_NOT_AGE}{_TAIL}", re.I),
    re.compile(rf"{_NUMBER}\s*{_UNIT}(?:'|’)?(?:\s+of)?\s+(?:experience|exp)\b", re.I),
]
_VERIFIED = re.compile(r"\b(?:lynx[\s-]+)?verified(?:\s+only)?\b", re.I)

#: Words a search may not use, by what they are about. Matched as whole words.
PROTECTED: dict[str, list[str]] = {
    "age": [
        r"(?:(?:under|below|over|above)\s+)?\d{1,2}\s*(?:(?:-|–|to)\s*\d{1,2}\s*)?(?:years?|yrs?)[\s-]*old",
        r"aged?\s*:?\s*\d{1,2}(?:\s*(?:-|–|to)\s*\d{1,2})?",
        r"(?:younger|older)\s+than\s+\d{1,2}",
        r"(?:under|below|over|above)\s+(?:the\s+)?age\s+(?:of\s+)?\d{1,2}",
        r"young(?:er)?",
        r"youthful",
        r"old(?:er)?",
        r"elderly",
        r"millennials?",
        r"gen\s*z",
        r"boomers?",
    ],
    "gender": [
        r"male",
        r"female",
        r"m[ae]n",
        r"wom[ae]n",
        r"lad(?:y|ies)",
        r"girls?",
        r"boys?",
        r"guys?",
        r"gentlem[ae]n",
        r"gender",
        r"pregnan(?:t|cy)",
        r"maternity",
    ],
    "family": [
        r"married",
        r"unmarried",
        r"divorced",
        r"widowed",
        r"marital(?:\s+status)?",
        r"(?:no\s+)?(?:children|kids)",
        r"childless",
        r"mothers?",
        r"fathers?",
    ],
    "religion": [
        r"religion",
        r"religious",
        r"muslims?",
        r"christians?",
        r"catholics?",
        r"hindus?",
        r"jewish",
        r"jews?",
        r"sikhs?",
        r"buddhists?",
        r"atheists?",
    ],
    "nationality": [
        r"nationality",
        r"nationals?",
        r"ethnic(?:ity)?",
        r"race",
        r"caucasian",
        r"indians?",
        r"pakistanis?",
        r"bangladeshis?",
        r"filipin[oa]s?",
        r"nepal(?:i|ese)",
        r"sri\s+lankans?",
        r"egyptians?",
        r"emiratis?",
        r"europeans?",
        r"africans?",
        r"westerners?",
        r"native\s+(?:english\s+)?speakers?",
    ],
    "health": [r"disabled", r"disabilit(?:y|ies)", r"handicapped"],
    "looks": [
        r"attractive",
        r"good[\s-]looking",
        r"pretty",
        r"handsome",
        r"beautiful",
        r"slim",
        r"appearance",
        r"height",
        r"weight",
        r"photo",
    ],
}
_PROTECTED = re.compile(
    r"(?<![\w-])(" + "|".join(p for words in PROTECTED.values() for p in words) + r")(?![\w-])",
    re.I,
)
#: Words left dangling once a place is taken out ("developer in Dubai or Berlin").
_PLACE_LEAD = re.compile(
    r"(?:\b(?:based|located|living|currently|willing\s+to\s+work|open\s+to\s+work|"
    r"who\s+want\s+to\s+work|wanting\s+to\s+work)\s+)?\b(?:in|from|near|around|within|for|to)\s*$",
    re.I,
)
_JOINERS = re.compile(r"(?:^|(?<=[\s,;/]))(?:or|and|&|also|plus)(?=$|[\s,;/])", re.I)
_FILLER = r"(?:with|in|of|for|from|at|who|has|having|and|or|a|an|the)"
_LEADING_FILLER = re.compile(rf"(?:(?<=^)|(?<=[,;/]))\s*(?:{_FILLER}\s+)+", re.I)
_TRAILING_FILLER = re.compile(rf"(?:\s+{_FILLER})+\s*(?=$|[,;/])", re.I)


@dataclass
class ReadQuery:
    """What a search query asks for, read without an AI model."""

    text: str
    countries: list[str] = field(default_factory=list)
    min_years: float | None = None
    verified_only: bool = False
    ignored: list[str] = field(default_factory=list)


def _tidy(text: str) -> str:
    text = _JOINERS.sub(" ", text)
    text = re.sub(r"\s*([,;/])(?:\s*[,;/])+", r"\1", text)
    text = re.sub(r"\s+", " ", text).strip(" ,;/-.")
    text = _TRAILING_FILLER.sub("", _LEADING_FILLER.sub("", text))
    text = re.sub(r"\s+([,;/])", r"\1", text)
    return re.sub(r"\s+", " ", text).strip(" ,;/-.")


def read_query(query: str) -> ReadQuery:
    """Countries, minimum years, "verified" and protected words, taken out of
    the query; what remains is what the candidate's experience is matched on."""
    text = " ".join(query.split())

    ignored = list(dict.fromkeys(m.group(1).lower() for m in _PROTECTED.finditer(text)))
    text = _PROTECTED.sub(" ", text)

    min_years: float | None = None
    for pattern in _YEARS:
        for match in pattern.finditer(text):
            value = min(float(match.group(1)), MAX_YEARS)
            min_years = value if min_years is None else max(min_years, value)
        text = pattern.sub(" ", text)

    verified_only = bool(_VERIFIED.search(text))
    text = _VERIFIED.sub(" ", text)

    countries: list[str] = []
    pieces: list[str] = []
    last = 0
    for start, end, code in country_mentions(text):
        countries.append(code)
        before = text[last:start]
        pieces.append(_PLACE_LEAD.sub("", before.rstrip()) + " ")
        last = end
    pieces.append(text[last:])
    text = _tidy("".join(pieces))

    return ReadQuery(
        text=text,
        countries=list(dict.fromkeys(countries)),
        min_years=int(min_years) if min_years is not None and min_years.is_integer() else min_years,
        verified_only=verified_only,
        ignored=ignored,
    )


router = APIRouter(prefix="/v1/search", dependencies=[Depends(require_service_token)])


class QueryRequest(BaseModel):
    query: str = Field(max_length=300)


class QueryResponse(BaseModel):
    text: str
    countries: list[str]
    min_years: float | None
    verified_only: bool
    ignored: list[str]
    #: 768 numbers, or null when there was nothing to embed or the service failed.
    embedding: list[float] | None
    usage: Usage


class QueryEmbedder:
    """Embeds one search query. Tests replace it."""

    async def __call__(self, text: str) -> list[float] | None:
        key = os.environ.get("NVIDIA_API_KEY")
        if not key or not text:
            return None
        try:
            async with httpx.AsyncClient(timeout=EMBED_TIMEOUT_S) as http:
                response = await http.post(
                    URL,
                    headers={"Authorization": f"Bearer {key}"},
                    json={
                        "model": MODEL,
                        "input": [text],
                        "input_type": "query",
                        "dimensions": DIMENSIONS,
                        "encoding_format": "float",
                        "truncate": "END",
                    },
                )
            if response.status_code != 200:
                return None
            values = response.json()["data"][0]["embedding"]
        except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError):
            return None
        return values if isinstance(values, list) and len(values) == DIMENSIONS else None


def get_query_embedder() -> QueryEmbedder:
    return QueryEmbedder()


@router.post("/query")
async def search_query(
    body: QueryRequest,
    embedder: Annotated[QueryEmbedder, Depends(get_query_embedder)],
) -> QueryResponse:
    started = time.perf_counter()
    read = read_query(body.query)
    embedding = await embedder(read.text)
    return QueryResponse(
        text=read.text,
        countries=read.countries,
        min_years=read.min_years,
        verified_only=read.verified_only,
        ignored=read.ignored,
        embedding=embedding,
        usage=Usage(
            task="candidate_query",
            model=MODEL if embedding else "none",
            input_tokens=0,
            output_tokens=0,
            latency_ms=int((time.perf_counter() - started) * 1000),
            cost_usd=None,
        ),
    )
