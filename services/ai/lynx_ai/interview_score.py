"""interview_score: Lynx's scorecard for one interview (roadmap 5.4).

apps/api sends the transcript, the track and the questions Lynx asked when
the candidate first opens an ended interview. The model rates the track's
five skills from 1 to 5 with a quote as evidence, and coaches per question.
Code here checks the model's work: only the track's skills, each once, and
quotes that really are the candidate's words. apps/api turns the skill
scores into the overall score and the "Lynx Verified" badge; the model never
gives a verdict (policy AI-05). A job interview (5.7) is scored on five job
skills against the job it was about.
"""

import re
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from pydantic_ai import Agent

from .interview_plan import JobBrief, job_lines
from .security import require_service_token
from .tasks import Usage, make_agent, run_task

router = APIRouter(prefix="/v1/interviews", dependencies=[Depends(require_service_token)])

Track = Literal["behavioral", "technical", "global_fit", "career_coach", "job"]

#: The skills per track and what each means (mirror: SCORE_SKILLS in
#: packages/shared/src/interviews.ts, which holds the labels people see).
SKILLS: dict[str, dict[str, str]] = {
    "behavioral": {
        "communication": "clear, easy-to-follow answers that stay on the question",
        "examples": "real situations told with what happened, what they did and the result",
        "ownership": "takes responsibility for their work, decisions and mistakes",
        "collaboration": "works well with others: sharing work, disagreeing, helping",
        "reflection": "says what they learned and what they would do differently",
    },
    "technical": {
        "communication": "explains technical things clearly, in their own words",
        "knowledge": "correct knowledge of the tools, methods and ideas of their field",
        "problem_solving": "a sensible approach to a problem: steps, options, trade-offs",
        "hands_on": "has really built or done things themselves, with details to show it",
        "rigour": "checks their work: testing, validating, catching and fixing errors",
    },
    "global_fit": {
        "communication": "clear, easy-to-follow answers that stay on the question",
        "adaptability": "adapting to new people, cultures and ways of working",
        "market": "knows what employers and the job market expect in the target countries",
        "planning": "a realistic plan for applications, visa, timing and money",
        "motivation": "clear, well-founded reasons for these countries and roles",
    },
    "career_coach": {
        "communication": "clear, easy-to-follow answers that stay on the question",
        "self_awareness": "knows their strengths and gaps honestly",
        "goals": "clear, realistic goals for the next year or more",
        "job_search": "a thoughtful approach to finding and applying for jobs",
        "next_steps": "concrete next steps they will take, and when",
    },
    "job": {
        "communication": "clear, easy-to-follow answers that stay on the question",
        "role_knowledge": "knows the tools, methods and ideas this job's description asks for",
        "experience": "has done work like this job's, with details of what they did themselves",
        "problem_solving": "a sensible approach to the problems this job deals with",
        "motivation": "clear, well-founded reasons for this role and this company",
    },
}


class Line(BaseModel):
    role: Literal["interviewer", "candidate"]
    text: str = Field(max_length=4000)
    at: float = Field(ge=0, le=24 * 3600)


class Asked(BaseModel):
    n: int = Field(ge=1, le=6)
    topic: str = Field(max_length=100)
    level: int = Field(ge=1, le=3)
    at: float = Field(default=0, ge=0, le=24 * 3600)


class InterviewScoreRequest(BaseModel):
    track: Track
    kind: Literal["practice", "verification", "job"]
    field_of_work: str | None = Field(default=None, max_length=80)
    level: str | None = Field(default=None, max_length=20)
    asked: list[Asked] = Field(default_factory=list, max_length=6)
    transcript: list[Line] = Field(max_length=400)
    #: The job a job interview was about (5.7); its skills are judged against it.
    job: JobBrief | None = None


class SkillScore(BaseModel):
    skill: str = Field(max_length=40)
    score: int = Field(ge=1, le=5)
    evidence: str | None = Field(default=None, max_length=300)
    note: str = Field(max_length=300)


class QuestionFeedback(BaseModel):
    n: int = Field(ge=1, le=6)
    topic: str = Field(max_length=100)
    stronger: str = Field(max_length=400)


