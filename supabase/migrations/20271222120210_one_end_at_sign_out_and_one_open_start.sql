-- One end for a shift at sign-out, and one open start per person over all organizations
-- (werk-flow/werkflow-planning#1583 and werk-flow/werkflow-planning#1585).
--
-- Lock order of both functions: the memberships, the person's employee records, the months,
-- the timeline revisions. A record and a revision of several organizations come in organization
-- order, as the clock takes the revisions for a tap sent late (app_private.transition_time_activity).

-- As in 20271222120204, and now no open start beside a running clock in another organization.
-- The clock locks the person's employee record of its own organization before it looks for work
-- elsewhere, and it takes the revision only when it writes. So this save holds the person's
-- record in every organization: a clock start there is either over, and seen below, or waits and
-- then sees this entry. The revisions make every other time write there finish first.
create or replace function public.insert_manual_time_entries(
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
  v_organization_ids uuid[];
  v_day date;
  v_revision bigint;
  v_start timestamptz;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_now timestamptz;
begin
  -- Same order as the calendar save. Hold both memberships in user order,
  -- then the employee records used by the clock, the months and the revisions.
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
  where employee.user_id = p_user_id
  order by employee.organization_id
  for no key update;
  select array_agg(organization.id order by organization.id) into v_organization_ids
  from (
    select p_organization_id as id
    union
    select employee.organization_id from public.employee_records employee where employee.user_id = p_user_id
  ) organization;
  for v_day in
    select distinct days.first_date from jsonb_array_elements(p_entries) entry
    cross join lateral app_private.time_fact_days('time_entries', entry) days
    order by days.first_date
  loop
    perform app_private.assert_time_facts_period_open(p_organization_id, v_day, v_day);
  end loop;

  insert into public.time_timeline_revisions (organization_id)
  select organization_id from unnest(v_organization_ids) organization_id order by organization_id
  on conflict (organization_id) do nothing;
  perform 1 from public.time_timeline_revisions revision
  where revision.organization_id = any(v_organization_ids)
  order by revision.organization_id
  for update;
  select revision into v_revision from public.time_timeline_revisions
  where organization_id = p_organization_id for update;
  if v_revision is distinct from p_timeline_revision then raise exception 'timeline_changed'; end if;

  -- The rule of refuseOpenSessionElsewhere (lib/time-tracking/manual-entry-staging.ts), for the start
  -- this save adds: it runs unless an end up to now closes it on its Berlin day. The refusal names no
  -- organization.
  if p_entries->0->>'entry_type' = 'clock_in' then
    v_now := clock_timestamp();
    v_start := (p_entries->0->>'timestamp')::timestamptz;
    v_day := (v_start at time zone 'Europe/Berlin')::date;
    v_day_start := v_day::timestamp at time zone 'Europe/Berlin';
    v_day_end := (v_day + 1)::timestamp at time zone 'Europe/Berlin';
    if v_start <= v_now
      and ((p_entries->1->>'timestamp')::timestamptz <= v_now) is not true
      and not exists (
        select 1 from public.time_entries entry
        where entry.organization_id = p_organization_id and entry.user_id = p_user_id
          and entry.status not in ('rejected', 'pending_delete')
          and entry.entry_type = 'clock_out'
          and entry.timestamp > v_start and entry.timestamp <= least(v_day_end, v_now)
      )
      and (
        exists (
          select 1 from public.time_sessions session
          where session.user_id = p_user_id and session.ended_at is null
            and session.organization_id <> p_organization_id
        )
        or exists (
          select 1 from (
            select distinct on (entry.organization_id) entry.entry_type
            from public.time_entries entry
            where entry.user_id = p_user_id and entry.organization_id <> p_organization_id
              and entry.status not in ('rejected', 'pending_delete')
              and entry.timestamp >= v_day_start and entry.timestamp <= v_day_end
              and entry.timestamp <= v_now
              -- An end at midnight closes the day before, and only an end at the next midnight belongs to this day.
              and case when entry.entry_type in ('clock_out', 'break_end')
                then entry.timestamp > v_day_start else entry.timestamp < v_day_end end
            -- The day's order (compareTimeEntries, packages/domain/src/time-entries.ts): a break and the
            -- day can end in the same minute.
            order by entry.organization_id, entry.timestamp desc,
              array_position(array['break_end', 'clock_out', 'clock_in', 'break_start'], entry.entry_type) desc,
              entry.created_at desc, entry.id desc
          ) latest
          where latest.entry_type <> 'clock_out'
        )
      )
    then raise exception 'working_in_other_org'; end if;
  end if;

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

-- The end that sign-out writes for a start that only an entry records. The action read the day as
-- open at this revision, and every entry write advances it: an end saved since then is refused here,
-- and the action reads the day again. The clock's own end (end_legacy) locks the same employee record.
-- It answers with the id of the new entry, so an empty answer is never taken for an end.
create function public.insert_sign_out_clock_out(
  p_actor_id uuid,
  p_organization_id uuid,
  p_timeline_revision bigint,
  p_timestamp timestamptz
)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_day date;
  v_revision bigint;
  v_entry_id uuid;
begin
  -- member-read: refuses-only — the person ends only their own clock, as the clock itself lets a suspended member do; no row refuses them.
  perform 1 from public.organization_members member
  where member.organization_id = p_organization_id and member.user_id = p_actor_id
  for share;
  if not found then raise exception 'not_authorized'; end if;

  perform 1 from public.employee_records employee
  where employee.organization_id = p_organization_id and employee.user_id = p_actor_id
  for no key update;
  select days.first_date into v_day from app_private.time_fact_days(
    'time_entries', jsonb_build_object('entry_type', 'clock_out', 'timestamp', p_timestamp)
  ) days;
  perform app_private.assert_time_facts_period_open(p_organization_id, v_day, v_day);

  insert into public.time_timeline_revisions (organization_id) values (p_organization_id)
  on conflict (organization_id) do nothing;
  select revision into v_revision from public.time_timeline_revisions
  where organization_id = p_organization_id for update;
  if v_revision is distinct from p_timeline_revision then raise exception 'timeline_changed'; end if;

  insert into public.time_entries (organization_id, user_id, entry_type, timestamp, is_manual, status)
  values (p_organization_id, p_actor_id, 'clock_out', p_timestamp, false, 'approved')
  returning id into v_entry_id;
  return v_entry_id;
end;
$$;

revoke all on function public.insert_sign_out_clock_out(uuid, uuid, bigint, timestamptz)
  from public, anon, authenticated;
grant execute on function public.insert_sign_out_clock_out(uuid, uuid, bigint, timestamptz) to service_role;
