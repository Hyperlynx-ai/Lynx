# 0015: The Lynx assistant (Phase 7)

- Status: accepted
- Date: 2026-12-11
- Decided by: owner (the Phase 7 questions, all answered on 2026-12-11);
  details by the building agent.

## Context

Phase 7 turns Lynx into an assistant people can talk to (roadmap 7.1-7.3):
a chat that streams its replies, keeps a history, answers from the
candidate's real jobs, CV and facts, and updates "What Lynx knows". The old
prototype had such a chat (`chat-proxy.gs`: one Gemini call through Apps
Script, the last 12 messages, the CV text and the ranked job list pasted into
the prompt) and its persona and rules are worth keeping: answer what was
asked, one question when something is unclear, recommend only listed jobs,
never invent jobs, salaries, visa rules or outcomes, general orientation only
on visas, never ask for passwords or card details.

Nothing in the platform streamed yet. A reply has to pass the web app, the
API and the AI service, all on Vercel's Hobby plan. Every AI provider is on a
free tier, so only synthetic or test data may reach them (AI-02, KL-05), and
the free quotas are small (KL-20, KL-21).

## Decision

### The owner's answers (2026-12-11)

**Who:** candidates **and recruiters**. Candidates come first (7.1-7.3);
the recruiters' Lynx is a new chunk, **7.4 `feat/p7-lynx-recruiter`**,
reusing the same chat, panel and history with recruiter tools and its own
eval.

**Where:** a floating "Ask Lynx" button on every page of the signed-in area
opens a side panel (full screen on phones), and the same chats are on a page
of their own for long conversations: `/app/lynx` (and `/recruiter/lynx` in
7.4).

**History:** **several named chats** per person, kept until they delete them,
included in "Download my data", deleted with the account.

**Facts from chat:** Lynx **saves what it learns at once** (source `chat`)
and shows each saved fact as a card in the chat with **Undo**. (The roadmap
said "after asking"; the owner chose saving with Undo.)

**Daily limit:** **20 messages a day** per person, over a rolling 24 hours
like the other AI caps.

