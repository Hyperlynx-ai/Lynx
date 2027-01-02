"""core_cv: one CV for one job posting.

The model writes the headline, the summary, the bullets and the order of the
skills. Names, employers, titles, dates, schools and certificates are put in by
code, from the form and the CV, so they can't come out different.
"""

import re

from pydantic import BaseModel, Field

from ..cv import Basics, CvData, Experience, Link, SkillGroup
from .check import Statement
from .documents import CvDraft
from .facts import (
    ASKED,
    Customer,
    Line,
    certificates,
    dates,
    fact_lines,
    languages,
    one_line,
)
from .write import Built, Writer, clean, facts_block, sentences, style_problems

TASK = "core_cv"
MAX_BULLETS = 7
MAX_SKILLS = 30


class JobBullets(BaseModel):
    job: int = Field(ge=1, description="The job's number in the lines")
    bullets: list[str]


class ProjectBullets(BaseModel):
    project: int = Field(ge=1, description="The project's number in the lines")
    bullets: list[str]


class CvText(BaseModel):
    """What the model returns."""

    headline: str = Field(description="What they are, at most 12 words")
    summary: str = Field(description="Three or four sentences, 45 to 75 words, without 'I'")
    jobs: list[JobBullets]
    projects: list[ProjectBullets] = Field(default_factory=list)
    skills: list[SkillGroup] = Field(description="Two to four groups, the posting's words first")
    certificates: list[int] = Field(
        default_factory=list, description="The numbers of the certificates to show"
    )
    missing: list[str] = Field(
        default_factory=list,
        description="What the posting asks for and no line shows, at most 8, a few words each",
    )


def basics(customer: Customer, headline: str, summary: str) -> Basics:
    """The head of the CV. None of it is ever sent to a model."""
    own, about = customer.cv.basics, customer.form.about
    links = [link for link in own.links if "linkedin.com" not in link.url.lower()]
    if about.linkedinUrl.strip():
        links.insert(0, Link(label="LinkedIn", url=about.linkedinUrl.strip()))
    return Basics(
        name=own.name,
        headline=headline or None,
        email=own.email,
        phone=about.phone.strip() or own.phone,
        location=about.city.strip() or own.location,
        links=links,
        summary=summary or None,
    )


def words(text: str) -> str:
    """For finding "Excel" in "MS Excel, SAP" but not in "excellent"; C++ stays C++."""
    return f" {re.sub(r'[^\w+#]+', ' ', text.casefold()).strip()} "


def listed_skills(groups: list[SkillGroup], lines: list[Line]) -> tuple[list[SkillGroup], set[str]]:
    """The skills, each once, and the ones that aren't in the customer's own words."""
    # Our questions name things they may not have: "Have you used NetSuite?" "No."
    said = words(" ".join(x.text for x in lines if not x.posting and not x.text.startswith(ASKED)))
    seen: set[str] = set()
    unsaid: set[str] = set()
    kept: list[SkillGroup] = []
    for group in groups:
        skills = []
        for skill in (clean(s) for s in group.skills):
            told = words(skill)
            if not told.strip() or told in seen or len(seen) >= MAX_SKILLS:
                continue
            seen.add(told)
            skills.append(skill)
            if told not in said:
                unsaid.add(skill)
        if skills:
            kept.append(SkillGroup(name=clean(group.name) or None, skills=skills))
    return kept, unsaid


def build(customer: Customer, lines: list[Line], draft: CvText) -> Built:
    bullets = {j.job: [clean(b) for b in j.bullets if clean(b)] for j in reversed(draft.jobs)}
    headline, summary = clean(draft.headline).rstrip("."), clean(draft.summary)
    jobs = [
        Experience(
            title=one_line(job.title) or None,
            company=one_line(job.company) or None,
            location=one_line(job.location) or None,
            start=one_line(job.start) or None,
            end=one_line(job.end) or None,
            highlights=bullets.get(n, [])[:MAX_BULLETS],
        )
        for n, job in enumerate(customer.jobs, 1)
    ]
    projects = [
        customer.cv.projects[p.project - 1].model_copy(
            update={"highlights": [clean(b) for b in p.bullets if clean(b)][:MAX_BULLETS]}
        )
        for p in {p.project: p for p in draft.projects}.values()
        if p.project <= len(customer.cv.projects)
    ]
    skills, unsaid = listed_skills(draft.skills, lines)
    shown = certificates(customer)
    cv = CvData(
        basics=basics(customer, headline, summary),
        experience=jobs,
        education=customer.cv.education,
        projects=projects,
        skills=skills,
        certifications=[
            shown[n - 1] for n in dict.fromkeys(draft.certificates) if 0 < n <= len(shown)
        ],
        languages=languages(customer),
        achievements=customer.cv.achievements,
    )

    statements = [Statement("Headline", headline)] if headline else []
    statements += [Statement("Summary", s) for s in sentences(summary)]
    for job in jobs:
        where = ", ".join(p for p in (job.title, job.company) if p)
        statements += [Statement(where, b) for b in job.highlights]
    for project in projects:
        statements += [Statement(project.name or "Project", b) for b in project.highlights]
    statements += [
        Statement("Skills", skill) for g in skills for skill in g.skills if skill in unsaid
    ]

    texts = [headline, summary, *(b for e in [*jobs, *projects] for b in e.highlights)]
    problems = style_problems(texts, customer, lines)
    if not headline or not summary or not skills:
        problems.append("The headline, the summary or the skills are empty. Write all three.")
    if len(headline.split()) > 14:
        problems.append("The headline is too long. At most 12 words.")
    if len(summary.split()) > 90:
        problems.append("The summary is too long. At most 75 words.")
    if any(len(b.split()) > 38 for e in [*jobs, *projects] for b in e.highlights):
        problems.append("A bullet is too long. At most 30 words each.")
    if len(jobs) and not jobs[0].highlights:
        problems.append("Job 1 has no bullets. Write some from its lines.")
    missing = [clean(m).rstrip(".")[:200] for m in draft.missing if clean(m)][:8]
    return Built(CvDraft(cv=cv, missing=missing), statements, problems)


def cv_writer(customer: Customer, target: int) -> Writer[CvText]:
    """`target` counts from 0, as in the form."""
    wanted = customer.form.targets[target]
    lines = fact_lines(customer, "cv", target)
    listed = "\n".join(
        f"Job {n}: {job.title}, {job.company}, {dates(job.start, job.end)}"
        for n, job in enumerate(customer.jobs, 1)
    )
    request = (
        f"{facts_block(lines)}\n\nTheir jobs, newest first:\n"
        f"{listed or '(none: they have no work experience yet)'}\n\n"
        f"<posting>\nTitle: {one_line(wanted.title)}\n{wanted.posting.strip()}\n</posting>"
    )
    return Writer(TASK, CvText, request, lines, lambda draft: build(customer, lines, draft))
