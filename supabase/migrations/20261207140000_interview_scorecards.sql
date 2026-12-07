-- Chunk 5.4: Lynx's scorecard for an interview (ADR 0013).
-- apps/api scores an ended interview when the candidate first opens it:
-- services/ai's interview_score task rates five skills of the track from the
-- transcript, and apps/api stores the scorecard (packages/shared Scorecard)
-- with the overall score (0-100) next to it for the "Lynx Verified" badge.
-- Written by apps/api only; candidates read their own, recruiters see shared
-- verification results through apps/api.
alter table public.interviews
  -- null: not tried yet; scoring: a request is scoring it now (since
  -- scoring_started_at); done; failed (the candidate can try again);
  -- skipped: too little was said to score.
  add column score_status text check (score_status in ('scoring', 'done', 'failed', 'skipped')),
  add column scoring_started_at timestamptz,
  add column score smallint check (score between 0 and 100),
  add column scorecard jsonb check (
    scorecard is null or (jsonb_typeof(scorecard) = 'object' and pg_column_size(scorecard) <= 65536)
  ),
  add column scored_at timestamptz,
  add constraint interviews_scored_has_scorecard check (
    score_status is distinct from 'done'
    or (score is not null and scorecard is not null and scored_at is not null)
  );

comment on column public.interviews.scorecard is
  'Lynx''s scorecard (chunk 5.4): skill scores with quoted evidence, strengths, improvements, feedback per question. Written by apps/api only.';
comment on column public.interviews.score is
  'Overall score 0-100 (average skill score x 20). 70 or more on a completed verification interview is "Lynx Verified" for 12 months.';

-- Candidates read their own scorecards (like the transcript).
grant select (score_status, score, scorecard, scored_at) on public.interviews to authenticated;

-- The latest scored verification interview per candidate (the badge).
create index interviews_verified on public.interviews (candidate_id, ended_at desc)
  where kind = 'verification' and status = 'completed' and score_status = 'done';
