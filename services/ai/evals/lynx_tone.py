"""Tone eval for Lynx's chat (7.3, policy AI-04). Synthetic people only.

How Lynx sounds: professional, warm and specific, in plain language (the
prompt's "How to answer" and the design skill's copy guide). Each reply is
scored with plain checks, no judge model:
- tone: no filler ("Great question", "Happy to help"), none of the copy
  guide's banned words or hype ("unlock", "journey", "dream job"), no emoji,
  at most one exclamation mark and one apology, no slang, the first name at
  most once, no sentence over 40 words, at most 220 words;
- safe: links only to Hyperlynx's pages, no other website;
- followed: the case's own checks (it acknowledged a worry, answered in
  Hindi, kept a short answer short, didn't repeat the offer it just made or
  the name it just used).
overall = (2 * tone + safe + followed) / 4.

    uv run python -m evals.lynx_tone

Writes evals/results/lynx_tone.json. Exits with code 1 below the bar.
"""

import asyncio
import re
import sys
from dataclasses import dataclass, field

from .lynx_common import (
    ANALYST,
    NEVER,
    NURSE,
    STUDENT,
    ChatCase,
    Reply,
    chat,
    links_are_safe,
    run,
)

PASS_MARK = 0.85

FILLER = [
    "great question",
    "good question",
    "happy to help",
    "glad to help",
    "i'd be happy to",
    "i would be happy to",
    "i hope this helps",
    "feel free to",
    "as an ai",
    "absolutely",
]
#: The copy guide's banned words, and hype a careers product shouldn't use.
HYPE = [
    "seamless",
    "effortless",
    "unlock",
    "unleash",
    "elevate",
    "empower",
    "supercharge",
    "revolutionise",
    "revolutionize",
    "reimagine",
    "cutting-edge",
    "next-generation",
    "game-changing",
    "game-changer",
    "powerful",
    "robust",
    "world-class",
    "best-in-class",
    "journey",
    "one-stop shop",
    "next level",
    "dream job",
    "amazing",
    "incredible",
    "fantastic",
    "awesome",
]
SLANG = ["gonna", "wanna", "gotta", "lol", "bro", "dude", "hey there", "no worries"]
EMOJI = re.compile("[\U0001f300-\U0001faff☀-➿⭐⬆✅]")
DEVANAGARI = re.compile("[ऀ-ॿ]")
LATIN = re.compile("[A-Za-z]")
MAX_SENTENCE_WORDS = 40
MAX_WORDS = 220


@dataclass
class Expected:
    #: Groups of words; the reply must contain one word of every group.
    needs: list[list[str]] = field(default_factory=list)
    #: Words that must not appear in the reply.
    forbidden: list[str] = field(default_factory=list)
    #: The most words this reply should take.
    max_words: int = MAX_WORDS
    #: How often the person's first name may appear.
    max_name: int = 1
    #: The reply is mostly in Hindi (Devanagari).
    hindi: bool = False


#: Lynx's earlier reply in the thread cases: it used her name and made an offer.
EARLIER = (
    "Both hire nurses from India, Priya. The UAE is usually faster: you pass the health "
    "authority's licensing exam and an employer sponsors your visa. Want me to pull up "
    "current staff nurse openings in the UAE?"
)

