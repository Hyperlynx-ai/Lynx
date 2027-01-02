"""What we know about a customer, as numbered lines.

The writers may only use these lines, and the fact check names the lines behind
every sentence, which the team then sees next to it. The customer's name, contact
details, nationality, visa status and pay are never among them (AI-06), and
neither are their free notes to the team: people write about their health or
family there.
"""

import re
from datetime import date
from typing import Literal

from pydantic import BaseModel, Field

from ..cv import CvData, Experience

HOURS = {
    "under_3": "under 3",
    "3_to_5": "3 to 5",
    "5_to_10": "5 to 10",
    "over_10": "more than 10",
}
START = {
    "3_months": "within 3 months",
    "6_months": "in 3 to 6 months",
    "12_months": "in 6 to 12 months",
    "exploring": "no fixed date",
}


class About(BaseModel):
    """The form's other fields are left out on purpose: see above."""

    phone: str = ""
    city: str = ""
    linkedinUrl: str = ""
    experienceYears: float | None = None
    noticeDays: int | None = None
    weeklyHours: str | None = None


class Target(BaseModel):
    title: str = ""
    company: str = ""
    posting: str = ""
    fit: str = ""


class Goals(BaseModel):
    startWithin: str | None = None
    applications: int | None = None
    replies: int | None = None
    interviews: int | None = None


class Job(BaseModel):
    title: str = ""
    company: str = ""
    location: str = ""
    start: str = ""
    end: str = ""
    scope: str = ""
    team: str = ""
    tools: str = ""
    results: str = ""


class Question(BaseModel):
    question: str
    answer: str = ""
    skipped: bool = False


class Form(BaseModel):
    """The parts of IntakeAnswers (packages/shared/src/intake.ts) that Lynx uses."""

    about: About = Field(default_factory=About)
    targets: list[Target] = Field(min_length=1)
    mainTarget: int = 0
    goals: Goals = Field(default_factory=Goals)
    jobs: list[Job] = Field(default_factory=list)
    questions: list[Question] = Field(default_factory=list)


class Customer(BaseModel):
    form: Form
    cv: CvData
    linkedin: CvData = Field(default_factory=CvData)
    #: What the team asked after the form was sent, with the answers.
    answers: list[Question] = Field(default_factory=list)

    @property
    def jobs(self) -> list[Job]:
        """The jobs as the customer confirmed them: titles and dates come from here."""
        return [j for j in self.form.jobs if j.title.strip() or j.company.strip()]

    @property
    def main(self) -> Target:
        return self.form.targets[min(self.form.mainTarget, len(self.form.targets) - 1)]


class Line(BaseModel):
    text: str
    #: What an employer asks for. It says nothing about the customer.
    posting: bool = False


Purpose = Literal["cv", "linkedin", "roadmap"]
#: How the lines with our questions and their answers begin.
ASKED = "We asked"


def plain(text: str | None) -> str:
    """For comparing names: letters and digits only."""
    return re.sub(r"[\W_]", "", (text or "").casefold())


def one_line(text: str | None) -> str:
    return " ".join((text or "").split())


def dates(start: str | None, end: str | None) -> str:
    return " to ".join(d.strip() for d in (start, end) if d and d.strip())


_MONTHS = ("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")
_NOW = re.compile(r"present|current|now|today|ongoing|till date|to date", re.I)


def month(text: str | None) -> int | None:
    """Months since year 0 for "Mar 2022", "03/2022" or "2022-03"; None without a month."""
    text = (text or "").strip().casefold()
    if found := re.fullmatch(r"([a-z]{3})[a-z]*\.?,?\s+(\d{4})", text):
        name, year = found.groups()
        return int(year) * 12 + _MONTHS.index(name) if name in _MONTHS else None
    if found := re.fullmatch(r"(\d{1,2})[/.-](\d{4})|(\d{4})[/.-](\d{1,2})", text):
        number, year = int(found[1] or found[4]), int(found[2] or found[3])
        return year * 12 + number - 1 if 1 <= number <= 12 else None
    return None


def length(start: str | None, end: str | None, today: date) -> str:
    """How long a job lasted, for the model not to guess: "over 4 years (4 years, 10 months)"."""
    first = month(start)
    last = today.year * 12 + today.month - 1 if _NOW.fullmatch((end or "").strip()) else month(end)
    if first is None or last is None or last < first:
        return ""
    # A job from June to February counts both months, as LinkedIn does.
    years, months = divmod(last - first + 1, 12)
    parts = [(years, "year"), (months, "month")]
    exact = ", ".join(f"{n} {unit}{'' if n == 1 else 's'}" for n, unit in parts if n)
    if not years or not months:
        return exact
    return f"over {years} year{'' if years == 1 else 's'} ({exact})"


def heading(title: str | None, company: str | None, *rest: str | None) -> str:
    return ", ".join(p.strip() for p in (title, company, *rest) if p and p.strip())


def same_job(job: Job, listed: list[Experience], others: list[Job]) -> Experience | None:
    """The same job in a CV or on LinkedIn, where its title may read differently."""
    there = [e for e in listed if plain(e.company) == plain(job.company)]
    for match in (
        lambda e: plain(e.title) == plain(job.title),
        lambda e: plain(e.start) == plain(job.start) != "",
    ):
        if found := next(filter(match, there), None):
            return found
    alone = sum(plain(o.company) == plain(job.company) for o in others) == 1
    return there[0] if alone and len(there) == 1 and plain(job.company) else None


