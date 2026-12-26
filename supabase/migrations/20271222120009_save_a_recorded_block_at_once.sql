-- The calendar's entry details save a recorded block in one call: its moved
-- times, its new breaks and its removed breaks apply together or not at all
-- (werk-flow/werkflow-planning#1147).
--
-- Division of work: the server action saveEntryBlock
-- (lib/time-tracking/entry-block-actions.ts) establishes identity, membership
-- and the caller's right, and checks the day rules on the block as it will be.
-- This function checks the right again and proves that nothing it was checked
-- against has changed since:
--   - p_versions names every entry of the block with the updated_at the person
--     saw. A different one refuses with stale_version.
--   - p_timeline_revision is the organization's timeline revision the action
--     read before the days. Every write of recorded time and every approved
--     correction advances it. A different one refuses with timeline_changed, and
--     the action reads and checks again.
--
-- Locks, in the order of every time write: both persons' access and
-- memberships, the person's employee record (as every clock event does), the
-- entries, the periods of each written day in date order, the revision row. The
-- periods come before the revision row, which every write of the organization
-- needs, so a save that waits for a close holds up no other write. The revision
-- row is locked for update at once: two saves that shared it first would
-- deadlock when they write. The employee record is locked for no key update:
-- close_time_period takes it for key share with its period in hand, and a save
-- may wait for that period.
--
-- Refusals: invalid_input, entry_not_found, not_a_member, target_not_found,
-- not_authorized, stale_version, timeline_changed, job_not_found; a closed
-- period raises WFP01 'period_closed'.
create function public.save_time_entry_block(
  p_actor_id uuid,
  p_organization_id uuid,
  p_user_id uuid,
  p_timeline_revision bigint,
  p_versions jsonb,
  p_changes jsonb,
  p_added jsonb,
  p_removed_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_block_ids uuid[];
  v_changed_ids uuid[];
  v_written_ids uuid[];
  v_actor_role public.org_role;
  v_person_role public.org_role;
  v_day date;
  v_revision bigint;
begin
  v_block_ids := array(
    select (version ->> 'id')::uuid from jsonb_array_elements(p_versions) version
  );
  v_changed_ids := array(
    select (change ->> 'id')::uuid from jsonb_array_elements(p_changes) change
  );
  v_written_ids := v_changed_ids || p_removed_ids;
  if p_timeline_revision is null or p_changes is null or p_added is null or p_removed_ids is null
    or cardinality(v_written_ids) + jsonb_array_length(p_added) = 0
    -- An id is written once, and only an entry of the block is written.
    or cardinality(v_written_ids) <> (select count(distinct entry_id) from unnest(v_written_ids) entry_id)
    or not v_written_ids <@ v_block_ids
    or exists (
      select 1 from jsonb_array_elements(p_changes) change
      where not change ?| array['timestamp', 'entry_type', 'job_id']
    )
    or exists (
      select 1 from jsonb_array_elements(p_added) added
      where added ->> 'timestamp' is null
        or coalesce(added ->> 'entry_type', '') not in ('break_start', 'break_end')
    )
  then
    raise exception 'invalid_input';
  end if;

  -- Both memberships before the employee record, as effective_member_role asks.
  -- The actor's access must be in effect until commit. The person of the block
  -- may be suspended, and the office still corrects their time; the role they
  -- keep decides who may, so it comes from the membership row, locked above.
  perform app_private.effective_member_role(p_organization_id, member.id)
  from (select unnest(array[p_actor_id, p_user_id]) as id order by 1) member;
  v_actor_role := app_private.effective_member_role(p_organization_id, p_actor_id);
  select member.role into v_person_role
  from public.organization_members member
  where member.organization_id = p_organization_id and member.user_id = p_user_id;
  perform 1 from public.employee_records employee
  where employee.organization_id = p_organization_id and employee.user_id = p_user_id
  for no key update;
  perform app_private.lock_time_entry_batch(p_actor_id, p_organization_id, v_block_ids);
  if exists (
    select 1 from public.time_entries entry
    where entry.organization_id = p_organization_id and entry.id = any(v_block_ids)
      and entry.user_id is distinct from p_user_id
  ) then
    raise exception 'entry_not_found';
  end if;

  -- An Admin changes any entry; Büro never an own one, nor one of an Admin or
  -- another Büro member. Only a person without a membership counts as an employee.
  if (v_actor_role = 'admin'
    or (v_actor_role = 'buero' and p_actor_id <> p_user_id
      and coalesce(v_person_role, 'employee') = 'employee')) is not true
  then
    raise exception 'not_authorized';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_versions) version
    join public.time_entries entry on entry.id = (version ->> 'id')::uuid
    where entry.organization_id = p_organization_id
      and entry.updated_at is distinct from (version ->> 'updated_at')::timestamptz
  ) then
    raise exception 'stale_version';
  end if;

  -- Each written day on its own: a block may move across a closed month.
  for v_day in
    select distinct days.first_date
    from (
      select to_jsonb(entry) as fact from public.time_entries entry
      where entry.organization_id = p_organization_id and entry.id = any(v_written_ids)
      union all
      select to_jsonb(entry) || change from public.time_entries entry
      join jsonb_array_elements(p_changes) change on (change ->> 'id')::uuid = entry.id
      where entry.organization_id = p_organization_id
      union all
      select added from jsonb_array_elements(p_added) added
    ) written
    cross join lateral app_private.time_fact_days('time_entries', written.fact) days
    order by days.first_date
  loop
    perform app_private.assert_time_facts_period_open(p_organization_id, v_day, v_day);
  end loop;

  insert into public.time_timeline_revisions (organization_id) values (p_organization_id)
  on conflict (organization_id) do nothing;
  select revision.revision into v_revision from public.time_timeline_revisions revision
  where revision.organization_id = p_organization_id
  for update;
  if v_revision <> p_timeline_revision then
    raise exception 'timeline_changed';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_changes) change
    where change ->> 'job_id' is not null
      and not exists (
        select 1 from public.jobs job
        where job.organization_id = p_organization_id and job.id = (change ->> 'job_id')::uuid
      )
  ) then
    raise exception 'job_not_found';
  end if;

  -- One statement writes and records: `written` still reads the entries as they
  -- were. An Admin's change of an own entry is recorded, as in update_time_entry
  -- and delete_time_entries.
  with written as (
    select entry.* from public.time_entries entry
    where entry.organization_id = p_organization_id and entry.id = any(v_written_ids)
  ), changed as (
    update public.time_entries entry
    set
      timestamp = case when change ? 'timestamp'
        then (change ->> 'timestamp')::timestamptz else entry.timestamp end,
      entry_type = case when change ? 'entry_type'
        then change ->> 'entry_type' else entry.entry_type end,
      job_id = case when change ? 'job_id'
        then (change ->> 'job_id')::uuid else entry.job_id end
    from jsonb_array_elements(p_changes) change
    where entry.organization_id = p_organization_id and entry.id = (change ->> 'id')::uuid
    returning entry.*
  ), removed as (
    delete from public.time_entries entry
    where entry.organization_id = p_organization_id and entry.id = any(p_removed_ids)
  ), states as (
    select written.id, written.user_id, written.timestamp, changed.id is not null as is_edit,
      jsonb_build_object('entry_type', written.entry_type, 'timestamp', written.timestamp,
        'job_id', written.job_id, 'status', written.status) as before_entry,
      jsonb_build_object('entry_type', changed.entry_type, 'timestamp', changed.timestamp,
        'job_id', changed.job_id, 'status', changed.status) as after_entry
    from written left join changed on changed.id = written.id
  )
  insert into public.time_entry_audit_events (
    organization_id, entry_id, actor_id, action, entry_timestamp, before_entry, after_entry
  )
  select p_organization_id, states.id, p_actor_id,
    case when states.is_edit then 'edit' else 'delete' end, states.timestamp, states.before_entry,
    case when states.is_edit then states.after_entry end
  from states
  where states.user_id = p_actor_id and states.before_entry is distinct from states.after_entry;

  -- Whoever may change the block enters its breaks as approved.
  insert into public.time_entries (
    organization_id, user_id, entry_type, timestamp, is_manual, status, reviewed_by, reviewed_at
  )
  select p_organization_id, p_user_id, added ->> 'entry_type', (added ->> 'timestamp')::timestamptz,
    true, 'approved', p_actor_id, now()
  from jsonb_array_elements(p_added) added;
end;
$$;

revoke all on function public.save_time_entry_block(uuid, uuid, uuid, bigint, jsonb, jsonb, jsonb, uuid[])
  from public, anon, authenticated;
grant execute on function public.save_time_entry_block(uuid, uuid, uuid, bigint, jsonb, jsonb, jsonb, uuid[])
  to service_role;
