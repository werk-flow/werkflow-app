-- Every direct change of recorded time leaves an audit event: who changed whose
-- entry, when, and the entry before and after (werk-flow/werkflow-planning#1154).
-- Until now only an Admin's change of an own entry did. In the same functions, a
-- break added to a recorded block no longer takes the job away from the work
-- after it (werk-flow/werkflow-planning#1181).
--
-- Events stay append-only, so the events written before this migration keep the
-- new columns empty. Each of those is an Admin's change of an own entry.
alter table public.time_entry_audit_events
  -- The person whose time changed. No foreign key, like actor_id: the event
  -- outlives the account.
  add column user_id uuid,
  -- Both people's personnel records, which outlive their accounts. The event
  -- stores no name.
  add column employee_record_id uuid,
  add column actor_employee_record_id uuid,
  -- Whether the actor changed their own time, which the Verlauf list filters by.
  add column is_own_change boolean not null generated always as (user_id is null or user_id = actor_id) stored;

-- Both records always exist, so this never refuses a change of time: every
-- membership creates one (organization_members_ensure_employee_record), nothing in
-- the product deletes a record or moves it to another login, and a person with
-- recorded time stays a member (remove_member_with_time_capture).
-- Not valid: the events from before this migration name no person.
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that release writes no event itself, only through database functions, and this migration replaces each of them
alter table public.time_entry_audit_events
  add constraint time_entry_audit_events_people_named check (
    user_id is not null and employee_record_id is not null and actor_employee_record_id is not null
  ) not valid;
-- No action: a personnel record an event names cannot be deleted on its own. An
-- organization's teardown deletes both sides in one statement. Every existing row
-- is null in both columns, so nothing needs validating.
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that release writes no event itself, only through database functions, and this migration replaces each of them
alter table public.time_entry_audit_events
  add constraint time_entry_audit_events_employee_record_fkey
  foreign key (employee_record_id, organization_id)
  references public.employee_records (id, organization_id) not valid;
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that release writes no event itself, only through database functions, and this migration replaces each of them
alter table public.time_entry_audit_events
  add constraint time_entry_audit_events_actor_employee_record_fkey
  foreign key (actor_employee_record_id, organization_id)
  references public.employee_records (id, organization_id) not valid;

create index time_entry_audit_events_employee_record_idx
  on public.time_entry_audit_events (employee_record_id, organization_id);
create index time_entry_audit_events_actor_employee_record_idx
  on public.time_entry_audit_events (actor_employee_record_id, organization_id);

-- Records what became of entries the caller has just changed or deleted.
-- p_before holds them as they were: an entry that is gone was deleted, and one
-- whose state did not change leaves no event. Call it last, so that the event
-- shows the state the transaction leaves. lib/conventions/time-entry-audit.test.ts
-- holds every function that changes time_entries to it.
create function app_private.record_time_entry_changes(
  p_actor_id uuid,
  p_organization_id uuid,
  p_before public.time_entries[]
)
returns void
language sql
security invoker
set search_path to ''
as $$
  insert into public.time_entry_audit_events (
    organization_id, entry_id, user_id, employee_record_id, actor_id, actor_employee_record_id,
    action, entry_timestamp, before_entry, after_entry
  )
  select p_organization_id, before.id, before.user_id, person.id, p_actor_id, actor.id,
    case when entry.id is null then 'delete' else 'edit' end, before.timestamp, states.before_entry,
    case when entry.id is not null then states.after_entry end
  from unnest(p_before) before
  left join public.time_entries entry
    on entry.organization_id = p_organization_id and entry.id = before.id
  left join public.employee_records person
    on person.organization_id = p_organization_id and person.user_id = before.user_id
  left join public.employee_records actor
    on actor.organization_id = p_organization_id and actor.user_id = p_actor_id
  cross join lateral (
    select
      jsonb_build_object('entry_type', before.entry_type, 'timestamp', before.timestamp,
        'job_id', before.job_id, 'status', before.status) as before_entry,
      jsonb_build_object('entry_type', entry.entry_type, 'timestamp', entry.timestamp,
        'job_id', entry.job_id, 'status', entry.status) as after_entry
  ) states
  where entry.id is null or states.before_entry is distinct from states.after_entry;
$$;

revoke all on function app_private.record_time_entry_changes(uuid, uuid, public.time_entries[])
  from public, anon, authenticated, service_role;

-- As in 20261028140000, and every change is recorded, not only an own one. The
-- function runs as its owner, because no role may call the helper above, so it
-- checks the actor itself: an Admin changes any entry, Büro an employee's.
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

-- As in 20261028140000, and every deletion is recorded, not only an own one.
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

-- As in 20261004180400, and the entries a decision changes or deletes are
-- recorded, with the person who decided as the actor.
create or replace function public.decide_entry_change_request(
  p_actor_id uuid,
  p_organization_id uuid,
  p_request_id uuid,
  p_decision text
)
returns public.entry_change_requests
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_request public.entry_change_requests;
  v_role public.org_role;
  v_entry_ids uuid[];
  v_before public.time_entries[];
begin
  if p_actor_id is null or p_organization_id is null or p_request_id is null
    or p_decision is null or p_decision not in ('approve', 'reject')
  then
    raise exception 'invalid_input';
  end if;

  select * into v_request from public.entry_change_requests request
  where request.organization_id = p_organization_id and request.id = p_request_id
  for update;
  if not found then raise exception 'request_not_found'; end if;

  -- The actor stays an admin until commit: a removal or a role change waits
  -- for this call or makes it refuse.
  select member.role into v_role from public.organization_members member
  where member.organization_id = p_organization_id and member.user_id = p_actor_id
  for share;
  if not found then raise exception 'not_a_member'; end if;
  if v_role <> 'admin' then raise exception 'not_authorized'; end if;

  if v_request.status <> 'pending' then raise exception 'request_already_reviewed'; end if;

  update public.entry_change_requests request
  set status = case p_decision when 'approve' then 'approved' else 'rejected' end::public.change_request_status,
      reviewed_by = p_actor_id,
      reviewed_at = now()
  where request.organization_id = p_organization_id and request.id = p_request_id
  returning * into v_request;

  -- An approved edit is already in the entry, so it holds and changes none.
  v_entry_ids := case when p_decision = 'approve' and v_request.change_type = 'edit' then '{}'
    else array[v_request.entry_id, coalesce(v_request.paired_entry_id, v_request.entry_id)] end;
  perform 1 from public.time_entries entry
  where entry.organization_id = p_organization_id and entry.id = any(v_entry_ids)
  order by entry.id
  for update;
  v_before := array(
    select entry from public.time_entries entry
    where entry.organization_id = p_organization_id and entry.id = any(v_entry_ids)
  );

  if p_decision = 'approve' then
    if v_request.change_type = 'delete' then
      -- One statement deletes the pair, so a refused delete (an entry a work
      -- artifact or correction still references) never leaves half of it.
      delete from public.time_entries entry
      where entry.organization_id = p_organization_id and entry.id = any(v_entry_ids);
    end if;
  elsif v_request.change_type = 'edit' then
    if v_request.original_timestamp is not null then
      update public.time_entries entry
      set timestamp = v_request.original_timestamp
      where entry.organization_id = p_organization_id and entry.id = v_request.entry_id;
    end if;
  elsif v_request.change_type = 'delete' then
    update public.time_entries entry
    set status = 'approved'
    where entry.organization_id = p_organization_id and entry.id = any(v_entry_ids);
  end if;

  perform app_private.record_time_entry_changes(p_actor_id, p_organization_id, v_before);
  return v_request;
end;
$$;

-- As in 20271222120009, whose header holds the locks and refusals. Every change is
-- recorded, and a new break keeps the job of the work it interrupts.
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
