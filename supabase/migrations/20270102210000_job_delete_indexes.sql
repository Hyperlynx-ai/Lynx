-- Deleting old jobs is fast again (ADR 0011).
--
-- The daily run deletes jobs that expired more than 30 days ago. For every
-- deleted job the database looks for rows that point at it. Two of those
-- columns had no index, so each deletion read the whole table, and the
-- clean-up ran into the two-minute limit on 2027-01-02, the first day there
-- were many such jobs.

create index jobs_duplicate_of on public.jobs (duplicate_of)
  where duplicate_of is not null;

create index interviews_job on public.interviews (job_id)
  where job_id is not null;
