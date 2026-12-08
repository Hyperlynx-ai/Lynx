# 0013: AI interviews (Phase 5)

- Status: accepted
- Date: 2026-12-07
- Decided by: owner (the Phase 5 questions, answered on 2026-12-03); details
  by the building agent. Builds on ADR 0004 (LiveKit) and changes its
  recording decision.

## Context

Interviews are the main selling point: Lynx interviews candidates by voice
with their camera on, scores them, and recruiters see the results the
candidate chose to share. Constraints: no paid AI key yet (KL-05; a free
Gemini key can't run Gemini Live), LiveKit Cloud's free Build plan, Supabase's
free 1 GB storage (KL-06), and the policies on consent (PRIV-03), retention
(PRIV-06) and AI deciding about people (AI-05).

## Decision

**Interviewer: Gemini Live** (owner), through the LiveKit Agents Google
plugin with the candidate's camera as live video input. Built now, tested
against the real model only once the owner has a suitable key (KL-36). The
model is the `interview_realtime` task in `services/ai/config/models.yaml`
(AI-01); the agent carries a generated copy (`pnpm shared:sync`) because
`lk agent deploy` uploads only its own folder. Context window compression is
on (without it Gemini Live ends audio-and-video sessions after about two
minutes) and camera frames use low media resolution. LiveKit Inference could
run the same model with LiveKit's credentials instead of a Google key; it's a
config change if the owner prefers it later.

**Hosting: LiveKit Cloud, free Build plan** (owner), project `lynx`, agent
region `ap-south` (Mumbai) recommended. Hard caps: 1,000 agent minutes a
month, 5 interviews at once, one agent deployment shared by production and PR
previews (KL-34). Each interview tells the agent which API created it.

**Format** (owner): about 12 minutes and 6 main questions with follow-ups,
adapting difficulty; tracks behavioral, technical, global fit (working
abroad) and career coach; English only. Practice interviews: up to 3 a day.
Verification interviews: once every 30 days (counting ones that started). One
interview at a time. Enforced in `public.interview_create`.

**Flow (5.1).** `apps/api` creates the interview, then dispatches the agent
(`lynx-interviewer`, explicit dispatch through LiveKit's API, which creates the
room) with job metadata `{interview_id, api_url, key}`, and returns a token
for the candidate (camera and microphone only, 30 minutes). The key is random
per interview; only its SHA-256 is stored, and it is never put in the
candidate's token (which the browser can read). The agent checks the API host
against an allowlist, fetches the interview's context, waits up to 3 minutes
for the candidate, runs the interview, and sends the transcript and outcome
back with the key. Code owns the clock (wrap-up a minute before the end, hard
stop 90 seconds after), who Lynx listens to and the outcome; the model ends
the interview with a `finish_interview` tool. Every interview is one
`ai_calls` row (AI-07).

**Questions and difficulty (5.3).** Six main questions: an opening question
the same for everyone on a track, then five planned ones in a fixed order
(two about the CV, two about the track, one about motivation). At the start
of an interview the agent asks `apps/api` for a plan
(`GET /agent/interviews/:id/plan`); `apps/api` sends the candidate's
onboarding answers, matching CV and what Lynx knows about them (never their
name, contact details, links or location) to `services/ai`'s
`interview_plan` task, which returns the five questions, each in an easier,
a standard and a harder version, plus their field, level and the claims
worth probing. One try only (it counts as one `ai_calls` row, capped at 8 a
day per candidate). The plan is built while Lynx welcomes the candidate and
asks the opening question; if it isn't there a few seconds after that answer,
or doesn't fit, Lynx uses its own questions for the track
(`services/interview-agent/prompts/questions.yaml`). The model asks for each
main question with a `next_question` tool and gives its read of the previous
answer (strong, adequate, weak); code moves the difficulty up or down a
level, counts the questions and records what was asked. The used plan, with
the questions asked and their levels, is saved on the interview (`plan`
column) for the scorecard (5.4). The room shows "Question n of 6" from the
agent's participant attributes. On Gemini Live, tools are set to blocking so
Lynx waits for the question before speaking.

**Two modes (5.3)**, chosen with `LYNX_INTERVIEW_MODE` on the agent:
`realtime` (the default) runs one speech-to-speech model, the
`interview_realtime` task with provider `google` (Gemini Live), `openai`
(OpenAI Realtime, `OPENAI_API_KEY`) or `livekit` (LiveKit Inference, audio
only: its realtime models don't take video). `pipeline` runs speech-to-text,
an LLM and text-to-speech through LiveKit Inference (tasks `interview_stt`,
`interview_llm`, `interview_tts`), with LiveKit's turn detector; the LLM gets
the candidate's newest camera frame with each answer. Swapping a model is a
`models.yaml` change or a `LYNX_MODEL_<TASK>` override. Switching the mode or
provider changes who hears and sees the candidate, so the consent wording
(and its version) changes with it.

**Recording (5.5): in the browser** (owner), changing ADR 0004 (LiveKit
Egress). The candidate's browser records their camera and both voices at 480p
and uploads to the private `interview-recordings` bucket, with consent. The
free plan's 60 recording minutes a month would cover about 5 interviews.
Recordings are kept 30 days until Supabase Pro, then the policy's 180 days.

Built in 5.5 (owner, 2026-12-08): only verification interviews are recorded
until we have paid storage (then every interview); for them the recording is
required, not optional; and the candidate, the Hyperlynx team and recruiters
the candidate shares it with can watch it. The room draws the camera onto an
854x480 canvas at 15 frames a second and mixes the candidate's microphone
with Lynx's voice (Web Audio) into one `MediaRecorder` file: WebM (VP8 and
Opus), or MP4 on Safari, at about 330 kbps, so a 12-minute interview is
about 30 MB; it stops before 45 MB (`RECORDING_MAX_BYTES`, under the
bucket's 50 MB). A browser that can't record can't start a verification
interview. After the room the end screen asks `apps/api` for a signed upload
link (`POST /me/interviews/:id/recording`), uploads the file straight to
Storage with progress, then has the API check it arrived
(`POST .../recording/saved`). The file is `<candidate>/<interview>.webm` in
`interview-recordings`, removed with the account. Playback is a signed link
valid one hour, made when the page loads. Recruiters get one only when the
candidate shares the recording, which needs the results shared too; the
candidate changes both on the interview page
(`PATCH /me/interviews/:id/sharing`, each change a `consents` row). A Vercel
Cron job (`GET /cron/recordings`, daily, with `CRON_SECRET`) deletes
recordings 30 days after they were saved (`RECORDING_KEEP_DAYS`) and marks
them deleted; the transcript and scorecard stay. Consent version
2026-12-08.1 adds `interview_recording` for verification interviews.

**Scorecard and badge (5.4)** (owner): "Lynx Verified" for a verification
interview scoring 70/100 or more with no proctoring flag left unreviewed,
shown with its date, valid 12 months.

Built in 5.4 as a focused scorecard (owner, 2026-12-07). Each track has five
skills, communication first (`SCORE_SKILLS` in `packages/shared`; their
meanings in `services/ai/lynx_ai/interview_score.py`). `services/ai`'s
`interview_score` task reads the transcript with the questions asked and
rates each skill from 1 to 5 against fixed anchors, relative to the
candidate's level, with a quote as evidence and a one-line note; it adds up
to three strengths, three things to work on and, per main question, what a
stronger answer would add. Code checks the model's work: exactly the track's
skills, each once, and a quote is kept only when its words appear in that
order in what the candidate said. `apps/api` computes the overall score
(mean of the skills x 20, so 0-100) and stores the scorecard on the
interview (`score`, `scorecard`, `scored_at`, rubric version
`SCORE_RUBRIC`). There is no verdict or label (AI-05); the score is
guidance. Scoring runs when the candidate first opens an ended interview
(`POST /me/interviews/:id/score`, synchronous like CV parsing, since Vercel
has no background jobs), guarded by a lock (`score_status` "scoring", stale
after 5 minutes) so it runs once; a failure can be retried and each try is
an `ai_calls` row (capped at 6 a day). An interview where the candidate said
fewer than 60 words or answered fewer than two times is marked "too short"
without an AI call. The badge is worked out when read (`verifiedUntil`),
never stored, so the 12 months and the proctoring hold (5.6) need no job.
Recruiters see, in the applicant panel of their own jobs, the newest shared
verification interview: the badge, the overall and skill scores and the
date, never the transcript or the coaching text.

**Proctoring (5.6)** (owner): flag, never fail (AI-05). Events with times,
small snapshots only at flagged moments, an integrity summary (clear, minor,
needs review) on the scorecard, and an admin review queue; "needs review"
holds the badge.

Built in 5.6 (owner, 2026-12-08): only verification interviews are
proctored, like recording. The candidate sees a calm notice in the room
while a flag lasts, and the summary with every flagged moment on their
interview page; recruiters see only the summary (clear, minor flags, under
review, cleared after review), never the moments; flags an admin upholds
mean no badge and nothing shared, the candidate reads why, and the usual
30-day wait applies before a retake. In the room, once Lynx joins,
`InterviewProctor` (`apps/web/src/lib/interviews/proctor.ts`) checks a
320x180 copy of the camera once a second: a covered or dark camera
(the camera check's light test), faces with MediaPipe BlazeFace (none, more
than one, or the head turned: the nose far off the line between the eyes),
and every other second a phone with EfficientDet-Lite0 (COCO's "cell
phone"). It listens for the tab being hidden, another window taking focus
and, when the interview started in full screen (verification asks for it),
leaving full screen. A condition is flagged only once it has lasted the
flag's `confirmS` (2 to 8 s, `PROCTORING_FLAGS`); camera flags keep a
320x180 JPEG from that moment. When a moment ends it goes, with its time
from the start of the recording, its length and the picture, to
`POST /me/interviews/:id/proctoring/events` a few at a time, after
`POST .../proctoring/start` said which checks the browser could run.
Pictures are stored in the private `proctoring-snapshots` bucket at
`<candidate>/<interview>-<event>.jpg` (removed with the account), linked for
an hour, and deleted after 30 days by the daily clean-up; the moments stay.
The API recomputes the summary (`integritySummary`) with each report and
when the agent reports the end: "needs review" for a phone or another
person even once, 60 s out of view (no face, covered or off), 120 s turned
away, the tab hidden 30 s or 3 times, another window 60 s or 5 times, or
when the camera checks never ran; leaving full screen is only ever minor.
"Needs review" holds the badge (`verificationHold`) until an admin, at
`/admin/interviews`, watches the recording from each moment and clears the
flags or upholds them with a note for the candidate
(`POST /admin/interviews/:id/review`). Consent version 2026-12-08.2 adds
`interview_proctoring` for verification interviews.

**Job interviews (5.7)** (owner, 2026-12-09): an interview for one job,
planned from the job description and the CV. Interview, then apply: when an
affiliated job asks for it (`job_postings.require_interview`), the candidate
takes it from the job's page and only then can apply; the application
carries it (`applications.interview_id`). One try per job: an interview that
started counts, completed or ended early, unless it failed on our side
(`job_interview_taken`); applying needs one that started and ended
(`interview_required`). Required job interviews (kind `job`) are recorded
(480p, 30 days) and proctored like verification, and give no badge.
Recruiters see, with the application only, the overall score, the five
skill scores and the integrity summary, never the transcript, the coaching
or the recording; flags the Hyperlynx team upholds hide it, as for
verification. Practice works for any job in the feed (kind `practice`,
track `job`): private, unrecorded, and one of the 3 practice interviews a
day. The job track's five skills are communication, knowledge for the role,
relevant experience, problem solving and motivation for the role
(`SCORE_SKILLS.job`, rubric 2026-12-09). An interview stores the job it was
for (`job_id`, and the title and company when it started); `interview_plan`
and `interview_score` get the title, company and description (plain text,
the first 6,000 characters in the prompt), and the plan's two track
questions test the job's main requirements in its own words. Lynx's brief
for the job track names the role and keeps it from speaking for the company
(pay, hiring decisions, next steps). Consent version 2026-12-09.1 adds job
interviews.

**Sharing** (owner): verification results are shared with recruiters by
default (the candidate can switch it off); practice interviews are never
shared; sharing the recording starts off. Each choice is a `consents` row.

**Testing** (owner): only what doesn't need a live interview is tested (API,
database, scoring, the agent's own logic with fakes) until a suitable key
exists. The video avatar (5.8) is left out for now.

## Consequences

- The whole pipeline is in place, but the first real interview happens only
  when the owner adds a Gemini key that can run Gemini Live.
- The candidate's voice and camera go to Google; with a free-tier key Google
  may use them, so only test data until a paid key (AI-02, KL-05).
- Browser recording costs nothing on LiveKit but is lost if the browser
  crashes mid-interview or the page closes before the upload ends (KL-46);
  LiveKit Egress remains the upgrade path. Like the room, it is untested in
  a live interview (KL-47).
- Free storage limits recordings to verification interviews, kept 30 days
  (KL-48); the Hyperlynx team plays them on the review page (5.6).
- Proctoring in the browser is a deterrent and a hint, not proof: it can be
  fooled (KL-50), its detectors are simple (KL-51), it is untested in a live
  room (KL-52), moments can be lost when the page closes (KL-53), and nobody
  is told when an interview waits for review (KL-54). A person decides every
  "needs review" (AI-05).
- Planned questions depend on free NVIDIA NIM models (KL-41); when they are
  slow or down, interviews use Lynx's own questions and aren't grounded in
  the CV. The pipeline and OpenAI modes are as untested as Gemini Live
  (KL-42).
- Job interviews (5.7) are as untested in a live room as the rest (KL-55);
  their scores reach the recruiter once the candidate opens the interview
  (KL-56); one try counts interviews that ended early, even when Lynx
  stopped reporting (KL-57); long descriptions are cut (KL-58); and a
  recruiter isn't told why an upheld interview is missing (KL-59).
- Scores appear only once the candidate opens the ended interview (KL-43),
  and come from free models (KL-44); the evals in
  `services/ai/evals/interview_score.py` check the scoring on synthetic
  transcripts.
