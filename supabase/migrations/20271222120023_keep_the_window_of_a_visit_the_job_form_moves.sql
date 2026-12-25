-- A visit moved in the job form keeps the window it had before.
--
-- app_private.sync_legacy_job_planning_occurrence writes the job's schedule
-- columns onto its legacy visit and records a legacy_synced event. The event
-- now holds the visit's earlier start and end in before_state, under the keys
-- of the calendar's move event, so app_private.record_job_visit_outcome finds
-- the visit for a report that was captured on its old day and arrives after
-- the move (werk-flow/werkflow-planning#903). The lookup reads the first event
-- after the report, so every event of a scheduled visit holds its window, also
-- when the save changed only the duration or took the visit off the plan. A
-- visit that was off the plan and comes back had no window, so none is recorded.
--
-- Expand-only: the signature, grants, triggers and every other write stay. The
-- previous release works unchanged. Events written before this migration have
-- no earlier window; it was never stored, so nothing is filled in.
-- supabase/tests/job_plan_bridge.sql and job_visit_outcome.sql hold the rules.

create or replace function app_private.sync_legacy_job_planning_occurrence()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  occurrence_id uuid;
  before_window jsonb;
begin
  if current_setting('app.planning_projection_write', true) = 'true' then
    return new;
  end if;

  if new.planned_date is null then
    update public.planning_occurrences
    set
      status = 'cancelled',
      version = version + 1,
      updated_at = now()
    where legacy_source_job_id = new.id
      and status <> 'cancelled'
    -- The cancel leaves the row's window as it was.
    returning id, jsonb_build_object(
      'start_at', start_at,
      'end_at', end_at,
      'start_date', start_date,
      'end_date_exclusive', end_date_exclusive
    ) into occurrence_id, before_window;
  else
    -- Where the visit stands now, unless it is off the plan. The row lock, which
    -- the upsert below takes anyway, keeps a move by the calendar out until commit.
    select jsonb_build_object(
      'start_at', visit.start_at,
      'end_at', visit.end_at,
      'start_date', visit.start_date,
      'end_date_exclusive', visit.end_date_exclusive
    ) into before_window
    from public.planning_occurrences visit
    where visit.legacy_source_job_id = new.id
      and visit.status = 'scheduled'
    for update;

    insert into public.planning_occurrences (
      organization_id,
      job_id,
      entry_kind,
      time_kind,
      start_at,
      end_at,
      start_date,
      end_date_exclusive,
      timezone,
      status,
      is_exception,
      legacy_source_job_id,
      created_by,
      updated_by
    )
    values (
      new.organization_id,
      new.id,
      'job_visit',
      case
        when new.planned_time is null then 'all_day'::public.planning_time_kind
        else 'timed'::public.planning_time_kind
      end,
      case
        when new.planned_time is not null
          then (new.planned_date + new.planned_time) at time zone 'Europe/Berlin'
        else null
      end,
      case
        when new.planned_time is not null
          then ((new.planned_date + new.planned_time) at time zone 'Europe/Berlin')
            + make_interval(mins => coalesce(new.estimated_duration_minutes, 60))
        else null
      end,
      case when new.planned_time is null then new.planned_date else null end,
      case when new.planned_time is null then new.planned_date + 1 else null end,
      'Europe/Berlin',
      'scheduled',
      false,
      new.id,
      new.created_by,
      new.created_by
    )
    on conflict (legacy_source_job_id)
      where legacy_source_job_id is not null
    do update set
      organization_id = excluded.organization_id,
      job_id = excluded.job_id,
      time_kind = excluded.time_kind,
      start_at = excluded.start_at,
      end_at = excluded.end_at,
      start_date = excluded.start_date,
      end_date_exclusive = excluded.end_date_exclusive,
      status = 'scheduled',
      version = public.planning_occurrences.version + 1,
      updated_at = now()
    returning id into occurrence_id;
  end if;

  if occurrence_id is not null and tg_op = 'UPDATE' then
    insert into public.planning_events (
      organization_id,
      occurrence_id,
      event_type,
      mutation_scope,
      before_state,
      after_state
    )
    values (
      new.organization_id,
      occurrence_id,
      'legacy_synced',
      'system',
      before_window,
      jsonb_build_object(
        'planned_date', new.planned_date,
        'planned_time', new.planned_time,
        'estimated_duration_minutes', new.estimated_duration_minutes
      )
    );
  end if;

  return new;
end;
$$;
