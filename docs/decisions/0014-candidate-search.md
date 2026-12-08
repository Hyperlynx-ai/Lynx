# 0014: Recruiter candidate search (Phase 6)

- Status: accepted
- Date: 2026-12-09
- Decided by: owner (the four Phase 6 questions, all answered on
  2026-12-09); details by the building agent.

## Context

Phase 6 lets approved recruiters find candidates (roadmap 6.1-6.3): an index
of candidates who agreed to be found, a plain-language search turned into
filters and similarity and re-ranked with reasons, and full profiles with a
daily view limit against bulk copying. Candidates opted in during onboarding
(chunk 2.3) with "Let approved recruiters find my profile", worded as
"They see your profile, your CV and your interview results"; contact details
are a second, separate choice ("Without this, they contact you through
Hyperlynx"). Matching (3.7, ADR 0011) already embeds candidate profiles with
NVIDIA's `nemotron-3.5-embed-1b` in the jobs workflow. Free AI providers may
use what we send (AI-02, KL-05): test data only until a paid key.

## Decision

**Who can be found** (owner): candidates who opted in **and** have a CV Lynx
has read. A profile without a CV says too little to rank and would waste a
recruiter's daily views.

**Names in results** (owner): the results list shows the **first name and
initial** ("Nia C.") with the role, years, country, top skills, the Lynx
Verified badge and Lynx's reason. The full name shows when the full profile
is opened.

**View limit** (owner): **50 full profiles a day per recruiter**. Every
opening is logged. Applicants to the recruiter's own jobs never count.

**Contact** (owner): when a candidate hides their email and phone, the
recruiter can **invite them to apply** for one of their published jobs; the
candidate gets an in-app notification (email in Phase 8) and decides. No
free-text messages.

**The index (6.1).** `public.candidate_search` holds one row per candidate
who is visible and onboarded. Triggers keep it in step: a change to the
profile, the consent or a CV version asks for a rebuild; turning visibility
off deletes the row at once; deleting the CV the row was built from unlists
the candidate at once. The indexer (`python -m lynx_ai.search index`, a step
of the jobs workflow after matching, hourly for changes and daily for
everyone) builds a **search document** from the profile and the matching CV
(the version chosen in the CV editor, else the newest one not tailored to a
job): target roles, level, education, location, countries, work
authorization, headline, summary, skills, jobs with two highlights each,
education, languages and certifications. It never reads the name, contact
details or Lynx's facts from chat (the consent covers the profile, the CV
and interview results only). Years of experience are estimated from the CV's
dates. The document is embedded as a passage with the same model as matching
(a recruiter's query will be embedded as a query), only when its text
changed. Rows are only updated by the indexer, never created, so an opt-out
during a run sticks. Candidates may read whether they are listed, nothing
else; recruiters will reach the index only through the API (6.2).

**Read live, not indexed.** The profile's own fields (roles, countries,
level, visa) stay in `public.candidates` and interview results (badge,
shared scores, reviews) stay with the interviews: search joins them live, so
an opt-out, a new answer or an upheld review is never stale in results.

**Search (6.2).** A recruiter of an approved company types who they need in
plain words, with optional filters (country, level, years, skills, Lynx
Verified; a minimum interview score in the API). `services/ai` reads the
words without a model, so it is fast, free and the same every time
(`POST /v1/search/query`): the countries named by country or city, a
minimum of years, "verified", and words about protected attributes (age,
gender, family, religion, nationality, health, looks), which are dropped and
shown to the recruiter (AI-05). What remains is embedded as a query. The
database (`candidate_search_run`) filters listed candidates and ranks them
by cosine similarity, a small boost for Lynx Verified, and stores the top 50
with the search (`candidate_searches`, kept 30 days; the daily index run
deletes older ones). When the AI service, its daily cap or the embedding
fails, the words are matched as keywords instead. The same search within 15
minutes reuses the stored one, so reloading costs no AI call. Results are
read live (`candidate_search_page`): a candidate who opts out disappears
from stored searches, the name is cut to first name and initial in the
database, and no contact details are returned. Then the results page asks
Lynx for a second look (`candidate_rerank`, a free NVIDIA model with Gemini
fallbacks): the top 20 search documents, without names, with the cleaned
words and, for "Find candidates for this job", the job's title and
description. Lynx gives each a fit and one sentence, and the top 20 are
reordered by fit. The prompt forbids judging or mentioning protected
attributes, and its eval checks the reasons for them. Caps: 100 searches
and 40 re-rankings a day per recruiter.

## Consequences

- Search can only be as fresh as the last workflow run for CV-derived fields
  (minutes when the API starts the run, else within the hour): KL-60.
- Years of experience are an estimate from free-text dates: KL-61.
- Profile and CV text (without name or contact details) goes to NVIDIA's
  free embedding API, as for matching (KL-21, AI-02).
- The vector search is an exact scan (no HNSW index): fine for tens of
  thousands of candidates: KL-62.
- Protected words are found with an English word list (KL-63); without the
  AI service, search falls back to keywords (KL-64); the 50 closest
  profiles show however far they are (KL-65); Lynx re-ranks only the top 20,
  through the open page (KL-66).
- Recruiters' search words and the top 20 documents (no names or contact
  details) go to free model providers, as for job matching (KL-21, AI-02).
- 6.3 adds full profiles, the view log and limit, shortlists and invites,
  with new consent wording for invites ("through Hyperlynx" becomes "they
  can invite you to apply").
