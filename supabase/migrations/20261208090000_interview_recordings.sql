-- Interview recordings (chunk 5.5, ADR 0013). The candidate's browser records
-- a verification interview (camera and both voices) and uploads it to the
-- private interview-recordings bucket with a signed upload link from
-- apps/api. Recordings are kept 30 days (until Supabase Pro, then 180) and
-- deleted by apps/api's daily job; the row keeps that it was deleted.

alter table public.interviews
  add column recording_status text
    check (recording_status in ('uploading', 'ready', 'failed', 'deleted')),
  -- <candidate id>/<interview id>.webm or .mp4 in the interview-recordings bucket.
  add column recording_path text check (char_length(recording_path) <= 200),
  add column recording_media_type text
    check (recording_media_type in ('video/webm', 'video/mp4')),
  add column recording_bytes integer check (recording_bytes >= 0),
  -- When the browser asked for the upload link, and when the file was confirmed.
  add column recording_requested_at timestamptz,
  add column recording_saved_at timestamptz,
  add constraint interviews_recording_saved check (
    recording_status is distinct from 'ready'
    or (recording_path is not null and recording_saved_at is not null)
  );

comment on column public.interviews.recording_status is
  'Recording (5.5): null when none was made; uploading, ready, failed, or deleted after the retention period.';
comment on column public.interviews.recording_path is
  'Object path in the private interview-recordings bucket; only apps/api reads it.';

-- The candidate can see their own recording's state; the path stays server-side.
grant select (
  recording_status, recording_media_type, recording_bytes, recording_saved_at
) on public.interviews to authenticated;

-- The daily clean-up looks for recordings past their retention.
create index interviews_recordings_kept
  on public.interviews (coalesce(recording_saved_at, recording_requested_at))
  where recording_status in ('uploading', 'ready', 'failed');

-- Only browser recordings now (LiveKit Egress was dropped, ADR 0013), at most
-- 50 MiB (Supabase's free plan limit; the browser stops before 45 MiB).
update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array['video/webm', 'video/mp4']
where id = 'interview-recordings';
