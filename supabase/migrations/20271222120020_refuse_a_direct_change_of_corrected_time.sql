-- A direct change of a time entry that an approved Zeitkorrektur replaced is
-- refused as stale. All time is read with the approved corrections applied, so
-- such a change would report success and change nothing the person sees. Applying
-- a correction leaves the entry's updated_at as it was, so the version the person
-- saw still matched.
--
-- app_private.time_correction_applied_sources holds one row for each source an
-- approved correction replaced (20260901103000_guard_p1_22_applied_sources.sql).
-- An approval locks its entries before it adds that row
-- (app_private.assert_time_correction_sources_current), and each function here
-- locks them before it reads it. So whichever comes second sees the first.
--
-- review_time_entries is left out: a refusal there could leave a pending entry
-- that nobody can decide.
--
-- Expand-only: the same signatures and grants, and the bodies otherwise as in
-- 20271222120019_record_who_changed_recorded_time.sql.

-- The caller has locked the entries and then calls this in a statement of its own, so the read sees a
-- correction that committed while the caller waited.
create function app_private.assert_time_entries_not_corrected(
  p_organization_id uuid,
  p_entry_ids uuid[]
)
returns void
language plpgsql
stable
security invoker
set search_path to ''
as $$
begin
  if exists (
    select 1 from app_private.time_correction_applied_sources applied
    where applied.organization_id = p_organization_id
      and applied.source_kind = 'legacy_entry'
      and applied.source_id = any(p_entry_ids)
  ) then
    raise exception 'stale_version';
  end if;
end;
$$;

revoke all on function app_private.assert_time_entries_not_corrected(uuid, uuid[])
  from public, anon, authenticated, service_role;

create or replace function public.update_time_entry(
  p_actor_id uuid,
  p_organization_id uuid,
  p_entry_id uuid,
  p_changes jsonb
)
returns public.time_entries
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_actor_role public.org_role;
  v_person_role public.org_role;
  v_before public.time_entries;
  v_after public.time_entries;
begin
  v_actor_role := app_private.effective_member_role(p_organization_id, p_actor_id);
  if v_actor_role is null then
    raise exception 'not_authorized';
  end if;
  perform app_private.lock_time_entry_batch(p_actor_id, p_organization_id, array[p_entry_id]);
  select * into v_before from public.time_entries entry
  where entry.organization_id = p_organization_id and entry.id = p_entry_id;
  -- The person may be suspended, and the office still corrects their time. The
  -- role they keep decides who may, so it comes from the membership row, locked above.
  select member.role into v_person_role from public.organization_members member
  where member.organization_id = p_organization_id and member.user_id = v_before.user_id;
  if (v_actor_role = 'admin'
    or (v_actor_role = 'buero' and p_actor_id <> v_before.user_id and v_person_role = 'employee')) is not true
  then
    raise exception 'not_authorized';
  end if;
  perform app_private.assert_time_entries_not_corrected(p_organization_id, array[p_entry_id]);

  update public.time_entries entry
  set
    timestamp = case when p_changes ? 'timestamp'
      then (p_changes ->> 'timestamp')::timestamptz else entry.timestamp end,
    entry_type = case when p_changes ? 'entry_type'
      then p_changes ->> 'entry_type' else entry.entry_type end,
    job_id = case when p_changes ? 'job_id'
      then (p_changes ->> 'job_id')::uuid else entry.job_id end
  where entry.id = p_entry_id
  returning * into v_after;

  perform app_private.record_time_entry_changes(p_actor_id, p_organization_id, array[v_before]);
  return v_after;
end;
$$;

create or replace function public.delete_time_entries(
  p_actor_id uuid,
  p_organization_id uuid,
  p_entry_ids uuid[],
  p_authorized_user_ids uuid[]
)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_before public.time_entries[];
  v_deleted integer;
