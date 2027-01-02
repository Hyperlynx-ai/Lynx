"""The documents a Core customer gets, as they are stored.

Mirrored as zod in packages/shared/src/results.ts. Both sides are tested against
packages/shared/fixtures/results-sample.json, so change all three together.
"""

from typing import Literal

from pydantic import BaseModel, Field

from ..cv import CvData

#: 90 days are 12 weeks and 6 days.
WEEKS = 13


class CvDraft(BaseModel):
    cv: CvData
    #: What the posting asks for and the customer hasn't shown.
    missing: list[str] = Field(default_factory=list)


class Change(BaseModel):
    """A text on their profile: as it is, and as it should be."""

    now: str | None
    suggested: str
    why: str


class JobChange(Change):
    title: str
    company: str


class SkillChanges(BaseModel):
    #: To show on top of the profile.
    first: list[str]
    add: list[str]
    remove: list[str]


class Fix(BaseModel):
    where: str
    change: str
    why: str


class Post(BaseModel):
    idea: str
    opening: str


class LinkedinDoc(BaseModel):
    target: str
    headline: Change
    about: Change
    jobs: list[JobChange]
    skills: SkillChanges
    fixes: list[Fix]
    featured: list[str]
    posts: list[Post]


class Role(BaseModel):
    title: str
    fit: Literal["now", "stretch"]
    why: str


class Gap(BaseModel):
    gap: str
    action: str
    week: int = Field(ge=1, le=WEEKS, description="By the end of which week")


class Week(BaseModel):
    week: int = Field(ge=1, le=WEEKS)
    focus: str
    tasks: list[str]


class Checkpoint(BaseModel):
    week: int = Field(ge=1, le=WEEKS)
    good: str
    otherwise: str


class RoadmapDoc(BaseModel):
    target: str
    #: "3 to 5": the hours a week it is made for.
    hours: str | None
    standing: str
    roles: list[Role]
    gaps: list[Gap]
    weeks: list[Week]
    checkpoints: list[Checkpoint]


class Check(BaseModel):
    """One sentence of a draft, and what stands behind it."""

    where: str
    text: str
    #: open: nothing we know says this, or something is wrong with it.
    verdict: Literal["backed", "advice", "open"]
    #: The customer's own lines it rests on.
    evidence: list[str] = Field(default_factory=list)
    note: str | None = None
