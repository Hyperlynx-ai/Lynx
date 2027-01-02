"""core_roadmap: the 90 days after the results, week by week."""

from pydantic import BaseModel, Field

from .check import Statement
from .documents import WEEKS, Checkpoint, Gap, RoadmapDoc, Role, Week
from .facts import HOURS, Customer, Line, fact_lines, one_line
from .write import Built, Writer, clean, facts_block, sentences, style_problems

TASK = "core_roadmap"


class RoadmapText(BaseModel):
    """What the model returns."""

    standing: str = Field(description="Where they stand today, three to five honest sentences")
    roles: list[Role] = Field(description="Three to six titles to apply for, the best fit first")
    gaps: list[Gap] = Field(
        description="What the postings ask for that they don't have yet, at most 6"
    )
    weeks: list[Week] = Field(description=f"Week 1 to week {WEEKS}, two to five tasks each")
    checkpoints: list[Checkpoint] = Field(description="Three: at weeks 4, 8 and 13")


def build(customer: Customer, lines: list[Line], draft: RoadmapText) -> Built:
    hours = HOURS.get(customer.form.about.weeklyHours or "")
    document = RoadmapDoc(
        target=one_line(customer.main.title),
        hours=hours,
        standing=clean(draft.standing),
        roles=[Role(title=clean(r.title), fit=r.fit, why=clean(r.why)) for r in draft.roles][:6],
        gaps=[Gap(gap=clean(g.gap), action=clean(g.action), week=g.week) for g in draft.gaps][:6],
        weeks=[
            Week(week=w.week, focus=clean(w.focus), tasks=[clean(t) for t in w.tasks if clean(t)])
            for w in sorted(draft.weeks, key=lambda w: w.week)
        ],
        checkpoints=[
            Checkpoint(week=c.week, good=clean(c.good), otherwise=clean(c.otherwise))
            for c in sorted(draft.checkpoints, key=lambda c: c.week)
        ][:4],
    )

    # What we say about the customer is shown to them, but nobody publishes it.
    notes = [("Where you stand", s) for s in sentences(document.standing)]
    notes += [(f"Role: {r.title}", r.why) for r in document.roles]
    notes += [("Gap", f"{g.gap}: {g.action}") for g in document.gaps]
    for week in document.weeks:
        notes += [(f"Week {week.week}", task) for task in week.tasks]
    for point in document.checkpoints:
        goal = f"{point.good} If that isn't so: {point.otherwise}"
        notes.append((f"Goal for week {point.week}", goal))
    statements = [
        Statement(where, text, published=False, plan=where.startswith(("Week", "Goal")))
        for where, text in notes
        if text
    ]

    texts = [*(text for _, text in notes), *(w.focus for w in document.weeks)]
    problems = style_problems(texts, customer, lines, money=False)
    if [w.week for w in document.weeks] != list(range(1, WEEKS + 1)):
        problems.append(f"Write every week once, from week 1 to week {WEEKS}.")
    if any(not 2 <= len(w.tasks) <= 5 for w in document.weeks):
        problems.append("A week has too few or too many tasks. Two to five each.")
    if not document.standing or len(document.roles) < 2 or not document.checkpoints:
        problems.append("The start, the roles or the checkpoints are missing.")
    return Built(document, statements, problems)


def roadmap_writer(customer: Customer) -> Writer[RoadmapText]:
    lines = fact_lines(customer, "roadmap")
    hours = HOURS.get(customer.form.about.weeklyHours or "")
    request = (
        f"{facts_block(lines)}\n\n"
        f"The role the plan is for: {one_line(customer.main.title)}, in Dubai\n"
        f"Hours a week: {hours or 'not known, plan for about 5'}"
    )
    return Writer(TASK, RoadmapText, request, lines, lambda draft: build(customer, lines, draft))
