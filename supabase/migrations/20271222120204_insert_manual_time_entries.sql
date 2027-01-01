-- The action checks the effective day, including live time and approved corrections.
-- Every entry and segment write and every applied correction advances this revision
-- (20260928124247). As in save_time_entry_block, only that checked day may be saved.
create function public.insert_manual_time_entries(
  p_actor_id uuid,
  p_actor_role public.org_role,
  p_organization_id uuid,
  p_user_id uuid,
  p_timeline_revision bigint,
  p_entries jsonb,
  p_status public.time_entry_status
)
returns setof public.time_entries
language plpgsql security definer set search_path = '' as $$
declare
  v_role public.org_role;
  v_target_role public.org_role;
  v_day date;
  v_revision bigint;
begin
  -- Same order as the calendar save. Hold both memberships in user order,
  -- then the employee record used by the clock, the months and the revision.
  perform app_private.effective_member_role(p_organization_id, member.id)
  from (select unnest(array[p_actor_id, p_user_id]) as id order by 1) member;
  v_role := app_private.effective_member_role(p_organization_id, p_actor_id);
  if v_role is null or v_role is distinct from p_actor_role then raise exception 'not_authorized'; end if;

  -- member-read: refuses-only — the office may enter time for a suspended person, whose role still limits who may do so.
  select member.role into v_target_role from public.organization_members member
  where member.organization_id = p_organization_id and member.user_id = p_user_id
  for share;
  if not found then raise exception 'target_not_a_member'; end if;
  if p_actor_id <> p_user_id and v_role <> 'admin'
    and not (v_role = 'buero' and v_target_role = 'employee')
  then raise exception 'not_authorized'; end if;

  if p_status is distinct from (case when v_role = 'admin' or p_actor_id <> p_user_id
      then 'approved'::public.time_entry_status else 'pending'::public.time_entry_status end)
    or coalesce(jsonb_array_length(p_entries), 0) not in (1, 2)
    or coalesce(p_entries->0->>'entry_type', '') not in ('clock_in', 'clock_out')
    or (jsonb_array_length(p_entries) = 2 and
      (p_entries->0->>'entry_type' <> 'clock_in' or p_entries->1->>'entry_type' is distinct from 'clock_out'))
  then raise exception 'invalid_input'; end if;

  perform 1 from public.employee_records employee
  where employee.organization_id = p_organization_id and employee.user_id = p_user_id
  for no key update;
  for v_day in
    select distinct days.first_date from jsonb_array_elements(p_entries) entry
    cross join lateral app_private.time_fact_days('time_entries', entry) days
    order by days.first_date
  loop
    perform app_private.assert_time_facts_period_open(p_organization_id, v_day, v_day);
  end loop;

  insert into public.time_timeline_revisions (organization_id) values (p_organization_id)
  on conflict (organization_id) do nothing;
  select revision into v_revision from public.time_timeline_revisions
  where organization_id = p_organization_id for update;
  if v_revision is distinct from p_timeline_revision then raise exception 'timeline_changed'; end if;

  return query
    insert into public.time_entries (
      organization_id, user_id, entry_type, timestamp, job_id, is_manual, status, reviewed_by, reviewed_at
    )
    select p_organization_id, p_user_id, entry.entry_type, entry.timestamp, entry.job_id, true, p_status,
      case when p_status = 'approved' then p_actor_id end,
      case when p_status = 'approved' then statement_timestamp() end
    from jsonb_to_recordset(p_entries) entry(entry_type text, "timestamp" timestamptz, job_id uuid)
    returning *;
end;
$$;

revoke all on function public.insert_manual_time_entries(uuid, public.org_role, uuid, uuid, bigint, jsonb, public.time_entry_status)
  from public, anon, authenticated;
grant execute on function public.insert_manual_time_entries(uuid, public.org_role, uuid, uuid, bigint, jsonb, public.time_entry_status)
  to service_role;
