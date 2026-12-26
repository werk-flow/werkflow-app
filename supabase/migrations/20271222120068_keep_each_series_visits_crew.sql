-- A series save checks each visit it assessed. An extension checks the regular visit
-- whose people it copied. See 20271222120032 for why both lock the assignment rows too.
-- Previous builds omit the extra expectations. Signatures and grants stay unchanged.
-- The bodies follow 20271222120032 (save) and 20261028170000 (extension).

create or replace function public.reschedule_planning_series(
  p_organization_id uuid,
  p_actor_id uuid,
  p_occurrence_id uuid,
  p_expected_version integer,
  p_scope text,
  p_series jsonb,
  p_occurrences jsonb,
  p_assignments jsonb,
  p_capacity_snapshot jsonb,
  p_capacity_fingerprint text,
  p_qualification_snapshot jsonb,
  p_qualification_fingerprint text,
  p_override_reason text default null::text
)
returns uuid[]
language plpgsql
set search_path to 'public', 'pg_temp'
as $$
declare
  v_operation_assessment_id uuid;
  v_selected public.planning_occurrences%rowtype;
  v_old_series public.planning_series%rowtype;
  v_target_series_id uuid;
  v_boundary timestamp without time zone;
  v_item jsonb;
  v_identity timestamp without time zone;
  v_occurrence_id uuid;
  v_before public.planning_occurrences%rowtype;
  v_after public.planning_occurrences%rowtype;
  v_assignment jsonb;
  v_ids uuid[] := '{}'::uuid[];