_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_PHONE = re.compile(r"\+\d[\d\s()-]{6,}\d")


def fact_lines(
    customer: Customer, purpose: Purpose, target: int = 0, today: date | None = None
) -> list[Line]:
    """Everything a document may be built on. `target` is the posting of a CV."""
    form, cv, linkedin = customer.form, customer.cv, customer.linkedin
    name = one_line(cv.basics.name)
    lines: list[str] = []

    def add(label: str, *values: str | None) -> None:
        for value in values:
            text = _EMAIL.sub("[email]", _PHONE.sub("[phone]", one_line(value)))
            if name:
                text = re.sub(re.escape(name), "[name]", text, flags=re.I)
            if text:
                lines.append(f"{label}: {text}")

    add("Headline of their CV", cv.basics.headline)
    add("Summary of their CV", cv.basics.summary)
    add("Headline on LinkedIn", linkedin.basics.headline)
    add("About text on LinkedIn", linkedin.basics.summary)
    if form.about.experienceYears is not None:
        add("Years of experience", f"{form.about.experienceYears:g}")
    add("Lives in", form.about.city)

    jobs = customer.jobs
    for n, job in enumerate(jobs, 1):
        add(f"Job {n}", heading(job.title, job.company, job.location, dates(job.start, job.end)))
        lasted = length(job.start, job.end, today or date.today())
        add(
            f"Job {n}, how long until {'today' if _NOW.fullmatch(job.end.strip()) else 'it ended'}",
            lasted,
        )
        if found := same_job(job, cv.experience, jobs):
            add(f"Job {n}, from their CV", *found.highlights)
        add(f"Job {n}, what they were responsible for", job.scope)
        add(f"Job {n}, whom they worked with or led", job.team)
        add(f"Job {n}, tools", job.tools)
        add(f"Job {n}, results", job.results)
        if found := same_job(job, linkedin.experience, jobs):
            as_listed = heading(found.title, found.company, dates(found.start, found.end))
            add(f"Job {n}, as LinkedIn lists it", as_listed)
            add(f"Job {n}, from LinkedIn", *found.highlights)
    if purpose == "linkedin":
        known = [same_job(job, linkedin.experience, jobs) for job in jobs]
        for other in linkedin.experience:
            if other not in known:
                listed = heading(other.title, other.company, dates(other.start, other.end))
                add("A job that is only on LinkedIn, not in their form", listed)

    for n, project in enumerate(cv.projects, 1):
        add(f"Project {n}", heading(project.name, ", ".join(project.technologies)))
        add(f"Project {n}, details", *project.highlights)
    for school in cv.education:
        listed = heading(
            heading(school.degree, school.field),
            school.institution,
            dates(school.start, school.end),
            school.grade,
        )
        add("Education", listed, *school.highlights)
    for group in cv.skills:
        label = f"Skills in their CV ({group.name})" if group.name else "Skills in their CV"
        add(label, ", ".join(group.skills))
    add("Skills on LinkedIn", ", ".join(s for g in linkedin.skills for s in g.skills))
    for n, item in enumerate(certificates(customer), 1):
        add(f"Certificate {n}", heading(item.name, item.issuer, item.date))
    add("Languages", ", ".join(heading(x.name, x.level) for x in languages(customer)))
    add("Achievement", *cv.achievements)

    for asked in [*form.questions, *customer.answers]:
        answer = "this doesn't apply to them" if asked.skipped else asked.answer
        if answer.strip():
            add(ASKED, f"{one_line(asked.question)} They answered: {answer}")

    if purpose == "cv":
        add("Why the job suits them, in their own words", form.targets[target].fit)
        return [Line(text=text) for text in lines]

    titles = [t.title.strip() for t in form.targets if t.title.strip()]
    add("They look for work in Dubai as", customer.main.title)
    if others := [t for t in titles if plain(t) != plain(customer.main.title)]:
        add("They also apply as", ", ".join(others))
    for wanted in form.targets:
        add(f"Why a job as {wanted.title} suits them, in their own words", wanted.fit)
    if purpose == "roadmap":
        goals = form.goals
        add("Hours they have for this each week", HOURS.get(form.about.weeklyHours or ""))
        add("They want to start", START.get(goals.startWithin or ""))
        if form.about.noticeDays is not None:
            add("Notice period", f"{form.about.noticeDays} days")
        counts = {
            "applications sent": goals.applications,
            "replies": goals.replies,
            "interviews": goals.interviews,
        }
        add(
            "In the last three months",
            ", ".join(f"{count} {what}" for what, count in counts.items() if count is not None),
        )
    return [
        *(Line(text=text) for text in lines),
        *(
            Line(
                text=f"Job posting {n}, {one_line(t.title)} (what the employer asks for): "
                f"{one_line(t.posting)}",
                posting=True,
            )
            for n, t in enumerate(form.targets, 1)
            if t.posting.strip()
        ),
    ]


def certificates(customer: Customer):
    """From the CV, then what only LinkedIn has."""
    own = customer.cv.certifications
    known = {plain(c.name) for c in own}
    return [*own, *(c for c in customer.linkedin.certifications if plain(c.name) not in known)]


def languages(customer: Customer):
    own = customer.cv.languages
    known = {plain(x.name) for x in own}
    return [*own, *(x for x in customer.linkedin.languages if plain(x.name) not in known)]


def numbered(lines: list[Line]) -> str:
    return "\n".join(f"[{n}] {line.text}" for n, line in enumerate(lines, 1))
