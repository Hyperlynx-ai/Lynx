# services/interview-agent: agent guide

Lynx's interviewer: a Python LiveKit Agents worker that runs voice and video
interviews (roadmap Phase 5, ADR 0004 and 0013). The root `AGENTS.md` still
applies, especially the AI and privacy rules in
`docs/policies/04-data-privacy-and-ai.md`.

**Status:** built for Gemini Live, but **not run against a real model yet**:
a free-tier Google key can't run Gemini Live (KL-36). Test only the pieces
below with fakes until the owner has a suitable key.

## How it fits together

1. A candidate starts an interview in the web app. `apps/api`
   (`modules/interviews`) creates the `interviews` row, then dispatches this
   agent (`lynx-interviewer`, explicit dispatch) to the interview's room with
   job metadata `{interview_id, api_url, key}`, and returns a LiveKit token
   for the candidate. The key never goes into the candidate's token.
2. The agent checks the metadata (`interview_agent/job.py`: the API host must
   be on the allowlist), asks `apps/api` for the interview's context, waits
   up to 3 minutes for the candidate, then runs Gemini Live with the
   candidate's camera (`video_input=True`) and the prompts in `prompts/`.
3. Code owns the clock (wrap-up a minute before the planned end, hard stop
   90 s after), who Lynx listens to (only the candidate's identity) and the
   outcome. The model ends the interview with the `finish_interview` tool.
4. On shutdown the agent sends the transcript and outcome to `apps/api`
   (`/agent/interviews/:id/finished`), with the key in the `Authorization`
   header. The agent never touches the database.

## Commands (inside `services/interview-agent`)

| What | Command |
|---|---|
| Install | `uv sync` |
| Tests / lint / types | `uv run pytest -q` · `uv run ruff check . && uv run ruff format --check .` · `uv run pyright` |
| Run locally (needs a LiveKit server and a Gemini key) | `uv run python agent.py dev` |
| Local LiveKit server | `docker run --rm -p 7880:7880 -p 7881:7881 -p 7882:7882/udp livekit/livekit-server --dev --bind 0.0.0.0` (keys `devkey` / `secret`) |

## Rules

- **Model:** chosen only in `services/ai/config/models.yaml`, task
  `interview_realtime` (policy AI-01), or `LYNX_MODEL_INTERVIEW_REALTIME`.
  `config/models.yaml` here is a generated copy (`pnpm shared:sync`; CI checks
  it): `lk agent deploy` uploads only this folder. Never edit the copy.
- **Prompts** are files in `prompts/` (AI-03); only the candidate's first
  name, the kind, track and length reach the model. Changing a prompt needs
  an eval once the scorecard exists (5.4).
- **Never log personal data** (transcripts, names): log interview ids only.
- **Secrets** live in LiveKit Cloud (`lk agent update-secrets`), never in git:
  `GOOGLE_API_KEY`. `LIVEKIT_*` are provided by LiveKit Cloud itself.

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
