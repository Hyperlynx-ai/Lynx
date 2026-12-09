-- Fix (6.1): deleting the account of a visible candidate with a CV failed.
--
-- Deleting a user cascades to their candidate row (and its search index row)
-- and to their CV versions. The CV versions' trigger then updated the index
-- row after the candidate row was already gone, which the foreign key
-- refused, so the whole account deletion failed. When the candidate row is
-- gone, the index row goes with it: there is nothing to update.

create or replace function public.candidate_search_cv_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.candidates where user_id = old.user_id) then
      return old;
    end if;
    update public.candidate_search
      set listed = false, cv_version_id = null, headline = null, skills = '{}',
          languages = '{}', years_experience = null, document = null,
          document_hash = null, embedding = null
      where user_id = old.user_id and cv_version_id = old.id;
    update public.candidate_search set requested_at = now() where user_id = old.user_id;
    return old;
  end if;
  update public.candidate_search set requested_at = now() where user_id = new.user_id;
  return new;
end;
$$;

revoke execute on function public.candidate_search_cv_changed() from public, anon, authenticated;
