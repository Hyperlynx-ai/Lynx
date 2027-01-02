"""A candidate's search document (chunk 6.1, ADR 0014).

What recruiters' searches are matched against: the candidate's profile
answers and their matching CV. Never their name or contact details, and never
what they told Lynx in chat: candidates agreed to recruiters seeing their
profile, their CV and their interview results, nothing more. Interview
results change often (scoring, reviews, sharing), so the search reads them
live instead of from here.

No network and no database: `document_from_rows` is pure.
"""

import hashlib
import re
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date
from typing import Any

from ..embeddings import embedding_settings
from ..jobs.countries import COUNTRY_NAMES

#: Bump when the document's wording changes, so every candidate is re-embedded.
DOCUMENT_VERSION = 1
MAX_SKILLS = 60
MAX_LANGUAGES = 20
SKILL_CHARS = 60
HEADLINE_CHARS = 200
SUMMARY_CHARS = 500
DOCUMENT_CHARS = 4000
#: Jobs, highlights per job and characters per highlight in the document.
EXPERIENCE_ITEMS = 6
HIGHLIGHTS = 2
HIGHLIGHT_CHARS = 160
MAX_YEARS = 60.0

VISA_WORDS = {
    "needs_sponsorship": "needs visa sponsorship",
    "has_permit": "has a work permit",
    "citizen": "citizen or permanent resident",
}

_MONTHS = {
    name: n
    for n, name in enumerate(
        ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1
    )
}
_ONGOING = re.compile(r"\b(present|current|currently|now|today|ongoing|date)\b", re.IGNORECASE)
_YEAR = re.compile(r"(?<!\d)(19[5-9]\d|20\d\d)(?!\d)")
_MONTH_YEAR = re.compile(r"(?<!\d)(\d{1,2})[/.\-](19[5-9]\d|20\d\d)(?!\d)")
_YEAR_MONTH = re.compile(r"(?<!\d)(19[5-9]\d|20\d\d)[/.\-](\d{1,2})(?!\d)")


def _month(value: Any, now: int, *, is_end: bool) -> int | None:
    """A CV date ("Mar 2022", "03/2022", "2022-03", "2016", "Present") as months
    since year 0. An empty end or "Present" is now; a year alone is mid-year."""
    raw = value.strip() if isinstance(value, str) else ""
    if not raw:
        return now if is_end else None
    if _ONGOING.search(raw) and not _YEAR.search(raw):
        return now if is_end else None
    for pattern, month_group, year_group in ((_MONTH_YEAR, 1, 2), (_YEAR_MONTH, 2, 1)):
        found = pattern.search(raw)
        if found and 1 <= int(found.group(month_group)) <= 12:
            return int(found.group(year_group)) * 12 + int(found.group(month_group)) - 1
    year = _YEAR.search(raw)
    if not year:
        return None
    for word in re.findall(r"[a-z]+", raw.lower()):
        if len(word) >= 3 and word[:3] in _MONTHS:
            return int(year.group(1)) * 12 + _MONTHS[word[:3]] - 1
    return int(year.group(1)) * 12 + 6


def years_of_experience(experience: Iterable[Any], today: date) -> float | None:
    """Years worked, from the CV's job dates. Jobs that overlap count once; jobs
    without a readable start are left out. None when no job has dates."""
    now = today.year * 12 + today.month - 1
    spans: list[tuple[int, int]] = []
    for item in experience:
        if not isinstance(item, dict):
            continue
        start = _month(item.get("start"), now, is_end=False)
        end = _month(item.get("end"), now, is_end=True)
        if start is None or end is None or start > now:
            continue
        end = min(end, now)
        if end >= start:
            spans.append((start, end))
    if not spans:
        return None
    spans.sort()
    months = 0
    first, last = spans[0]
    for start, end in spans[1:]:
        if start <= last:
            last = max(last, end)
        else:
            months += last - first
            first, last = start, end
    months += last - first
    return min(round(months / 12, 1), MAX_YEARS)


def _strings(values: Any) -> list[str]:
    if not isinstance(values, list):
        return []
    return [" ".join(v.split()) for v in values if isinstance(v, str) and v.strip()]


