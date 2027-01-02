-- Which model made a job's embedding (chunk 9.1, ADR 0017).
--
-- Vectors of different models can't be compared. Each job now remembers its
-- model: when the model in services/ai/config/models.yaml changes, the jobs
-- workflow embeds every job again, and the matcher only looks at jobs of the
-- current model. Candidates don't need this: their profile_hash and
-- document_hash contain the model's name.
--
-- Existing rows stay null (NVIDIA nemotron-3.5-embed-1b), so they are all
-- embedded again with the new model.

alter table public.jobs add column embedding_model text
  check (char_length(embedding_model) <= 100);

comment on column public.jobs.embedding_model is
  'The model (services/ai/config/models.yaml) that made the embedding; null before 2027-01.';

-- Everyone's profile and search document are embedded again in the next run.
update public.candidate_match_state set requested_at = now();
update public.candidate_search set requested_at = now();
