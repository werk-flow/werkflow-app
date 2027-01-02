create or replace function public.set_work_blocker_state(
  p_organization_id uuid,
  p_actor_id uuid,
  p_blocker_id uuid,
  p_expected_version bigint,
  p_state public.work_blocker_state,
  p_note text,
  p_reason public.work_blocker_reason default null,
  p_details text default null,
  p_responsible_employee_record_id uuid default null,
  p_next_review_date date default null
)
returns bigint
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_role public.org_role;
  v_is_manager boolean;
  v_current public.work_blockers%rowtype;
  v_before jsonb;
  v_next_version bigint;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_note is null or length(v_note) not between 3 and 1000 then
    raise exception 'work_blocker_note_required';
  end if;
  select m.role into v_role from public.organization_members m
  where m.organization_id = p_organization_id and m.user_id = p_actor_id;
  if v_role is null then raise exception 'work_blocker_not_authorized'; end if;
  v_is_manager := v_role in ('admin', 'buero');
  select * into v_current from public.work_blockers b
  where b.id = p_blocker_id and b.organization_id = p_organization_id
  for update;
  if not found then raise exception 'work_blocker_not_found'; end if;
  if v_current.version <> p_expected_version then raise exception 'work_blocker_stale_version'; end if;
  if not v_is_manager and not exists (
    select 1 from public.employee_records e
    where e.id = v_current.responsible_employee_record_id and e.user_id = p_actor_id
  ) then raise exception 'work_blocker_not_authorized'; end if;
  if v_current.kind = 'parking' then
    if not v_is_manager then raise exception 'work_blocker_not_authorized'; end if;
    raise exception 'work_blocker_invalid_input';
  end if;
  if v_current.state = p_state then raise exception 'work_blocker_same_state'; end if;
  v_before := to_jsonb(v_current);
  v_next_version := v_current.version + 1;

  if p_state = 'resolved' then
    update public.work_blockers set
      state = 'resolved', version = v_next_version, updated_by = p_actor_id,
      updated_at = now(), resolved_by = p_actor_id, resolved_at = now(),
      resolution_note = v_note
    where id = p_blocker_id;
    insert into public.work_blocker_events (
      organization_id, blocker_id, event_type, before_state, after_state, created_by
    ) select p_organization_id, p_blocker_id,
      'resolved',
      v_before, to_jsonb(b), p_actor_id
    from public.work_blockers b where b.id = p_blocker_id;
  else
    if p_reason is null or p_responsible_employee_record_id is null
      or p_next_review_date is null
      or (p_reason = 'other' and nullif(btrim(coalesce(p_details, '')), '') is null)
    then raise exception 'work_blocker_invalid_input'; end if;
    update public.work_blockers set
      state = 'open', reason = p_reason,
      details = nullif(btrim(coalesce(p_details, '')), ''),
      responsible_employee_record_id = p_responsible_employee_record_id,
      next_review_date = p_next_review_date, version = v_next_version,
      updated_by = p_actor_id, updated_at = now(), resolved_by = null,
      resolved_at = null, resolution_note = null, is_legacy = false,
      legacy_source = null
    where id = p_blocker_id;
    insert into public.work_blocker_events (
      organization_id, blocker_id, event_type, before_state, after_state, created_by
    ) select p_organization_id, p_blocker_id, 'reopened', v_before,
      to_jsonb(b) || jsonb_build_object('reopenNote', v_note), p_actor_id
    from public.work_blockers b where b.id = p_blocker_id;
  end if;
  return v_next_version;
end;
$$;
