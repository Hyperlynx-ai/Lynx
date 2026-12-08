-- Interview proctoring (chunk 5.6, ADR 0013). The candidate's browser
-- watches a verification interview (faces, a phone, the camera, the tab and
-- full screen) and reports flagged moments to apps/api, with a small
-- snapshot of camera flags in the private proctoring-snapshots bucket.
-- apps/api works out the integrity summary; "needs review" holds the
-- Lynx Verified badge until the Hyperlynx team clears it. Flags never fail
-- anyone on their own (policy AI-05).

alter table public.interviews
  -- When the browser started watching, and which checks it could run
  -- (face, phone, tab, fullscreen). Null when it never reported.
  add column proctoring_started_at timestamptz,
  add column proctoring_checks text[]
    check (proctoring_checks <@ array['face', 'phone', 'tab', 'fullscreen']),
  add column integrity text check (integrity in ('clear', 'minor', 'needs_review')),
  -- The Hyperlynx team's review of an interview that needed it.
  add column integrity_review text check (integrity_review in ('cleared', 'upheld')),
  add column integrity_review_note text check (char_length(integrity_review_note) <= 500),
  add column integrity_reviewed_by uuid references auth.users (id) on delete set null,
  add column integrity_reviewed_at timestamptz,
  add constraint interviews_integrity_reviewed check (
    integrity_review is null or integrity_reviewed_at is not null
  ),
  -- An upheld flag always tells the candidate why.
  add constraint interviews_integrity_upheld_note check (
    integrity_review is distinct from 'upheld'
    or coalesce(char_length(integrity_review_note), 0) > 0
  );

comment on column public.interviews.integrity is
  'Proctoring summary (5.6): clear, minor or needs_review; null when the interview was not proctored.';
comment on column public.interviews.integrity_review is
  'The Hyperlynx team''s decision on flags: cleared (the badge stands) or upheld (no badge, not shared).';

-- The candidate can see their own summary and its review; apps/api serves the details.
grant select (
  proctoring_started_at, integrity, integrity_review, integrity_reviewed_at
) on public.interviews to authenticated;

-- The admin review queue: completed interviews that need review and have none yet.
create index interviews_integrity_queue
  on public.interviews (ended_at)
  where integrity = 'needs_review' and integrity_review is null;

create table public.interview_proctoring_events (
  id uuid primary key default gen_random_uuid(),
  interview_id uuid not null references public.interviews (id) on delete cascade,
  kind text not null check (kind in (
    'no_face', 'several_faces', 'looking_away', 'phone', 'camera_covered', 'camera_off',
    'tab_hidden', 'focus_lost', 'fullscreen_exit'
  )),
  -- Seconds into the interview when it began, and how long it lasted.
  at_s integer not null check (at_s between 0 and 7200),
  duration_s integer not null check (duration_s between 0 and 7200),
  -- <candidate id>/<interview id>-<event id>.jpg in proctoring-snapshots;
  -- null for flags without a picture, and once the snapshot is deleted.
  snapshot_path text check (char_length(snapshot_path) <= 200),
  snapshot_deleted_at timestamptz,
  created_at timestamptz not null default now()
);

comment on table public.interview_proctoring_events is
  'Moments the candidate''s browser flagged during a proctored interview (5.6). Only apps/api reads and writes them.';

create index interview_proctoring_events_interview
  on public.interview_proctoring_events (interview_id, at_s);

-- The daily clean-up looks for snapshots past their retention.
create index interview_proctoring_events_snapshots
  on public.interview_proctoring_events (created_at)
  where snapshot_path is not null;

-- Server only: row-level security on with no policies, and no grants.
alter table public.interview_proctoring_events enable row level security;
revoke all on public.interview_proctoring_events from anon, authenticated;

-- Snapshots are small JPEGs (320x180): at most 200 KB.
update storage.buckets
set file_size_limit = 204800,
    allowed_mime_types = array['image/jpeg']
where id = 'proctoring-snapshots';