begin
  if p_scope not in ('future', 'series') then
    raise exception 'invalid_planning_scope';
  end if;
  if p_occurrences is null or jsonb_typeof(p_occurrences) <> 'array'
     or jsonb_array_length(p_occurrences) = 0 then
    raise exception 'planning_occurrences_required';
  end if;

  select * into v_selected
  from public.planning_occurrences
  where id = p_occurrence_id and organization_id = p_organization_id
  for update;
  if not found or v_selected.series_id is null or v_selected.series_lineage_id is null then
    raise exception 'planning_series_not_found';
  end if;
  if v_selected.version <> p_expected_version then
    raise exception 'stale_planning_occurrence';
  end if;
  perform app_private.assert_visit_crew_unchanged(p_organization_id, p_occurrence_id, p_series);
  if v_selected.start_at <= clock_timestamp()
     or v_selected.start_date <= (clock_timestamp() at time zone 'Europe/Berlin')::date then
    raise exception 'started_planning_occurrence_immutable';
  end if;

  select * into v_old_series
  from public.planning_series
  where id = v_selected.series_id and organization_id = p_organization_id
  for update;
  if not found then raise exception 'planning_series_not_found'; end if;

  if p_scope = 'future' then
    v_boundary := v_selected.original_start_local;
  else
    select min(occurrence.original_start_local)
    into v_boundary
    from public.planning_occurrences occurrence
    where occurrence.organization_id = p_organization_id
      and occurrence.series_lineage_id = v_selected.series_lineage_id
      and occurrence.original_start_local is not null
      and occurrence.status = 'scheduled'
      and not occurrence.is_exception
      and (
        (occurrence.start_at is not null and occurrence.start_at > clock_timestamp())
        or
        (occurrence.start_date is not null
         and occurrence.start_date > (clock_timestamp() at time zone 'Europe/Berlin')::date)
      );
    if v_boundary is null then raise exception 'no_mutable_series_occurrence'; end if;
  end if;

  if p_scope = 'future' and v_boundary > v_old_series.segment_start_local then
    update public.planning_series
    set segment_end_before_local = v_boundary,
        updated_by = p_actor_id,
        updated_at = now()
    where id = v_old_series.id;

    insert into public.planning_series (
      organization_id, lineage_id, previous_series_id, job_id, entry_kind,
      internal_type, title, description, location, time_kind, timezone,
      starts_at_local, duration_minutes, duration_days, recurrence_frequency,
      recurrence_interval, weekdays, month_day, occurrence_count,
      until_local_date, segment_start_local, generated_through_local,
      created_by, updated_by
    ) values (
      p_organization_id, v_selected.series_lineage_id, v_old_series.id,
      v_old_series.job_id, v_old_series.entry_kind, v_old_series.internal_type,
      v_old_series.title, v_old_series.description, v_old_series.location,
      (p_series->>'timeKind')::public.planning_time_kind, 'Europe/Berlin',
      (p_series->>'startsAtLocal')::timestamp,
      nullif(p_series->>'durationMinutes', '')::integer,
      nullif(p_series->>'durationDays', '')::integer,
      p_series->>'frequency', (p_series->>'interval')::integer,
      case when p_series->'weekdays' is null or p_series->'weekdays' = 'null'::jsonb
        then null
        else array(select jsonb_array_elements_text(p_series->'weekdays')::smallint)
      end,
      nullif(p_series->>'monthDay', '')::smallint,
      nullif(p_series->>'occurrenceCount', '')::integer,
      nullif(p_series->>'untilLocalDate', '')::date,
      v_boundary, nullif(p_series->>'generatedThroughLocal', '')::timestamp,
      p_actor_id, p_actor_id
    ) returning id into v_target_series_id;
  else
    select series.id into v_target_series_id
    from public.planning_series series
    where series.organization_id = p_organization_id
      and series.lineage_id = v_selected.series_lineage_id
      and series.segment_start_local <= v_boundary
      and (series.segment_end_before_local is null or v_boundary < series.segment_end_before_local)
    order by series.segment_start_local desc
    limit 1;
    v_target_series_id := coalesce(v_target_series_id, v_old_series.id);

    update public.planning_series
    set starts_at_local = (p_series->>'startsAtLocal')::timestamp,
        duration_minutes = nullif(p_series->>'durationMinutes', '')::integer,
        duration_days = nullif(p_series->>'durationDays', '')::integer,
        recurrence_frequency = p_series->>'frequency',
        recurrence_interval = (p_series->>'interval')::integer,
        weekdays = case when p_series->'weekdays' is null or p_series->'weekdays' = 'null'::jsonb
          then null
          else array(select jsonb_array_elements_text(p_series->'weekdays')::smallint)
        end,
        month_day = nullif(p_series->>'monthDay', '')::smallint,
        occurrence_count = nullif(p_series->>'occurrenceCount', '')::integer,
        until_local_date = nullif(p_series->>'untilLocalDate', '')::date,
        generated_through_local = nullif(p_series->>'generatedThroughLocal', '')::timestamp,
        segment_end_before_local = null,
        updated_by = p_actor_id,
        updated_at = now()
    where id = v_target_series_id;
  end if;

  update public.planning_occurrences occurrence
  set status = 'cancelled',
      version = occurrence.version + 1,
      updated_by = p_actor_id,
      updated_at = now()
  where occurrence.organization_id = p_organization_id
    and occurrence.series_lineage_id = v_selected.series_lineage_id
    and occurrence.original_start_local >= v_boundary
    and occurrence.status = 'scheduled'
    and not occurrence.is_exception
    and (
      (occurrence.start_at is not null and occurrence.start_at > clock_timestamp())
      or
      (occurrence.start_date is not null
       and occurrence.start_date > (clock_timestamp() at time zone 'Europe/Berlin')::date)
    )
    and not exists (
      select 1
      from jsonb_array_elements(p_occurrences) item
      where (item.value->>'identityOriginalStartLocal')::timestamp = occurrence.original_start_local
    );

  for v_item in select value from jsonb_array_elements(p_occurrences)
  loop
    v_identity := (v_item->>'identityOriginalStartLocal')::timestamp;
    select * into v_before
    from public.planning_occurrences
    where organization_id = p_organization_id
      and series_lineage_id = v_selected.series_lineage_id
      and original_start_local = v_identity
    for update;

    if found then
      -- The selected visit was checked above. A handover can change only a later visit.
      if v_item ? 'expectedVersion' then
        if v_before.version is distinct from (v_item->>'expectedVersion')::integer then
          raise exception 'stale_planning_occurrence';
        end if;
        perform app_private.assert_visit_crew_unchanged(p_organization_id, v_before.id, v_item);
      end if;
      if v_before.is_exception and v_before.id <> p_occurrence_id then
        v_ids := array_append(v_ids, v_before.id);
        continue;
      end if;
      if (v_before.start_at is not null and v_before.start_at <= clock_timestamp())
         or (v_before.start_date is not null
             and v_before.start_date <= (clock_timestamp() at time zone 'Europe/Berlin')::date) then
        -- A skipped visit's old people must not reach the projection below.
        if v_before.id = p_occurrence_id or v_item ? 'expectedVersion' then
          raise exception 'started_planning_occurrence_immutable';
        end if;
        v_ids := array_append(v_ids, v_before.id);
        continue;
      end if;

      update public.planning_occurrences
      set series_id = v_target_series_id,
          start_at = nullif(v_item->>'startAt', '')::timestamptz,
          end_at = nullif(v_item->>'endAt', '')::timestamptz,
          start_date = nullif(v_item->>'startDate', '')::date,
          end_date_exclusive = nullif(v_item->>'endDateExclusive', '')::date,
          status = 'scheduled',
          dst_resolution = coalesce(nullif(v_item->>'dstResolution', ''), 'exact'),
          is_exception = v_before.is_exception,
          version = version + 1,
          updated_by = p_actor_id,
          updated_at = now()
      where id = v_before.id
      returning * into v_after;
      v_occurrence_id := v_after.id;
    else
      if v_item ? 'expectedVersion' then raise exception 'stale_planning_occurrence'; end if;
      insert into public.planning_occurrences (
        organization_id, series_id, series_lineage_id, original_start_local,
        job_id, entry_kind, internal_type, title, description, location,
        time_kind, timezone, start_at, end_at, start_date, end_date_exclusive,
        status, is_exception, dst_resolution, created_by, updated_by
      ) values (
        p_organization_id, v_target_series_id, v_selected.series_lineage_id,
        v_identity, v_old_series.job_id, v_old_series.entry_kind,
        v_old_series.internal_type, v_old_series.title, v_old_series.description,
        v_old_series.location,
        (v_item->>'timeKind')::public.planning_time_kind, 'Europe/Berlin',
        nullif(v_item->>'startAt', '')::timestamptz,
        nullif(v_item->>'endAt', '')::timestamptz,
        nullif(v_item->>'startDate', '')::date,
        nullif(v_item->>'endDateExclusive', '')::date,
        'scheduled', false,
        coalesce(nullif(v_item->>'dstResolution', ''), 'exact'),
        p_actor_id, p_actor_id
      ) returning * into v_after;
      v_occurrence_id := v_after.id;
    end if;
    v_ids := array_append(v_ids, v_occurrence_id);

    delete from public.planning_occurrence_assignments
    where occurrence_id = v_occurrence_id;

    for v_assignment in
      select value
      from jsonb_array_elements(coalesce(p_assignments, '[]'::jsonb))
      where (value->>'occurrenceOriginalStartLocal')::timestamp = v_identity
         or nullif(value->>'occurrenceOriginalStartLocal', '') is null
    loop
      insert into public.planning_occurrence_assignments (
        organization_id, occurrence_id, employee_record_id, team_source_id, assigned_by
      ) values (
        p_organization_id, v_occurrence_id,
        (v_assignment->>'employeeRecordId')::uuid,
        nullif(v_assignment->>'teamSourceId', '')::uuid,
        p_actor_id
      ) on conflict (occurrence_id, employee_record_id) do nothing;
    end loop;

    if v_operation_assessment_id is null then
      v_operation_assessment_id := app_private.record_planning_operation_assessment(
        p_organization_id, p_actor_id, p_capacity_snapshot, p_qualification_snapshot
      );
    end if;
    insert into public.planning_occurrence_assessments (
      organization_id, occurrence_id, selected_employee_record_ids, team_source_ids,
      operation_assessment_id, capacity_fingerprint,
      qualification_fingerprint, override_reason, created_by
    ) values (
      p_organization_id, v_occurrence_id,
      coalesce(array(
        select distinct (value->>'employeeRecordId')::uuid
        from jsonb_array_elements(coalesce(p_assignments, '[]'::jsonb))
        where (value->>'occurrenceOriginalStartLocal')::timestamp = v_identity
           or nullif(value->>'occurrenceOriginalStartLocal', '') is null
      ), '{}'::uuid[]),
      coalesce(array(
        select distinct (value->>'teamSourceId')::uuid
        from jsonb_array_elements(coalesce(p_assignments, '[]'::jsonb))
        where ((value->>'occurrenceOriginalStartLocal')::timestamp = v_identity
               or nullif(value->>'occurrenceOriginalStartLocal', '') is null)
          and nullif(value->>'teamSourceId', '') is not null
      ), '{}'::uuid[]),
      v_operation_assessment_id, p_capacity_fingerprint,
      p_qualification_fingerprint, p_override_reason, p_actor_id
    );

    insert into public.planning_events (
      organization_id, series_id, occurrence_id, event_type, mutation_scope,
      before_state, after_state, reason, created_by
    ) values (
      p_organization_id, v_target_series_id, v_occurrence_id,
      case when v_before.id is null then 'created' else 'edited' end,
      case when p_scope = 'future' then 'this_and_future' else 'whole_series' end,
      case when v_before.id is null then null else to_jsonb(v_before) end,
      to_jsonb(v_after), p_override_reason, p_actor_id
    );
  end loop;

  insert into public.planning_events (
    organization_id, series_id, occurrence_id, event_type, mutation_scope,
    before_state, after_state, reason, created_by
  ) values (
    p_organization_id, v_target_series_id, p_occurrence_id,
    case when p_scope = 'future' then 'series_split' else 'series_changed' end,
    case when p_scope = 'future' then 'this_and_future' else 'whole_series' end, to_jsonb(v_old_series),
    p_series - 'expectedEmployeeRecordIds', p_override_reason, p_actor_id
  );

  if v_old_series.job_id is not null then
    perform app_private.project_plan_onto_job(
      p_organization_id, v_old_series.job_id, p_actor_id,
      array(
        select (assignment.value->>'employeeRecordId')::uuid
        from jsonb_array_elements(coalesce(p_assignments, '[]'::jsonb)) assignment
      )
    );
  end if;

  return v_ids;
