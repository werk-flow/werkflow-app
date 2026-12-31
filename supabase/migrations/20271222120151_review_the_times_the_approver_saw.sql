-- An approval or rejection of recorded time covers only what the approver saw
-- (werk-flow/werkflow-planning#1531). review_time_entries takes entry ids alone, so an
-- entry somebody changed after the approver read it was approved with its new time.
--
-- review_seen_time_entries takes each entry with the updated_at the approver saw, as
-- save_time_entry_block does, and refuses the whole batch with stale_version when one
-- differs. It compares under the row locks of app_private.lock_time_entry_batch, which
-- the decision keeps until it commits. The actor's access must be in effect, which the
-- membership row that lock_time_entry_batch reads does not say.
--
-- Expand-only: review_time_entries stays as it is, because the previous build calls it.
-- Once a release has replaced that build, a later migration moves its body in here and
-- drops it: until then a caller of the old function still decides without versions.
--
-- Refusals: those of review_time_entries, and stale_version. Returns the number of
-- reviewed entries.
create function public.review_seen_time_entries(
  p_actor_id uuid,
  p_organization_id uuid,
  p_versions jsonb,
  p_decision text,
  p_authorized_user_ids uuid[]
)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_entry_ids uuid[];
begin
  -- Before the entries, as save_time_entry_block does: a suspension that commits between the
  -- action's check and this call refuses the decision, and a later one waits for its commit.
  if app_private.effective_member_role(p_organization_id, p_actor_id) is null then
    raise exception 'not_a_member';
  end if;
  v_entry_ids := array(
    select (version ->> 'id')::uuid from jsonb_array_elements(p_versions) version
  );
  perform app_private.lock_time_entry_batch(p_actor_id, p_organization_id, v_entry_ids);
  if exists (
    select 1 from jsonb_array_elements(p_versions) version
    join public.time_entries entry on entry.id = (version ->> 'id')::uuid
    where entry.organization_id = p_organization_id
      and entry.updated_at is distinct from (version ->> 'updated_at')::timestamptz
  ) then
    raise exception 'stale_version';
  end if;
  return public.review_time_entries(
    p_actor_id, p_organization_id, v_entry_ids, p_decision, p_authorized_user_ids
  );
end;
$$;

revoke all on function public.review_seen_time_entries(uuid, uuid, jsonb, text, uuid[])
  from public, anon, authenticated;
grant execute on function public.review_seen_time_entries(uuid, uuid, jsonb, text, uuid[]) to service_role;
