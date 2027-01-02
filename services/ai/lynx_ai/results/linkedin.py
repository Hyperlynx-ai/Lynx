"""core_linkedin: what to change on their LinkedIn profile, part by part.

What the profile says now is put in by code, next to what Lynx suggests. No
banner (ADR 0017), and nothing about the photo that we haven't seen: the page
has the same advice on it for everybody.
"""

from pydantic import BaseModel, Field

from ..cv import SkillGroup
from .check import Statement
from .cv import listed_skills
from .documents import Change, Fix, JobChange, LinkedinDoc, Post, SkillChanges
from .facts import Customer, Line, fact_lines, one_line, plain, same_job
from .write import Built, Writer, clean, facts_block, paragraphs, sentences, style_problems

TASK = "core_linkedin"
#: LinkedIn's own limits, in characters.
MAX_HEADLINE = 220
MAX_ABOUT = 2600
MAX_JOB = 2000


class Suggestion(BaseModel):
    suggested: str
    why: str = Field(description="What this changes for them, one sentence, at most 25 words")


class JobSuggestion(Suggestion):
    job: int = Field(ge=1, description="The job's number in the lines")


class LinkedinText(BaseModel):
    """What the model returns."""

    headline: Suggestion = Field(description="At most 200 characters")
    about: Suggestion = Field(description="120 to 220 words in first person, short paragraphs")
    jobs: list[JobSuggestion] = Field(description="Two to five sentences per job, one per line")
    top_skills: list[str] = Field(description="The five skills to show on top")
    more_skills: list[str] = Field(description="Up to 12 more to add")
    remove_skills: list[str] = Field(
        default_factory=list, description="Skills on LinkedIn now that don't help"
    )
    fixes: list[Fix] = Field(default_factory=list, description="What is wrong or contradictory now")
    featured: list[str] = Field(
        default_factory=list, description="Up to 3 things they have that belong under Featured"
    )
    posts: list[Post] = Field(description="Five ideas for posts from their own work")


def build(customer: Customer, lines: list[Line], draft: LinkedinText) -> Built:
    now = customer.linkedin
    headline = clean(draft.headline.suggested).rstrip(".")
    about = paragraphs(draft.about.suggested)
    jobs: list[JobChange] = []
    suggested = {j.job: j for j in reversed(draft.jobs)}
    for n, job in enumerate(customer.jobs, 1):
        if not (text := suggested.get(n)) or not clean(text.suggested):
            continue
        listed = same_job(job, now.experience, customer.jobs)
        jobs.append(
            JobChange(
                title=one_line(job.title),
                company=one_line(job.company),
                now="\n".join(listed.highlights) or None if listed else None,
                suggested="\n".join(
                    line for line in (clean(x) for x in text.suggested.splitlines()) if line
                ),
                why=clean(text.why),
            )
        )
    groups, unsaid = listed_skills(
        [SkillGroup(skills=draft.top_skills[:5]), SkillGroup(skills=draft.more_skills[:12])], lines
    )
    chosen = [s for g in groups for s in g.skills]
    top = {plain(s) for s in draft.top_skills[:5]}
    on_profile = {plain(s): s for g in now.skills for s in g.skills}
    skills = SkillChanges(
        first=[s for s in chosen if plain(clean(s)) in top],
        add=[s for s in chosen if plain(s) not in top and plain(s) not in on_profile],
        # Only what is there now, and never what we just said to show.
        remove=[
            on_profile[plain(s)]
            for s in dict.fromkeys(draft.remove_skills)
            if plain(s) in on_profile and plain(s) not in {plain(c) for c in chosen}
        ],
    )
    fixes = [
        Fix(where=clean(f.where), change=clean(f.change), why=clean(f.why)) for f in draft.fixes
    ]
    posts = [Post(idea=clean(p.idea), opening=clean(p.opening)) for p in draft.posts][:6]
    document = LinkedinDoc(
        target=one_line(customer.main.title),
        headline=Change(now=now.basics.headline, suggested=headline, why=clean(draft.headline.why)),
        about=Change(now=now.basics.summary, suggested=about, why=clean(draft.about.why)),
        jobs=jobs,
        skills=skills,
        fixes=fixes[:8],
        featured=[clean(f) for f in draft.featured if clean(f)][:3],
        posts=posts,
    )

    statements = [Statement("Headline", headline)] if headline else []
    statements += [Statement("About", s) for s in sentences(about)]
    for job in jobs:
        where = f"{job.title}, {job.company}"
        statements += [Statement(where, s) for s in sentences(job.suggested)]
    statements += [Statement("Skills", s) for s in chosen if s in unsaid]
    statements += [Statement("Opening of a post", s) for p in posts for s in sentences(p.opening)]
    notes = [
        ("Why this headline", document.headline.why),
        ("Why this About text", document.about.why),
        *((f"Why, {job.title}", job.why) for job in jobs),
        *((f"Fix: {f.where}", f"{f.change} {f.why}".strip()) for f in document.fixes),
        *(("Featured", f) for f in document.featured),
        *(("Idea for a post", p.idea) for p in posts),
    ]
    statements += [Statement(where, text, published=False) for where, text in notes if text]

    texts = [s.text for s in statements]
    problems = style_problems(texts, customer, lines)
    if not headline or not about or not skills.first or len(posts) < 3:
        problems.append("The headline, the About text, the top skills or the posts are missing.")
    if len(headline) > MAX_HEADLINE:
        problems.append(f"The headline has {len(headline)} characters. At most 200.")
    if len(about) > MAX_ABOUT or len(about.split()) > 260:
        problems.append("The About text is too long. At most 220 words.")
    if any(len(job.suggested) > MAX_JOB for job in jobs):
        problems.append("The text of a job is too long. At most five sentences.")
    if customer.jobs and not jobs:
        problems.append("No job has a text. Write one for at least the first.")
    return Built(document, statements, problems)


def linkedin_writer(customer: Customer) -> Writer[LinkedinText]:
    lines = fact_lines(customer, "linkedin")
    request = (
        f"{facts_block(lines)}\n\n"
        f"The role the profile is for: {one_line(customer.main.title)}, in Dubai"
    )
    return Writer(TASK, LinkedinText, request, lines, lambda draft: build(customer, lines, draft))
