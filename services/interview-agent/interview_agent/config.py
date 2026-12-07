"""Settings for the interview agent: the mode and its models (from
services/ai/config/models.yaml, policy AI-01), where its prompts live, and
which hosts it may report back to."""

import os
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

import yaml

#: The dispatch name apps/api uses for explicit dispatch (ADR 0013).
AGENT_NAME = "lynx-interviewer"

#: The task in models.yaml that runs the interviewer.
REALTIME_TASK = "interview_realtime"

ROOT = Path(__file__).resolve().parent.parent
PROMPTS_DIR = ROOT / "prompts"

#: Production API, our Vercel previews, and local development.
DEFAULT_API_HOSTS = (
    "lynx-api-silk.vercel.app",
    "-sujaan-bhattacharyyas-projects.vercel.app",
    "localhost",
    "127.0.0.1",
)


def models_file(environ: Mapping[str, str] = os.environ) -> Path:
    """models.yaml: an explicit path, the agent's synced copy (`pnpm shared:sync`,
    deployed with the agent), or the original in services/ai."""
    if environ.get("LYNX_MODELS_FILE"):
        return Path(environ["LYNX_MODELS_FILE"])
    deployed = ROOT / "config" / "models.yaml"
    if deployed.exists():
        return deployed
    return ROOT.parent / "ai" / "config" / "models.yaml"


#: How Lynx runs an interview (LYNX_INTERVIEW_MODE): one realtime model, or a
#: speech-to-text + LLM + text-to-speech pipeline (chunk 5.3).
InterviewMode = Literal["realtime", "pipeline"]
PIPELINE_TASKS = ("interview_stt", "interview_llm", "interview_tts")


@dataclass(frozen=True)
class ModelSpec:
    """`<provider>:<model>` plus the voice, e.g. google:gemini-3.8-live and Puck."""

    provider: str
    model: str
    voice: str | None = None

    @property
    def name(self) -> str:
        return f"{self.provider}:{self.model}"


#: The 5.1 name, kept for readers of older code.
RealtimeModelSpec = ModelSpec


@dataclass(frozen=True)
class PipelineSpec:
    stt: ModelSpec
    llm: ModelSpec
    tts: ModelSpec

    @property
    def name(self) -> str:
        """What apps/api records as the interview's model (at most 120 characters)."""
        return f"pipeline:{self.stt.model}+{self.llm.model}+{self.tts.model}"[:120]


def task_model(task: str, environ: Mapping[str, str] = os.environ) -> ModelSpec:
    """A task's model from models.yaml; LYNX_MODEL_<TASK> overrides it (same
    convention as services/ai; only the first entry is used: a live interview
    has no fallback)."""
    data = yaml.safe_load(models_file(environ).read_text(encoding="utf-8")) or {}
    spec = (data.get("tasks") or {}).get(task) or {}
    override = environ.get(f"LYNX_MODEL_{task.upper()}", "").strip()
    name = override.split(",")[0].strip() if override else str(spec.get("model") or "")
    if ":" not in name:
        raise ValueError(f"models.yaml needs tasks.{task}.model as '<provider>:<model>'")
    provider, model = name.split(":", 1)
    voice = spec.get("voice")
    return ModelSpec(provider=provider, model=model, voice=str(voice) if voice else None)


def realtime_model(environ: Mapping[str, str] = os.environ) -> ModelSpec:
    """The interviewer's realtime model (models.yaml task interview_realtime)."""
    return task_model(REALTIME_TASK, environ)


def pipeline_models(environ: Mapping[str, str] = os.environ) -> PipelineSpec:
    """The pipeline's three models. Only LiveKit Inference (`livekit:`) for now:
    it needs no other key."""
    specs = [task_model(task, environ) for task in PIPELINE_TASKS]
    for task, spec in zip(PIPELINE_TASKS, specs, strict=True):
        if spec.provider != "livekit":
            raise ValueError(f"{task}: the pipeline uses LiveKit Inference models (livekit:<id>)")
    return PipelineSpec(*specs)


def interview_mode(environ: Mapping[str, str] = os.environ) -> InterviewMode:
    mode = environ.get("LYNX_INTERVIEW_MODE", "realtime").strip().lower() or "realtime"
    if mode not in ("realtime", "pipeline"):
        raise ValueError(f"LYNX_INTERVIEW_MODE must be realtime or pipeline, not {mode!r}")
    return "pipeline" if mode == "pipeline" else "realtime"


def api_hosts(environ: Mapping[str, str] = os.environ) -> tuple[str, ...]:
    configured = [h.strip() for h in environ.get("INTERVIEW_API_HOSTS", "").split(",")]
    return tuple(h for h in configured if h) or DEFAULT_API_HOSTS


def host_allowed(host: str, allowed: tuple[str, ...]) -> bool:
    """Exact matches, or suffix matches for entries starting with "-" or "."."""
    host = host.lower()
    return any(host.endswith(entry) if entry[0] in "-." else host == entry for entry in allowed)