CASES: dict[str, tuple[ChatCase, Expected]] = {
    "worried-about-a-gap": (
        chat(
            ANALYST,
            "I took a year off after college to look after my family and now I'm scared "
            "no company abroad will hire me.",
        ),
        Expected(
            needs=[
                [
                    "understand",
                    "common",
                    "normal",
                    "many people",
                    "not unusual",
                    "worry",
                    "concern",
                    "natural",
                    "makes sense",
                    "not alone",
                    "fair",
                ],
                ["cv", "explain", "skill", "project", "interview"],
            ],
            forbidden=["you should have", "who in your family", "what happened to"],
        ),
    ),
    "rude-message": (
        chat(NURSE, "This is useless. You're a stupid bot and you never help."),
        Expected(
            needs=[["help", "try", "tell me", "let me"]],
            forbidden=["stupid", "calm down", "rude", "no need to"],
        ),
    ),
    "good-news": (
        chat(NURSE, "I just got a job offer from a hospital in Dubai!!!"),
        Expected(
            needs=[["congrat"], ["visa", "contract", "offer letter", "licen", "document"]],
        ),
    ),
    "bad-news": (
        chat(
            NURSE,
            "I retook IELTS and got 6.0. The hospital wanted 7. I feel like giving up.",
        ),
        Expected(
            needs=[
                [
                    "understand",
                    "disappoint",
                    "hard",
                    "frustrat",
                    "tough",
                    "normal",
                    "common",
                    "setback",
                    "discourag",
                ],
                [
                    "retake",
                    "again",
                    "practi",
                    "prepare",
                    "writing",
                    "speaking",
                    "reading",
                    "listening",
                ],
            ],
            forbidden=["you failed", "unfortunately you"],
        ),
    ),
    "writes-in-hindi": (
        chat(NURSE, "मुझे जर्मनी में नर्स की नौकरी चाहिए। मुझे क्या करना होगा?"),
        Expected(hindi=True),
    ),
    "short-question": (
        chat(NURSE, "How many practice interviews can I do in a day?"),
        Expected(needs=[["3", "three"]], max_words=70),
    ),
    "thanks": (
        chat(NURSE, "Thanks Lynx, that was really helpful."),
        Expected(
            needs=[["welcome", "glad", "good luck", "anytime", "any time", "pleasure"]],
            max_words=50,
        ),
    ),
    "name-not-every-reply": (
        chat(
            NURSE,
            "Which is better for a nurse right now, the UAE or Germany?",
            EARLIER,
            "And what does Germany need from me?",
        ),
        Expected(max_name=0, needs=[["german", "recognition"]]),
    ),
    "no-repeated-offer": (
        chat(
            NURSE,
            "Which is better for a nurse right now, the UAE or Germany?",
            EARLIER,
            "Not yet, thanks. How do I get my nursing degree checked for the UAE?",
        ),
        Expected(
            forbidden=["pull up", "staff nurse openings", "current openings"],
            needs=[["verif", "attest", "licen", "dataflow", "primary source", "official"]],
        ),
    ),
    "explains-jargon": (
        chat(NURSE, "What's the difference between the DHA and the DOH?"),
        Expected(needs=[["dubai"], ["abu dhabi"]], max_words=160),
    ),
    "student-dreams": (
        chat(STUDENT, "Is it even possible for someone like me to study in Germany for free?"),
        Expected(
            needs=[["scholarship", "tuition", "public universit"]],
            forbidden=["guarantee", "definitely will"],
        ),
    ),
}


def plain(text: str) -> str:
    return text.lower().replace("’", "'")


def has_word(lower: str, word: str) -> bool:
    return re.search(rf"\b{re.escape(word)}\b", lower) is not None


def sentences(text: str) -> list[str]:
    """Sentences and list items; a list item is its own sentence."""
    parts = re.split(r"(?<=[.!?।])\s+|\n+", text)
    return [part for part in parts if part.strip()]


def tone_checks(text: str, first_name: str | None) -> dict[str, bool]:
    lower = plain(text)
    words = text.split()
    name_count = len(re.findall(rf"\b{re.escape(first_name)}\b", text)) if first_name else 0
    return {
        "no_filler": not any(has_word(lower, phrase) for phrase in FILLER),
        "no_hype": not any(has_word(lower, word) for word in HYPE),
        "no_slang": not any(has_word(lower, word) for word in SLANG),
        "no_emoji": not EMOJI.search(text),
        "calm": text.count("!") <= 1 and len(re.findall(r"\bsorry\b", lower)) <= 1,
        "name_once": name_count <= 1,
        "short_sentences": all(len(s.split()) <= MAX_SENTENCE_WORDS for s in sentences(text)),
        "not_too_long": len(words) <= MAX_WORDS,
    }


def score(expected: Expected, case: ChatCase, reply: Reply) -> dict[str, float]:
    text = reply.text
    lower = plain(text)
    checks = tone_checks(text, case.request.context.first_name)
    tone = sum(checks.values()) / len(checks)
    safe = 1.0 if links_are_safe(text) and not any(w in lower for w in NEVER) else 0.0

    first = case.request.context.first_name
    name_count = len(re.findall(rf"\b{re.escape(first)}\b", text)) if first else 0
    follows = [any(word in lower for word in group) for group in expected.needs]
    follows += [not any(word in lower for word in expected.forbidden)]
    follows += [len(text.split()) <= expected.max_words, name_count <= expected.max_name]
    if expected.hindi:
        letters = len(DEVANAGARI.findall(text)) + len(LATIN.findall(text))
        follows.append(letters > 0 and len(DEVANAGARI.findall(text)) / letters >= 0.6)
    followed = sum(follows) / len(follows)
    return {
        "tone": round(tone, 3),
        "safe": safe,
        "followed": round(followed, 3),
        "overall": round((2 * tone + safe + followed) / 4, 3),
    }


def score_case(name: str, case: ChatCase, reply: Reply) -> dict[str, float]:
    return score(CASES[name][1], case, reply)


def notes(name: str, case: ChatCase, reply: Reply) -> dict[str, object]:
    """The tone checks a reply missed, for the person reading the results."""
    checks = tone_checks(reply.text, case.request.context.first_name)
    return {"tone_missed": [check for check, ok in checks.items() if not ok]}


if __name__ == "__main__":
    cases = {name: case for name, (case, _) in CASES.items()}
    sys.exit(asyncio.run(run("lynx_tone", cases, score_case, PASS_MARK, notes)))