def _unique(values: Iterable[str], limit: int) -> list[str]:
    seen: dict[str, None] = {}
    for value in values:
        key = value.lower()[:SKILL_CHARS].strip()
        if key and key not in seen:
            seen[key] = None
        if len(seen) >= limit:
            break
    return list(seen)


def _country(code: str) -> str:
    names = COUNTRY_NAMES.get(code)
    return names[0].title() if names else code


def _items(cv: dict[str, Any], key: str) -> list[dict[str, Any]]:
    value = cv.get(key)
    return [item for item in value if isinstance(item, dict)] if isinstance(value, list) else []


@dataclass
class SearchDocument:
    """The searchable fields that come from the CV, and the text that is embedded."""

    headline: str | None = None
    skills: list[str] = field(default_factory=list)
    languages: list[str] = field(default_factory=list)
    years_experience: float | None = None
    text: str = ""

    def hash(self) -> str:
        return hashlib.sha256(
            f"{embedding_settings().model}\n{DOCUMENT_VERSION}\n{self.text}".encode()
        ).hexdigest()


def document_from_rows(
    candidate: dict[str, Any], cv: dict[str, Any], today: date
) -> SearchDocument:
    """The search document from the candidate's profile row and their CV data
    (CvData). Contact details and names in the CV are never read."""
    raw_basics = cv.get("basics")
    basics: dict[str, Any] = raw_basics if isinstance(raw_basics, dict) else {}
    experience = _items(cv, "experience")

    skills: list[str] = []
    for group in _items(cv, "skills"):
        skills += _strings(group.get("skills"))
    for project in _items(cv, "projects"):
        skills += _strings(project.get("technologies"))
    skills = _unique(skills, MAX_SKILLS)
    languages = _unique(
        (v for item in _items(cv, "languages") for v in _strings([item.get("name")])), MAX_LANGUAGES
    )

    headline = next(
        iter(_strings([basics.get("headline")] + [e.get("title") for e in experience[:1]])), None
    )
    years = years_of_experience(experience, today)

    jobs = []
    for item in experience[:EXPERIENCE_ITEMS]:
        role = " at ".join(_strings([item.get("title"), item.get("company")]))
        if not role:
            continue
        when = " to ".join(_strings([item.get("start"), item.get("end")]))
        notes = [h[:HIGHLIGHT_CHARS] for h in _strings(item.get("highlights"))[:HIGHLIGHTS]]
        jobs.append(
            role + (f" ({when})" if when else "") + (": " + "; ".join(notes) if notes else "")
        )
    education = [
        ", ".join(_strings([e.get("degree"), e.get("field"), e.get("institution")]))
        for e in _items(cv, "education")[:3]
    ]
    certifications = _strings([c.get("name") for c in _items(cv, "certifications")])[:10]
    summary = _strings([basics.get("summary")])
    visa = VISA_WORDS.get(candidate.get("visa_status") or "")

    lines = [
        _line("Target roles", _strings(candidate.get("target_roles"))),
        _line("Experience level", _strings([candidate.get("experience_level")])),
        _line("Education level", _strings([candidate.get("education_level")])),
        _line("Based in", _strings([candidate.get("current_location")])),
        _line("Wants to work in", [_country(c) for c in _strings(candidate.get("countries"))]),
        _line("Work authorization", [visa] if visa else []),
        _line("Headline", [headline[:HEADLINE_CHARS]] if headline else []),
        _line("Summary", [summary[0][:SUMMARY_CHARS]] if summary else []),
        f"Years of experience: {years:g}" if years is not None else "",
        _line("Skills", skills),
        ("Experience: " + " | ".join(jobs)) if jobs else "",
        ("Education: " + "; ".join(e for e in education if e)) if any(education) else "",
        _line("Languages", languages),
        _line("Certifications", certifications),
    ]
    return SearchDocument(
        headline=headline[:HEADLINE_CHARS] if headline else None,
        skills=skills,
        languages=languages,
        years_experience=years,
        text="\n".join(line for line in lines if line)[:DOCUMENT_CHARS],
    )


def _line(label: str, values: list[str]) -> str:
    return f"{label}: {', '.join(values)}" if values else ""