end;
$$;

create or replace function public.extend_planning_series_materialization(
  p_organization_id uuid,
  p_actor_id uuid,
  p_series_id uuid,
  p_expected_generated_through_local timestamp without time zone,
  p_occurrences jsonb,
  p_assignments jsonb,
  p_capacity_snapshot jsonb default '{}'::jsonb,
  p_capacity_fingerprint text default ''::text,
  p_qualification_snapshot jsonb default '{}'::jsonb,
  p_qualification_fingerprint text default ''::text,
  p_override_reason text default null::text
)
returns uuid[]
language plpgsql
set search_path to 'public', 'pg_temp'
as $$
declare
  v_operation_assessment_id uuid;
  v_series public.planning_series%rowtype;
  v_expected jsonb := p_occurrences->0->'expectedSource';
  v_source public.planning_occurrences%rowtype;
  v_item jsonb;
  v_identity timestamp without time zone;
  v_occurrence_id uuid;
  v_assignment jsonb;
  v_ids uuid[] := '{}'::uuid[];
  v_inserted_count integer;
  v_latest_identity timestamp without time zone;
begin
  if p_occurrences is null or jsonb_typeof(p_occurrences) <> 'array' then
    raise exception 'planning_occurrences_array_required';
  end if;

  select *
  into v_series
  from public.planning_series
  where id = p_series_id
    and organization_id = p_organization_id
  for no key update;

  if not found then
    raise exception 'planning_series_not_found';
  end if;

  if v_series.generated_through_local is distinct from p_expected_generated_through_local then
    raise exception 'stale_planning_series';
  end if;

  -- A reschedule locks its selected visit first, then the series, then the other
  -- visits. Take the series before the source here so a reschedule from another
  -- visit cannot hold the series while waiting for our source lock. NO KEY
  -- UPDATE lets a single edit holding the source take KEY SHARE for its
  -- event's foreign key while still serializing extensions and reschedules.
  if v_expected is not null then
    select * into v_source
    from public.planning_occurrences
    where organization_id = p_organization_id and series_id = p_series_id
      and not is_exception and status <> 'cancelled'
    order by original_start_local desc
    limit 1 for update;
    if not found or v_source.id is distinct from (v_expected->>'id')::uuid
       or v_source.version is distinct from (v_expected->>'version')::integer then
      raise exception 'stale_planning_series';
    end if;
    perform app_private.assert_visit_crew_unchanged(p_organization_id, v_source.id, v_expected);
  end if;

  for v_item in select value from jsonb_array_elements(p_occurrences)
  loop
    v_identity := (v_item->>'originalStartLocal')::timestamp;

    if v_identity < v_series.segment_start_local
       or (v_series.segment_end_before_local is not null
           and v_identity >= v_series.segment_end_before_local) then
      raise exception 'planning_occurrence_outside_series_segment';
    end if;

    insert into public.planning_occurrences (
      organization_id, series_id, series_lineage_id, original_start_local,
      job_id, entry_kind, internal_type, title, description, location,
      time_kind, timezone, start_at, end_at, start_date, end_date_exclusive,
      status, is_exception, dst_resolution, created_by, updated_by
    ) values (
      p_organization_id, v_series.id, v_series.lineage_id, v_identity,
      v_series.job_id, v_series.entry_kind, v_series.internal_type,
      v_series.title, v_series.description, v_series.location,
      (v_item->>'timeKind')::public.planning_time_kind, 'Europe/Berlin',
      nullif(v_item->>'startAt', '')::timestamptz,
      nullif(v_item->>'endAt', '')::timestamptz,
      nullif(v_item->>'startDate', '')::date,
      nullif(v_item->>'endDateExclusive', '')::date,
      'scheduled', false,
      coalesce(nullif(v_item->>'dstResolution', ''), 'exact'),
      p_actor_id, p_actor_id
    )
    on conflict (organization_id, series_lineage_id, original_start_local)
    do nothing
    returning id into v_occurrence_id;

    get diagnostics v_inserted_count = row_count;

    if v_inserted_count = 0 then
      select id
      into v_occurrence_id
      from public.planning_occurrences
      where organization_id = p_organization_id
        and series_lineage_id = v_series.lineage_id
        and original_start_local = v_identity;
    else
      for v_assignment in
        select value
        from jsonb_array_elements(coalesce(p_assignments, '[]'::jsonb))
        where value->>'occurrenceOriginalStartLocal' = v_item->>'originalStartLocal'
      loop
        insert into public.planning_occurrence_assignments (
          organization_id, occurrence_id, employee_record_id,
          team_source_id, assigned_by
        ) values (
          p_organization_id, v_occurrence_id,
          (v_assignment->>'employeeRecordId')::uuid,
          nullif(v_assignment->>'teamSourceId', '')::uuid,
          p_actor_id
        )
        on conflict (occurrence_id, employee_record_id) do nothing;
      end loop;

      if v_operation_assessment_id is null then
        v_operation_assessment_id := app_private.record_planning_operation_assessment(
          p_organization_id, p_actor_id, p_capacity_snapshot, p_qualification_snapshot
        );
      end if;
      insert into public.planning_occurrence_assessments (
        organization_id, occurrence_id, selected_employee_record_ids,
        team_source_ids, operation_assessment_id, capacity_fingerprint,
        qualification_fingerprint, override_reason, created_by
      ) values (
        p_organization_id, v_occurrence_id,
        coalesce(array(
          select distinct (value->>'employeeRecordId')::uuid
          from jsonb_array_elements(coalesce(p_assignments, '[]'::jsonb))
          where value->>'occurrenceOriginalStartLocal' = v_item->>'originalStartLocal'
        ), '{}'::uuid[]),
        coalesce(array(
          select distinct (value->>'teamSourceId')::uuid
          from jsonb_array_elements(coalesce(p_assignments, '[]'::jsonb))
          where value->>'occurrenceOriginalStartLocal' = v_item->>'originalStartLocal'
            and nullif(value->>'teamSourceId', '') is not null
        ), '{}'::uuid[]),
        v_operation_assessment_id, p_capacity_fingerprint,
        p_qualification_fingerprint, p_override_reason, p_actor_id
      );

      insert into public.planning_events (
        organization_id, series_id, occurrence_id, event_type,
        mutation_scope, after_state, reason, created_by
      ) values (
        p_organization_id, v_series.id, v_occurrence_id, 'materialized',
        'whole_series', v_item - 'expectedSource', p_override_reason, p_actor_id
      );
    end if;

    v_ids := array_append(v_ids, v_occurrence_id);
    v_latest_identity := greatest(
      coalesce(v_latest_identity, v_identity),
      v_identity
    );
  end loop;

  if v_latest_identity is not null then
    update public.planning_series
    set generated_through_local = greatest(
          coalesce(generated_through_local, v_latest_identity),
          v_latest_identity
        ),
        updated_by = p_actor_id,
        updated_at = now()
    where id = v_series.id;
  end if;

  if v_series.job_id is not null then
    perform app_private.project_plan_onto_job(
      p_organization_id, v_series.job_id, p_actor_id,
      array(
        select (assignment.value->>'employeeRecordId')::uuid
        from jsonb_array_elements(coalesce(p_assignments, '[]'::jsonb)) assignment
      )
    );
  end if;

  return v_ids;
end;
$$;
