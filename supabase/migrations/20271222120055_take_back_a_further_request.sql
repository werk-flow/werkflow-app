-- The office takes back what it asked the customer of a sent case for (werk-flow/werkflow-planning#1279).
--
-- Expand-only: one new function. It locks the case first, as every function of a further request does, so an answer that
-- came first stays and one that comes later is refused.
--
-- Prevention: Tier 1 (the grants), Tier 2 supabase/tests/photo_case_rounds.sql and
-- supabase/tests/photo_case_round_concurrency.sql.

-- Takes an open request back. Photos the customer uploaded for it and never sent go; its links say that nothing is
-- missing. A repeat changes nothing.
-- Refusals: not_authorized, automation_not_released, photo_case_not_found, photo_case_received, photo_case_changed.
create function public.withdraw_photo_case_round(
  p_actor_id uuid, p_organization_id uuid, p_case_id uuid, p_round_id uuid
)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_round public.photo_case_rounds;
begin
  perform app_private.require_photo_case_actor(p_organization_id, p_actor_id);
  perform 1 from public.photo_cases photo_case
  where photo_case.organization_id = p_organization_id and photo_case.id = p_case_id
  for update;
  if not found then raise exception 'photo_case_not_found'; end if;
  select round.* into v_round from public.photo_case_rounds round
  where round.organization_id = p_organization_id and round.case_id = p_case_id and round.id = p_round_id;
  if not found then raise exception 'photo_case_changed'; end if;
  if v_round.answered_at is not null then raise exception 'photo_case_received'; end if;
  if v_round.ended_at is not null then
    if exists (
      select 1 from public.photo_case_rounds round
      where round.organization_id = p_organization_id and round.case_id = p_case_id and round.asked_at > v_round.asked_at
    ) then raise exception 'photo_case_changed'; end if;
    return;
  end if;
  update public.photo_case_rounds round set ended_at = now()
  where round.organization_id = p_organization_id and round.id = p_round_id;
  delete from public.photo_case_files file
  where file.organization_id = p_organization_id and file.case_id = p_case_id and file.document_id is null;
  perform app_private.note_photo_case_files(p_organization_id, p_case_id);
end;
$$;
revoke all on function public.withdraw_photo_case_round(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.withdraw_photo_case_round(uuid, uuid, uuid, uuid) to service_role;
