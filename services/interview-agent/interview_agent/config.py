"""Settings for the interview agent: the model (from services/ai/config/models.yaml,
policy AI-01), where its prompts live, and which hosts it may report back to."""

import os
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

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


@dataclass(frozen=True)
class RealtimeModelSpec:
    """`<provider>:<model>` plus the voice, e.g. google:gemini-3.8-live and Puck."""

    provider: str
    model: str
    voice: str | None = None

    @property
    def name(self) -> str:
        return f"{self.provider}:{self.model}"


def realtime_model(environ: Mapping[str, str] = os.environ) -> RealtimeModelSpec:
    """The interviewer's model. LYNX_MODEL_INTERVIEW_REALTIME overrides models.yaml
    (same convention as services/ai; only the first entry is used: a live
    interview has no fallback)."""
    data = yaml.safe_load(models_file(environ).read_text(encoding="utf-8")) or {}
    spec = (data.get("tasks") or {}).get(REALTIME_TASK) or {}
    override = environ.get(f"LYNX_MODEL_{REALTIME_TASK.upper()}", "").strip()
    name = override.split(",")[0].strip() if override else str(spec.get("model") or "")
    if ":" not in name:
        raise ValueError(f"models.yaml needs tasks.{REALTIME_TASK}.model as '<provider>:<model>'")
    provider, model = name.split(":", 1)
    voice = spec.get("voice")
    return RealtimeModelSpec(provider=provider, model=model, voice=str(voice) if voice else None)


def api_hosts(environ: Mapping[str, str] = os.environ) -> tuple[str, ...]:
    configured = [h.strip() for h in environ.get("INTERVIEW_API_HOSTS", "").split(",")]
    return tuple(h for h in configured if h) or DEFAULT_API_HOSTS


def host_allowed(host: str, allowed: tuple[str, ...]) -> bool:
    """Exact matches, or suffix matches for entries starting with "-" or "."."""
    host = host.lower()
    return any(host.endswith(entry) if entry[0] in "-." else host == entry for entry in allowed)
