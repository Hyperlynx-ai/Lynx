"""The interviewer's models for each mode (chunks 5.1 and 5.3).

realtime: one model hears the candidate, sees their camera and speaks:
  google (Gemini Live, our Google key; owner decision 2026-12-03, the default),
  openai (OpenAI Realtime, OPENAI_API_KEY), or livekit (LiveKit Inference with
  LiveKit's credentials; audio only, so Lynx doesn't see the camera).
pipeline: speech-to-text, an LLM and text-to-speech through LiveKit Inference;
  the LLM gets the latest camera frame with each answer (session.py).

None of this has run against a real model yet (KL-36).
"""

from typing import Any

from google.genai import types
from livekit.agents import TurnHandlingOptions, inference, llm
from livekit.plugins import google, openai

from .config import ModelSpec, PipelineSpec

REALTIME_PROVIDERS = ("google", "openai", "livekit")


def build_realtime_model(spec: ModelSpec) -> llm.RealtimeModel:
    if spec.provider == "google":
        return google.realtime.RealtimeModel(
            model=spec.model,
            voice=spec.voice or "Puck",
            # Without compression, Gemini Live ends audio-and-video sessions
            # after about 2 minutes; a sliding window keeps 12 minutes going.
            context_window_compression=types.ContextWindowCompressionConfig(
                sliding_window=types.SlidingWindow(),
            ),
            # Fewer tokens per camera frame: Lynx needs presence, not detail.
            media_resolution=types.MediaResolution.MEDIA_RESOLUTION_LOW,
            # Wait for next_question's answer before speaking (Gemini 3.8 Live
            # otherwise keeps talking while a tool runs).
            tool_behavior=types.Behavior.BLOCKING,
        )
    if spec.provider == "openai":
        if spec.voice:
            return openai.realtime.RealtimeModel(model=spec.model, voice=spec.voice)
        return openai.realtime.RealtimeModel(model=spec.model)
    if spec.provider == "livekit":
        if spec.voice:
            return inference.RealtimeModel(model=spec.model, voice=spec.voice)
        return inference.RealtimeModel(model=spec.model)
    raise ValueError(
        f"unsupported realtime provider {spec.provider!r} (use one of {REALTIME_PROVIDERS})"
    )


def realtime_sees_camera(spec: ModelSpec) -> bool:
    """LiveKit Inference doesn't pass video to realtime models."""
    return spec.provider in ("google", "openai")


def build_pipeline(spec: PipelineSpec) -> dict[str, Any]:
    """AgentSession arguments for the pipeline mode."""
    tts = (
        inference.TTS(model=spec.tts.model, voice=spec.tts.voice)
        if spec.tts.voice
        else inference.TTS(model=spec.tts.model)
    )
    return {
        "stt": inference.STT(model=spec.stt.model, language="en"),
        "llm": inference.LLM(model=spec.llm.model),
        "tts": tts,
        "turn_handling": TurnHandlingOptions(turn_detection=inference.TurnDetector()),
    }