begin
  perform app_private.lock_time_entry_batch(p_actor_id, p_organization_id, p_entry_ids);
  if exists (
    select 1 from public.time_entries entry
    where entry.organization_id = p_organization_id and entry.id = any(p_entry_ids)
      and entry.user_id <> all (coalesce(p_authorized_user_ids, '{}'))
  ) then
    raise exception 'not_authorized';
  end if;
  if exists (
    select 1 from public.time_entries entry
    where entry.organization_id = p_organization_id and entry.id = any(p_entry_ids)
      and entry.user_id = p_actor_id
  ) and not exists (
    select 1 from public.organization_members member
    where member.organization_id = p_organization_id and member.user_id = p_actor_id
      and member.role = 'admin'
  ) then
    raise exception 'not_authorized';
  end if;
  perform app_private.assert_time_entries_not_corrected(p_organization_id, p_entry_ids);

  v_before := array(
    select entry from public.time_entries entry
    where entry.organization_id = p_organization_id and entry.id = any(p_entry_ids)
  );
  delete from public.time_entries entry
  where entry.organization_id = p_organization_id and entry.id = any(p_entry_ids);
  get diagnostics v_deleted = row_count;
  perform app_private.record_time_entry_changes(p_actor_id, p_organization_id, v_before);
  return v_deleted;
end;
$$;

-- The whole block is checked, also an entry this save does not change, as for
-- an entry someone else changed.
create or replace function public.save_time_entry_block(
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
  v_before public.time_entries[];
  v_added_ids uuid[];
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
  perform app_private.assert_time_entries_not_corrected(p_organization_id, v_block_ids);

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

  v_before := array(
    select entry from public.time_entries entry
    where entry.organization_id = p_organization_id and entry.id = any(v_written_ids)
  );
  update public.time_entries entry
  set
    timestamp = case when change ? 'timestamp'
      then (change ->> 'timestamp')::timestamptz else entry.timestamp end,
    entry_type = case when change ? 'entry_type'
      then change ->> 'entry_type' else entry.entry_type end,
    job_id = case when change ? 'job_id'
      then (change ->> 'job_id')::uuid else entry.job_id end
  from jsonb_array_elements(p_changes) change
  where entry.organization_id = p_organization_id and entry.id = (change ->> 'id')::uuid;
  delete from public.time_entries entry
  where entry.organization_id = p_organization_id and entry.id = any(p_removed_ids);

  -- Whoever may change the block enters its breaks as approved.
  with added_entries as (
    insert into public.time_entries (
      organization_id, user_id, entry_type, timestamp, is_manual, status, reviewed_by, reviewed_at
    )
    select p_organization_id, p_user_id, added ->> 'entry_type', (added ->> 'timestamp')::timestamptz,
      true, 'approved', p_actor_id, now()
    from jsonb_array_elements(p_added) added
    returning id
  )
  select array_agg(added_entries.id) into v_added_ids from added_entries;

  -- The work after a new break keeps the job of the work the break interrupts,
  -- also of work recorded after the caller read the block.
  -- The job is set after the insert: transition_work_on_time_start runs on an
  -- insert, and would start the job again or refuse a finished one. The work
  -- itself is not new.
  update public.time_entries break_end
  set job_id = (
    select work.job_id from public.time_entries work
    where work.organization_id = p_organization_id and work.user_id = p_user_id
      and work.id <> all(v_added_ids)
      and work.entry_type in ('clock_in', 'break_end')
      and work.status not in ('rejected', 'pending_delete')
      and work.timestamp < break_end.timestamp
    -- At one instant a break ends before the next work starts.
    order by work.timestamp desc, (work.entry_type = 'clock_in') desc
    limit 1
  )
  where break_end.organization_id = p_organization_id and break_end.id = any(v_added_ids)
    and break_end.entry_type = 'break_end';

  perform app_private.record_time_entry_changes(p_actor_id, p_organization_id, v_before);
end;
$$;
