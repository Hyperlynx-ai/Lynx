-- Chunk 5.3: the questions Lynx planned for an interview and how it went.
-- Written once by apps/api when the agent reports the end of the interview;
-- read by the scorecard (5.4). Shape: UsedPlan in packages/shared
-- (fieldOfWork, level, strengths, gaps, claims, questions with an easier,
-- standard and harder version, source "ai" or "fallback", and `asked`: each
-- main question's number, topic, difficulty level and time).
alter table public.interviews
  add column plan jsonb check (
    plan is null or (jsonb_typeof(plan) = 'object' and pg_column_size(plan) <= 65536)
  );

comment on column public.interviews.plan is
  'The plan the interview agent used and the questions it asked (chunk 5.3). Written by apps/api only.';
