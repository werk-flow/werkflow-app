-- Parking and unparking change no project key. A job writer can take
-- key share on the project while we wait for its job, as in update_project_with_jobs.
-- Both private functions keep their existing owner-only grants.
create or replace function app_private.park_work_target_base(
  p_organization_id uuid,
  p_actor_id uuid,
  p_target_type text,
  p_target_id uuid,
  p_expected_execution_version bigint,
  p_reason public.work_blocker_reason,
  p_details text,
  p_responsible_employee_record_id uuid,
  p_next_review_date date
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_job public.jobs%rowtype;
  v_project public.projects%rowtype;
  v_child public.jobs%rowtype;
  v_occurrence public.planning_occurrences%rowtype;
  v_blocker_id uuid;
  v_target_blocker_id uuid;
  v_details text := nullif(btrim(coalesce(p_details, '')), '');
begin
  if p_target_type not in ('job', 'project')
    or p_reason is null
    or p_responsible_employee_record_id is null
    or p_next_review_date is null
    or (p_reason = 'other' and v_details is null)
  then raise exception 'work_parking_invalid_input'; end if;
  if not exists (
    select 1 from public.organization_members m
    where m.organization_id = p_organization_id and m.user_id = p_actor_id
      and m.role in ('admin', 'buero')
  ) then raise exception 'work_parking_not_authorized'; end if;
  -- Held before the project and its jobs, because the blockers below refer to this
  -- person: the clock locks the person first and then the job.
  perform 1 from public.employee_records e
  where e.id = p_responsible_employee_record_id
    and e.organization_id = p_organization_id and e.user_id is not null
  for key share;
  if not found then raise exception 'work_blocker_owner_invalid'; end if;

  if p_target_type = 'job' then
    select * into v_job from public.jobs j
    where j.id = p_target_id and j.organization_id = p_organization_id
    for update;
    if not found then raise exception 'work_parking_target_not_found'; end if;
    if v_job.execution_version <> p_expected_execution_version then
      raise exception 'work_transition_stale_version';
    end if;
    if coalesce(
      v_job.execution_state,
      app_private.resolve_legacy_job_execution_state(v_job.status)
    ) in ('execution_complete', 'handed_over', 'cancelled') then
      raise exception 'work_parking_terminal_work';
    end if;
    -- state-read: constraint-decides — one open parking per job: the unique index refuses a parking that was just reopened
    if exists (
      select 1 from public.work_blockers b
      where b.job_id = v_job.id and b.kind = 'parking' and b.state = 'open'
    ) then raise exception 'work_already_parked'; end if;

    for v_occurrence in
      select * from public.planning_occurrences o
      where o.organization_id = p_organization_id and o.job_id = v_job.id
        and o.status = 'scheduled'
      for update
    loop
      insert into public.planning_events (
        organization_id, series_id, occurrence_id, event_type, mutation_scope,
        before_state, after_state, reason, created_by
      ) values (
        p_organization_id, v_occurrence.series_id, v_occurrence.id,
        'status_changed', 'occurrence', to_jsonb(v_occurrence),
        to_jsonb(v_occurrence) || jsonb_build_object(
          'status', 'cancelled', 'version', v_occurrence.version + 1
        ), 'work_parked', p_actor_id
      );
      update public.planning_occurrences set
        status = 'cancelled', version = version + 1, updated_at = now()
      where id = v_occurrence.id;
    end loop;

    insert into public.work_blockers (
      organization_id, job_id, kind, reason, details,
      responsible_employee_record_id, next_review_date, created_by, updated_by
    ) values (
      p_organization_id, v_job.id, 'parking', p_reason, v_details,
      p_responsible_employee_record_id, p_next_review_date, p_actor_id, p_actor_id
    ) returning id into v_target_blocker_id;
    insert into public.work_blocker_events (
      organization_id, blocker_id, event_type, after_state, created_by
    ) select p_organization_id, b.id, 'parked', to_jsonb(b), p_actor_id
      from public.work_blockers b where b.id = v_target_blocker_id;
    update public.jobs set
      status = 'geparkt', planned_date = null, planned_time = null, updated_at = now()
    where id = v_job.id;
  else
    select * into v_project from public.projects p
    where p.id = p_target_id and p.organization_id = p_organization_id
    for no key update;
    if not found then raise exception 'work_parking_target_not_found'; end if;
    if v_project.execution_version <> p_expected_execution_version then
      raise exception 'work_transition_stale_version';
    end if;
    -- Without its own state the project follows its jobs, so they are held as well,
    -- with the lock the loop below takes to park them.
    if not app_private.try_hold_project_jobs(p_organization_id, v_project.id, p_for_update => true)
    then raise exception 'work_transition_stale_version'; end if;
    -- With an override, try_hold_project_jobs skips the jobs. Hold them all before
    -- the first job update touches the project lead that a checklist tick also updates.
    perform 1 from public.jobs j
    where j.organization_id = p_organization_id and j.project_id = v_project.id
    order by j.id
    for update;
    if app_private.resolve_project_execution_state(v_project.id)
      in ('execution_complete', 'handed_over', 'cancelled') then
      raise exception 'work_parking_terminal_work';
    end if;
    -- state-read: constraint-decides — one open parking per project: the unique index refuses a parking that was just reopened
    if exists (
      select 1 from public.work_blockers b
      where b.project_id = v_project.id and b.kind = 'parking' and b.state = 'open'
    ) then raise exception 'work_already_parked'; end if;

    insert into public.work_blockers (
      organization_id, project_id, kind, reason, details,
      responsible_employee_record_id, next_review_date, created_by, updated_by
    ) values (
      p_organization_id, v_project.id, 'parking', p_reason, v_details,
      p_responsible_employee_record_id, p_next_review_date, p_actor_id, p_actor_id
    ) returning id into v_target_blocker_id;
    insert into public.work_blocker_events (
      organization_id, blocker_id, event_type, after_state, created_by
    ) select p_organization_id, b.id, 'parked', to_jsonb(b), p_actor_id
      from public.work_blockers b where b.id = v_target_blocker_id;

    update public.projects set status_override = 'geparkt', updated_at = now()
    where id = v_project.id;

    for v_child in
      select * from public.jobs j
      where j.organization_id = p_organization_id and j.project_id = v_project.id
        and coalesce(
          j.execution_state,
          app_private.resolve_legacy_job_execution_state(j.status)
        ) not in ('execution_complete', 'handed_over', 'cancelled')
      for update
    loop
      -- state-read: constraint-decides — one open parking per job: the unique index refuses a parking that was just reopened
      if not exists (
        select 1 from public.work_blockers b
        where b.job_id = v_child.id and b.kind = 'parking' and b.state = 'open'
      ) then
        insert into public.work_blockers (
          organization_id, job_id, kind, reason, details,
          responsible_employee_record_id, next_review_date, created_by, updated_by
        ) values (
          p_organization_id, v_child.id, 'parking', p_reason, v_details,
          p_responsible_employee_record_id, p_next_review_date, p_actor_id, p_actor_id
        ) returning id into v_blocker_id;
        insert into public.work_blocker_events (
          organization_id, blocker_id, event_type, after_state, created_by
        ) select p_organization_id, b.id, 'parked', to_jsonb(b), p_actor_id
          from public.work_blockers b where b.id = v_blocker_id;
      end if;
      for v_occurrence in
        select * from public.planning_occurrences o
        where o.organization_id = p_organization_id and o.job_id = v_child.id
          and o.status = 'scheduled'
        for update
      loop
        insert into public.planning_events (
          organization_id, series_id, occurrence_id, event_type, mutation_scope,
          before_state, after_state, reason, created_by
        ) values (
          p_organization_id, v_occurrence.series_id, v_occurrence.id,
          'status_changed', 'occurrence', to_jsonb(v_occurrence),
          to_jsonb(v_occurrence) || jsonb_build_object(
            'status', 'cancelled', 'version', v_occurrence.version + 1
          ), 'project_parked', p_actor_id
        );
        update public.planning_occurrences set
          status = 'cancelled', version = version + 1, updated_at = now()
        where id = v_occurrence.id;
      end loop;
      update public.jobs set
        status = 'geparkt', planned_date = null, planned_time = null, updated_at = now()
      where id = v_child.id;
    end loop;
  end if;
  return v_target_blocker_id;
end;
$$;

create or replace function app_private.unpark_work_target_base(
  p_organization_id uuid,
  p_actor_id uuid,
  p_target_type text,
  p_target_id uuid,
  p_expected_blocker_version bigint,
  p_reason text
)
returns bigint
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_blocker public.work_blockers%rowtype;
  v_child_blocker public.work_blockers%rowtype;
  v_job public.jobs%rowtype;
  v_project public.projects%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_next_version bigint;
begin
  if p_target_type not in ('job', 'project')
    or v_reason is null or length(v_reason) not between 3 and 1000
  then raise exception 'work_parking_invalid_input'; end if;
  if not exists (
    select 1 from public.organization_members m
    where m.organization_id = p_organization_id and m.user_id = p_actor_id
      and m.role in ('admin', 'buero')
  ) then raise exception 'work_parking_not_authorized'; end if;
  -- A job before its blocker, as when the calendar returns it to work.
  if p_target_type = 'job' then
    perform 1 from public.jobs j
    where j.id = p_target_id and j.organization_id = p_organization_id
    for update;
  end if;
  select * into v_blocker from public.work_blockers b
  where b.organization_id = p_organization_id and b.kind = 'parking'
    and b.state = 'open'
    and (
      (p_target_type = 'job' and b.job_id = p_target_id)
      or (p_target_type = 'project' and b.project_id = p_target_id)
    )
  for update;
  if not found then raise exception 'work_parking_context_not_found'; end if;
  if v_blocker.version <> p_expected_blocker_version then
    raise exception 'work_blocker_stale_version';
  end if;
  v_next_version := v_blocker.version + 1;
  update public.work_blockers set
    state = 'resolved', version = v_next_version, updated_by = p_actor_id,
    updated_at = now(), resolved_by = p_actor_id, resolved_at = now(),
    resolution_note = v_reason
  where id = v_blocker.id;
  insert into public.work_blocker_events (
    organization_id, blocker_id, event_type, before_state, after_state, created_by
  ) select p_organization_id, v_blocker.id, 'unparked', to_jsonb(v_blocker),
    to_jsonb(b), p_actor_id from public.work_blockers b where b.id = v_blocker.id;

  if p_target_type = 'job' then
    select * into v_job from public.jobs j
    where j.id = p_target_id and j.organization_id = p_organization_id
    for update;
    if not found then raise exception 'work_target_not_found'; end if;
    update public.jobs set
      status = case coalesce(
        v_job.execution_state,
        app_private.resolve_legacy_job_execution_state(v_job.status)
      )
        when 'not_started' then 'nicht_bearbeitet'::public.job_status
        when 'in_progress' then 'in_bearbeitung'::public.job_status
        when 'interrupted' then 'in_bearbeitung'::public.job_status
        else 'fertig'::public.job_status
      end,
      updated_at = now()
    where id = p_target_id;
  else
    select * into v_project from public.projects p
    where p.id = p_target_id and p.organization_id = p_organization_id
    for no key update;
    if not found then raise exception 'work_target_not_found'; end if;

    -- Every job before the first blocker, as for a single job. A tick on any
    -- of these jobs must be able to finish before we touch the project lead.
    -- The loop below skips a blocker that was resolved while we waited.
    perform 1 from public.jobs j
    join public.work_blockers b on b.job_id = j.id
    where b.parent_project_parking_blocker_id = v_blocker.id and b.state = 'open'
      and j.organization_id = p_organization_id
    order by j.id
    for update of j;

    for v_child_blocker in
      select * from public.work_blockers b
      where b.parent_project_parking_blocker_id = v_blocker.id
        and b.state = 'open'
      order by b.job_id
      for update
    loop
      update public.work_blockers set
        state = 'resolved', version = v_child_blocker.version + 1,
        updated_by = p_actor_id, updated_at = now(), resolved_by = p_actor_id,
        resolved_at = now(), resolution_note = v_reason
      where id = v_child_blocker.id;
      insert into public.work_blocker_events (
        organization_id, blocker_id, event_type, before_state, after_state,
        created_by
      ) select p_organization_id, v_child_blocker.id, 'unparked',
        to_jsonb(v_child_blocker), to_jsonb(b), p_actor_id
      from public.work_blockers b where b.id = v_child_blocker.id;
      select * into v_job from public.jobs j
      where j.id = v_child_blocker.job_id
        and j.organization_id = p_organization_id
      for update;
      update public.jobs set
        status = case coalesce(
          v_job.execution_state,
          app_private.resolve_legacy_job_execution_state(v_job.status)
        )
          when 'not_started' then 'nicht_bearbeitet'::public.job_status
          when 'in_progress' then 'in_bearbeitung'::public.job_status
          when 'interrupted' then 'in_bearbeitung'::public.job_status
          else 'fertig'::public.job_status
        end,
        updated_at = now()
      where id = v_child_blocker.job_id;
    end loop;

    update public.projects set
      status_override = case v_project.execution_state_override
        when 'not_started' then 'nicht_begonnen'::public.project_status
        when 'in_progress' then 'in_bearbeitung'::public.project_status
        when 'interrupted' then 'in_bearbeitung'::public.project_status
        when 'execution_complete' then 'abgeschlossen'::public.project_status
        when 'handed_over' then 'abgeschlossen'::public.project_status
        when 'cancelled' then v_project.status_override
        else null
      end,
      updated_at = now()
    where id = p_target_id;
  end if;
  return v_next_version;
end;
$$;

create or replace function public.record_work_charging_basis(
  p_actor_id uuid,
  p_organization_id uuid,
  p_work_kind text,
  p_work_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_kind text,
  p_ordered_by_name text,
  p_ordered_on date,
  p_order_channel text,
  p_note text,
  p_fixed_price_cents bigint default null,
  p_fixed_price_text text default null,
  p_pricing jsonb default null,
  p_reason text default null,
  p_skonto_tiers jsonb default null
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_earlier public.work_charging_bases;
  v_current public.work_charging_bases;
  v_id uuid;
  v_updated_at timestamptz;
begin
  if p_actor_id is null or p_organization_id is null or p_work_id is null or p_attempt_key is null
    or p_expected_version is null or p_expected_version < 0 or p_work_kind is null
    or p_work_kind not in ('job', 'project') or p_ordered_on is null
    or p_ordered_on > (now() at time zone 'Europe/Berlin')::date
    or (p_kind = 'nach_aufwand' and (jsonb_typeof(p_pricing) is distinct from 'object'
      or jsonb_typeof(p_pricing -> 'materialDiscountTenths') is distinct from 'number'))
    or (p_expected_version > 0 and btrim(coalesce(p_reason, '')) = '')
    or (p_skonto_tiers is not null and not app_private.skonto_tiers_are_valid(p_skonto_tiers))
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if p_work_kind = 'job' then
    select job.updated_at into v_updated_at from public.jobs job
    where job.organization_id = p_organization_id and job.id = p_work_id
    for update;
  else
    select project.updated_at into v_updated_at from public.projects project
    where project.organization_id = p_organization_id and project.id = p_work_id
    for update;
  end if;
  if not found then raise exception 'work_not_found'; end if;

  -- Under the work's row lock an earlier record under this key has committed.
  select * into v_earlier from public.work_charging_bases basis
  where basis.organization_id = p_organization_id and basis.attempt_key = p_attempt_key;
  if found then
    if v_earlier.work_id <> p_work_id then raise exception 'invalid_input'; end if;
    return jsonb_build_object('basisId', v_earlier.id, 'version', v_earlier.version, 'workId', p_work_id,
      'updatedAt', v_earlier.created_at, 'replay', true);
  end if;

  -- Offer conversion takes the project for update, so key share waits for
  -- its order without blocking a project edit that also needs this job.
  if p_work_kind = 'job' then
    perform 1 from public.projects project
    where project.organization_id = p_organization_id
      and project.id = (select job.project_id from public.jobs job
        where job.organization_id = p_organization_id and job.id = p_work_id)
    for key share;
  end if;

  -- A job of a project with an order is covered by the project's Auftragsumfang.
  if exists (
    select 1 from public.orders work_order
    where work_order.organization_id = p_organization_id
      and ((p_work_kind = 'job' and work_order.job_id = p_work_id)
        or (p_work_kind = 'project' and work_order.project_id = p_work_id)
        or work_order.project_id = (select job.project_id from public.jobs job
          where p_work_kind = 'job' and job.organization_id = p_organization_id and job.id = p_work_id))
  ) then
    raise exception 'work_has_order';
  end if;
  select * into v_current from public.work_charging_bases basis
  where basis.organization_id = p_organization_id and basis.work_id = p_work_id
  order by basis.version desc
  limit 1;
  if coalesce(v_current.version, 0) <> p_expected_version then raise exception 'basis_changed'; end if;

  if p_kind = 'nach_aufwand' then
    perform app_private.check_charging_pricing(p_pricing, app_private.work_charging_inputs(p_organization_id,
      app_private.work_charging_client(p_organization_id, p_work_kind, p_work_id), p_ordered_on));
  end if;

  insert into public.work_charging_bases (
    organization_id, job_id, project_id, work_id, version, replaces_id, reason, kind,
    fixed_price_cents, fixed_price_text, pricing, ordered_by_name, ordered_on, order_channel, note,
    skonto_tiers, attempt_key, created_by, created_at
  ) values (
    p_organization_id,
    case when p_work_kind = 'job' then p_work_id end,
    case when p_work_kind = 'project' then p_work_id end,
    p_work_id, p_expected_version + 1, v_current.id,
    case when p_expected_version > 0 then btrim(p_reason) end,
    p_kind,
    case when p_kind = 'festpreis' then p_fixed_price_cents end,
    case when p_kind = 'festpreis' then btrim(p_fixed_price_text) end,
    case when p_kind = 'nach_aufwand' then p_pricing end,
    btrim(coalesce(p_ordered_by_name, '')), p_ordered_on, p_order_channel, btrim(coalesce(p_note, '')),
    -- The previous build sends no tiers and shows none: its change keeps the agreed ones.
    coalesce(p_skonto_tiers, v_current.skonto_tiers, '[]'::jsonb), p_attempt_key, p_actor_id, now()
  )
  returning id into v_id;

  -- The work's row is the published owning root of its office pages.
  if p_work_kind = 'job' then
    update public.jobs job set updated_at = now()
    where job.organization_id = p_organization_id and job.id = p_work_id
    returning job.updated_at into v_updated_at;
  else
    update public.projects project set updated_at = now()
    where project.organization_id = p_organization_id and project.id = p_work_id
    returning project.updated_at into v_updated_at;
  end if;
  return jsonb_build_object('basisId', v_id, 'version', p_expected_version + 1, 'workId', p_work_id,
    'updatedAt', v_updated_at, 'replay', false);
exception
  when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'invalid_input';
end;
$$;