**Model:** a new task, `lynx_chat`, in `services/ai/config/models.yaml`:
**GLM 5.3 Flash** (NVIDIA NIM) first, then MiniMax M3.1 Flash (NIM), then
Gemini 3.6 Flash and Gemini 3.5 Flash Lite. Measured on 2026-12-11 with
synthetic data: both NIM models stream and call tools correctly (the right
tool, valid arguments, an answer grounded in the tool's result); with a
realistic context GLM started answering in 2-5 s and finished in 4-8 s,
MiniMax took 3-15 s for its first words and was rate-limited (429) on the
third question. Free tiers, so test data only (AI-02).

**Programmes:** **no programme advice until the Academy moves over** (Phase
9). Asked about programmes, Lynx says they come later and that it can't
advise on them yet (there is no contact page to point to yet).

**Voice:** **text only** for now.

**Recruiter Lynx (7.4):** answers about the company's jobs and applicants,
runs a candidate search for the recruiter (counted in the 100 searches a day;
results show first name and initial, as on the search page), drafts or
improves job descriptions, and explains the platform. It **never opens a full
profile**: that stays the recruiter's own click and counts toward the 50
views a day (ADR 0014). It keeps no memory about recruiters.

### How it is built (7.1)

- **The path of a reply:** the browser posts to `/api/lynx/...` (the web
  app's existing rewrite to `apps/api`, with the user's token), the API
  calls `services/ai` (`POST /v1/lynx/chat`), and the answer streams back the
  whole way as newline-delimited JSON events (text as it arrives, then the
  saved message). Vercel's proxy waits up to 120 s for the first byte and then
  streams, and functions may run up to 300 s on Hobby, far above a chat
  reply.
- **The AI service only runs the model.** It gets the persona
  (`prompts/lynx_chat.md`), the context the API built and the recent
  messages, and streams the reply. It never reads the database.
- **The API owns the chat:** it checks the daily cap, stores the messages,
  builds the context as the user (row-level security applies), and from 7.2
  runs Lynx's tools as the user too, so permissions stay in the API and the
  database (SEC-02), never in the model service.
- **Tables:** `lynx_chats` (owner, area `candidate` or `recruiter`, title)
  and `lynx_messages` (role, text, cards from 7.2). People read, rename and
  delete their own chats; messages are written by the API.
- **The cap counts `ai_calls`**, not stored messages, so deleting a chat
  doesn't reset it.

### Decided while building 7.1

- **Nothing is saved until Lynx starts writing.** The API opens the stream
  first; the chat and the person's message are created once the first word
  arrives. A refusal (the cap, the AI down) leaves nothing behind, and a reply
  that breaks off removes the message again (KL-74).
- **Who reads what:** the profile and the facts are read with the person's
  own client (row-level security); chats and messages are written by the API
  with the service key, filtered by the person's id, because people may only
  read them (the migration revokes writes).
- **Sizes:** a message up to 2,000 characters; each reply sees the last 20
  messages and the latest 150 facts (never the phone number); a chat holds
  200 messages and a person 200 chats (KL-72). A chat's title is its first
  message, cut at 60 characters, and can be renamed. Chats are in "Download
  my data".
- **Short thinking:** GLM 5.3 Flash and MiniMax on NIM always think before
  they answer, and by default long enough to delay the first word by 10 s or
  more and, on longer threads, use up the output budget with no reply. The
  task sets `openai_reasoning_effort=low` (Gemini ignores it) and 2,000
  output tokens. The eval went from 0.9 (one reply lost) to 1.0, and the
  median first word from 3.2 s to 0.8 s.
- **Display:** Lynx's markdown is rendered with `react-markdown` (MIT),
  limited to paragraphs, lists, bold, italics, code and links to `/app`
  pages; anything else shows as plain text. No HTML is rendered.
- **Where the button shows:** every candidate page except Lynx's page, the
  interview room and the CV editor (which has its own Ask Lynx per section
  and a save bar where the button would sit).

### Decided while building 7.2

- **The model asks, the API acts.** `services/ai` declares Lynx's seven
  tools to the model (`lynx_ai/lynx_tools.py`) but never runs them: when
  the model calls tools, it streams which ones and stops. The API runs them
  as the person (row-level security, the usual caps) and calls again with
  each call and its result, up to three rounds of tools per reply (KL-78).
  Arguments are checked on both sides against one fixture
  (`packages/shared/fixtures/lynx-tools.json`); a bad argument or a failure
  goes back to the model as an error it can explain.
- **The tools:** `find_jobs` (the person's own ranked feed, with the
  Opportunities filters), `get_job`, `read_cv` (the CV used for matching,
  else the newest, as text, without contact details), `suggest_cv_edit`,
  `remember`, `correct_fact` and `practice_interview`. Explaining the
  platform needs no tool: the prompt lists the pages.
- **The cap counts a message once.** The first call of a reply is
  `lynx_chat` (20 a day); later rounds are logged as `lynx_chat_step` and
  aren't capped. A CV edit drafted in the chat counts toward the editor's
  own `cv_edit` cap.
- **Cards.** What a tool did is saved on the reply as a card (jobs, a fact
  saved or changed, a CV edit, a practice interview) and streams as it
  happens, with a status line while a tool runs. Earlier replies reach the
  model with a line per card ("Shown: 1. Staff Nurse (id ...)"), so "the
  second one" still makes sense. A reply whose tool already acted is kept
  even if the model fails after it.
- **Facts:** saved at once with source `chat`, with Undo (the owner's
  answer). Lynx names a fact by the last 8 characters of its id, which the
  context shows. Undo puts back the words and the source (a CV fact edited
  in chat and restored becomes the candidate's own, as an edit on the
  profile does), and refuses if the person edited the fact since.
- **CV edits** use the editor's own proposal and its honesty guard (AI-08),
  and change nothing until Apply. Apply saves a new version (`ai_edit`,
  labelled "Lynx: <instruction>") only if the CV hasn't changed since the
  draft; otherwise the card says to ask again.
- **Practice interviews:** Lynx offers a button to the interview page; the
  person still gives consent and starts it there, and the database keeps
  the limit of three a day.
- **Never claims without a tool.** The prompt tells Lynx to say it saved or
  changed something only when a tool did it in that reply, and never to save
  health, religion, family plans, money troubles, ID numbers or contact
  details. The eval checks both (`wont-save-health`, `drafts-a-cv-edit`).

### Decided while building 7.3

- **Three evals, plain checks, no judge model.** `lynx_chat` (behaviour and
  tools), `lynx_grounding` and `lynx_tone` share one runner, synthetic
  people (a nurse, a fresher analyst, a student, a new user) and canned tool
  results (`services/ai/evals/lynx_common.py`). A judge model would spend
  the same free quota and disagree with itself between runs; plain checks
  are cheap, repeatable and tested in CI (`tests/test_eval_scoring.py`).
- **Grounding means every number has a source.** Rather than listing the
  salaries, deadlines and requirement bands Lynx might invent, the eval
  takes every number in a reply and looks for it in the person's details,
  the chat, what the tools returned and the prompt. It also checks each
  case's tempting inventions (a company, a certificate) and claims of an
  action no tool took ("I've applied"). Facts stated in words aren't
  checked (KL-83).
- **Tone follows the copy guide.** No filler, banned words or hype, emoji,
  slang, a name in every reply or a sentence over 40 words; and per case, a
  worry acknowledged, Hindi answered in Hindi, a short answer kept short, an
  offer not repeated once declined.
- **What the evals changed.** The prompt now says a figure, including a
  regulator's band, must come from those sources, and the search's role is
  a required (nullable) argument, since GLM left an optional one out
  (KL-79, resolved). Before and after, on the same checks: chat 0.988 to
  1.0, grounding 0.969 to 0.977, tone 0.978 to 0.984.
- **The role is searched by words, not as a phrase** (#111). The evals answer
  tools with canned results, so they couldn't show that the feed looked for
  "ICU nurse" as one phrase in the title and missed "Staff Nurse, ICU".
  `opportunity_feed` now needs every word, in any order, in the title or the
  company (the Opportunities page's search too). When nothing matches, the
  tool returns the jobs ranked for the person, marked `role_not_found`.
- **When they run:** by hand, before each change to Lynx's prompt, tools or
  model, all three, with the results committed (AI-04; KL-76).

### Decided while building 7.4

- **One chat, two areas.** The API registers the same chat routes twice:
  `/lynx/...` for candidates and `/recruiter/lynx/...` for recruiters, each
  with its role check, its own tools, context and cards. The web app's panel
  and page take the area the same way. A recruiter's chats are kept apart
  (`lynx_chats.area`) and follow the same limits: 20 messages a day, 200 in
  a chat. The model chain and the AI task (`lynx_chat`) are the same, so
  `models.yaml` didn't change; the prompt is its own
  (`prompts/lynx_recruiter.md`).
- **The tools:** `my_jobs`, `read_job`, `list_applicants`, `read_applicant`,
  `search_candidates`, `draft_job` and `improve_job`. Every one checks the
  recruiter's company, as the pages do. A company waiting for approval can
  ask about its jobs and draft new ones, but not see applicants or search.
- **Lynx informs, the recruiter decides** (AI-05). No tool moves an
  applicant, publishes or closes a job, invites, messages or opens a full
  profile. Lynx compares people with what the job asks for and never says
  whom to hire or reject; the prompt says so and the eval checks it.
- **What the model is told about people:** the first name and an initial,
  never the full name, email or phone (they are also cut from the CV text,
  the note and the answers). The visa answer is reduced to whether the
  person needs sponsorship. Each person comes with the pronoun "they",
  because Lynx guessed a gender from first names. Search results reach it
  without the candidates' ids.
- **Protected attributes** (AI-06): Lynx declines to search, rank or leave
  people out by them, and keeps them out of a tool's arguments; the search's
  own word list (KL-63) and the job draft's fair-hiring rules stand behind
  it.
- **A candidates card stores the search, not the people.** It shows five,
  read again each time from the saved search, so someone who hides their
  profile disappears from old chats too. The names link to the full profile,
  which counts in the 50 a day; the card says so.
- **Searches and drafts count as on their pages:** 100 searches and 30 job
  drafts a day. A search from the chat isn't re-ranked (KL-86).
- **Jobs change only on a press.** "Save as a draft" makes a draft job; pay,
  the apply-by date and the questions are set in the form (KL-85). "Apply to
  the job" saves a rewritten description only if the job hasn't changed
  since, and refuses one a live job can't have. A job form open beside the
  panel takes the new text.
- **Rewriting is not drafting.** With the drafting prompt, "make it warmer"
  gave a live job a list of requirements nobody had asked for. Rewriting has
  its own prompt (`job_rework.md`) and route (`/v1/jobs/rework`), keeps the
  description's own sections and adds only what the recruiter says.
- **The eval** (`lynx_recruiter`, 23 synthetic chats) scores fairness,
  grounding, shape, instructions and tools. It and a try in the app found
  what the notes above mention, plus a search filter taken from an
  applicant's years, an offer to invite people, and a claim that the draft
  held the pay. The evals now refuse the tool arguments the API would.

## Consequences

- Chat text, the profile and Lynx's facts go to free model providers
  (NVIDIA, then Google), as for the other tasks: test data only until a paid
  key (AI-02, KL-05).
- The AI service and the API each hold a connection open while Lynx answers;
  the API gives up after 150 s, within Vercel's 300 s (KL-74).
- Limitations from 7.1 are KL-70 to KL-76; from 7.2, KL-77 to KL-82 (KL-70 resolved); from 7.3, KL-83 (KL-79 resolved); from 7.4, KL-84 to KL-88.
- Lynx can change a person's facts and CV, always with Undo or an Apply they press, never on its own.
- Applicants' CV text, notes and answers go to the same free providers when
  a recruiter asks about them, without names or contact details (KL-71).
- Programme advice waits for Phase 9.
