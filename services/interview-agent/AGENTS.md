# services/interview-agent: agent guide

Lynx's interviewer: a Python LiveKit Agents worker that runs voice and video
interviews (roadmap Phase 5, ADR 0004 and 0013). The root `AGENTS.md` still
applies, especially the AI and privacy rules in
`docs/policies/04-data-privacy-and-ai.md`.

**Status:** built for Gemini Live (and, since 5.3, OpenAI Realtime and a
speech-to-text + LLM + text-to-speech pipeline), but **not run against a real
model yet**: a free-tier Google key can't run Gemini Live (KL-36, KL-42).
Test only the pieces below with fakes until the owner has a suitable key; no
LiveKit Inference credits for testing either.

## How it fits together

1. A candidate starts an interview in the web app. `apps/api`
   (`modules/interviews`) creates the `interviews` row, then dispatches this
   agent (`lynx-interviewer`, explicit dispatch) to the interview's room with
   job metadata `{interview_id, api_url, key}`, and returns a LiveKit token
   for the candidate. The key never goes into the candidate's token.
2. The agent checks the metadata (`interview_agent/job.py`: the API host must
   be on the allowlist), asks `apps/api` for the interview's context, starts
   asking for the question plan in the background (`/plan`: services/ai
   plans five questions from the CV and profile), waits up to 3 minutes for
   the candidate, then runs the interviewer in the chosen mode
   (`interview_agent/models.py`) with the prompts in `prompts/`.
3. Code owns the clock (wrap-up a minute before the planned end, hard stop
   90 s after), who Lynx listens to (only the candidate's identity), the
   questions and their difficulty (`interview_agent/plan.py`) and the
   outcome. The model asks for each main question with the `next_question`
   tool, passing its read of the last answer (strong, adequate, weak), and
   ends the interview with `finish_interview`. If the plan isn't there in
   time, Lynx uses its own questions (`prompts/questions.yaml`). The agent
   sets `lynx.question` / `lynx.questions` on its participant for the room's
   counter.
4. On shutdown the agent sends the transcript, outcome and the plan it used
   (with the questions asked and their levels) to `apps/api`
   (`/agent/interviews/:id/finished`), with the key in the `Authorization`
   header. The agent never touches the database.

## Modes (`LYNX_INTERVIEW_MODE`)

| Mode | Models (`services/ai/config/models.yaml`) | Camera |
|---|---|---|
| `realtime` (default) | `interview_realtime`: `google:` Gemini Live (`GOOGLE_API_KEY`), `openai:` OpenAI Realtime (`OPENAI_API_KEY`) or `livekit:` LiveKit Inference | live video for `google` and `openai`; none for `livekit` (Inference realtime is audio only) |
| `pipeline` | `interview_stt`, `interview_llm`, `interview_tts`, all `livekit:` (LiveKit Inference, no other key), with LiveKit's turn detector | the newest frame with each answer, sent to the LLM |

Any task can be overridden with `LYNX_MODEL_<TASK>` (for example
`LYNX_MODEL_INTERVIEW_LLM=livekit:<a LiveKit Inference model id>`). **Switching the mode
or the provider changes who hears and sees the candidate:** update the
consent text (`apps/web/src/components/interviews/consent-step.tsx`) and
bump `INTERVIEW_CONSENT_VERSION` in `apps/api` in the same change (PRIV-03).

## Commands (inside `services/interview-agent`)

| What | Command |
|---|---|
| Install | `uv sync` |
| Tests / lint / types | `uv run pytest -q` · `uv run ruff check . && uv run ruff format --check .` · `uv run pyright` |
| Run locally (needs a LiveKit server and a Gemini key) | `uv run python agent.py dev` |
| Local LiveKit server | `docker run --rm -p 7880:7880 -p 7881:7881 -p 7882:7882/udp livekit/livekit-server --dev --bind 0.0.0.0` (keys `devkey` / `secret`) |

## Rules

- **Model:** chosen only in `services/ai/config/models.yaml`, tasks
  `interview_realtime`, `interview_stt`, `interview_llm` and `interview_tts`
  (policy AI-01), or a `LYNX_MODEL_<TASK>` override.
  `config/models.yaml` here is a generated copy (`pnpm shared:sync`; CI checks
  it): `lk agent deploy` uploads only this folder. Never edit the copy.
- **Prompts** are files in `prompts/` (AI-03), including Lynx's own
  questions (`questions.yaml`: an opening question and five fallback
  questions per track, each in three versions of at most 30 words). Only the
  candidate's first name, the kind, track, length and the planned questions
  reach the interviewer. Changing a prompt needs an eval once the scorecard
  exists (5.4).
- **Never log personal data** (transcripts, names): log interview ids only.
- **Secrets** live in LiveKit Cloud (`lk agent update-secrets`), never in git:
  `GOOGLE_API_KEY` (and `OPENAI_API_KEY` only if the OpenAI mode is used).
  `LIVEKIT_*` are provided by LiveKit Cloud itself; LiveKit Inference uses
  them too.

## Deploying (LiveKit Cloud, project `lynx`)

- Created on 2026-12-07 in `ap-south` (Mumbai); `livekit.toml` names the
  agent. The owner sets its secret once a suitable key exists:
  `lk agent update-secrets --secrets GOOGLE_API_KEY=...` in this folder.
- `.github/workflows/interview-agent-deploy.yml` deploys on every merge to
  `main` that changes this folder, including the synced `config/models.yaml`
  (needs the `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`
  repository secrets). To redeploy by hand, use its "Run workflow" button.
- **Don't run `lk agent deploy` or `lk agent create` in this folder as is:**
  `lk` treats any folder with a `package.json` as a Node.js agent and stops
  (KL-37). The workflow deletes that file in its own checkout first; by hand,
  deploy from a copy without it (`git archive HEAD services/interview-agent`).
- The free Build plan allows one deployment: production and PR previews share
  it; each interview carries the address of the API that created it.