class InterviewScore(BaseModel):
    enough: bool
    skills: list[SkillScore] = Field(default_factory=list, max_length=8)
    strengths: list[str] = Field(default_factory=list, max_length=3)
    improvements: list[str] = Field(default_factory=list, max_length=3)
    questions: list[QuestionFeedback] = Field(default_factory=list, max_length=6)


class InterviewScoreResponse(BaseModel):
    score: InterviewScore
    usage: Usage


def get_interview_score_agent() -> Agent[None, InterviewScore]:
    """The scoring agent. Tests replace it."""
    return make_agent("interview_score", InterviewScore)


def _clock(seconds: float) -> str:
    s = max(0, int(seconds))
    return f"{s // 60:02d}:{s % 60:02d}"


def build_prompt(body: InterviewScoreRequest) -> str:
    lines = [f"Track: {body.track}", f"Kind: {body.kind} interview", *job_lines(body.job)]
    if body.job:
        lines.append("")
    if body.field_of_work:
        lines.append(f"Field of work: {body.field_of_work}")
    if body.level:
        lines.append(f"Level: {body.level}")
    lines += ["", "Skills:"]
    lines += [f"- {key}: {meaning}" for key, meaning in SKILLS[body.track].items()]
    if body.asked:
        lines += ["", "Main questions (asked at):"]
        lines += [f"- {q.n} at {_clock(q.at)}: {q.topic}" for q in body.asked]
    lines += ["", "Transcript:"]
    for line in body.transcript:
        who = "Lynx" if line.role == "interviewer" else "Candidate"
        lines.append(f"[{_clock(line.at)}] {who}: {line.text.strip()}")
    return "\n".join(lines)


_WORD = re.compile(r"[a-z0-9]+(?:'[a-z0-9]+)?")


def _words(text: str) -> list[str]:
    return _WORD.findall(text.lower().replace("’", "'"))


def quote_is_theirs(quote: str, candidate_text: str) -> bool:
    """True if the quote's words appear in this order in what the candidate
    said (ignoring case, punctuation and "..." between parts)."""
    said = " " + " ".join(_words(candidate_text)) + " "
    parts = [p for p in re.split(r"\.\.\.|…", quote) if _words(p)]
    return bool(parts) and all(f" {' '.join(_words(p))} " in said for p in parts)


def check(score: InterviewScore, body: InterviewScoreRequest) -> InterviewScore:
    """Keeps the model to the rubric: the track's skills once each (in the
    rubric's order), and evidence only when it is the candidate's own words.
    Raises ValueError when a skill is missing."""
    if not score.enough:
        return InterviewScore(enough=False)
    candidate_text = " ".join(t.text for t in body.transcript if t.role == "candidate")
    by_skill: dict[str, SkillScore] = {}
    for s in score.skills:
        key = s.skill.strip().lower()
        if key in SKILLS[body.track] and key not in by_skill:
            evidence = (s.evidence or "").strip().strip("\"'“”")
            if not (evidence and quote_is_theirs(evidence, candidate_text)):
                evidence = None
            update = {"skill": key, "evidence": evidence, "note": s.note.strip()}
            by_skill[key] = s.model_copy(update=update)
    missing = [k for k in SKILLS[body.track] if k not in by_skill]
    if missing:
        raise ValueError(f"missing skills: {', '.join(missing)}")
    asked = {q.n for q in body.asked}
    return InterviewScore(
        enough=True,
        skills=[by_skill[k] for k in SKILLS[body.track]],
        strengths=[s.strip() for s in score.strengths if s.strip()],
        improvements=[s.strip() for s in score.improvements if s.strip()],
        questions=sorted(
            (
                q.model_copy(update={"topic": q.topic.strip(), "stronger": q.stronger.strip()})
                for q in {q.n: q for q in score.questions}.values()
                if (not asked or q.n in asked) and q.stronger.strip()
            ),
            key=lambda q: q.n,
        ),
    )


@router.post("/score")
async def interview_score(
    body: InterviewScoreRequest,
    agent: Annotated[Any, Depends(get_interview_score_agent)],
) -> InterviewScoreResponse:
    result, usage = await run_task("interview_score", agent, build_prompt(body))
    try:
        return InterviewScoreResponse(score=check(result, body), usage=usage)
    except ValueError as error:  # the model skipped a skill: no partial scorecards
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "The scorecard was incomplete") from error
