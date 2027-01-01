-- A correction of a work schedule or an employment condition covers only what the
-- person saw (werk-flow/werkflow-planning#1539). update_work_schedule and
-- update_employment_condition write every field of the form, so a form opened before
-- somebody else's change put the old hours or vacation days back.
--
-- The new functions take the values the form opened with, p_shown, and refuse with
-- stale_version when the row holds others, under the row lock that the write keeps
-- until it commits. They compare values and not updated_at: erasing a login clears
-- employment_conditions.created_by and moves updated_at without a change to see.
-- A row that already holds the new values is the same save again, after its answer was
-- lost: it succeeds and writes nothing, no history row either.
--
-- Locks as before: the row, then the actor (app_private.lock_qualification_actor),
-- whose access must be in effect. The actor is checked before any answer about the row.
--
-- Expand-only: the previous build calls the old functions, which stay as they are.
-- Once a release has replaced that build, a later migration moves their bodies in here
-- and drops them: until then a caller of an old function still writes unseen values.
--
-- Refusals: those of the old functions, and stale_version.

-- p_shown: {"valid_from", "day_minutes", "note"}, the days Monday first.
create function public.update_shown_work_schedule(
  p_actor_id uuid,
  p_organization_id uuid,
  p_schedule_id uuid,
  p_shown jsonb,
  p_valid_from date,
  p_day_minutes integer[],
  p_note text
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_schedule public.work_schedules;
  v_current jsonb;
begin
  select * into v_schedule from public.work_schedules schedule
  where schedule.organization_id = p_organization_id and schedule.id = p_schedule_id
  for no key update;
  if not found then raise exception 'schedule_not_found'; end if;
  perform app_private.lock_qualification_actor(p_organization_id, p_actor_id, array['admin', 'buero']::public.org_role[]);

  v_current := jsonb_build_object(
    'valid_from', v_schedule.valid_from,
    'day_minutes', app_private.work_schedule_day_minutes(v_schedule),
    'note', v_schedule.note
  );
  if v_current = jsonb_build_object('valid_from', p_valid_from, 'day_minutes', p_day_minutes, 'note', p_note) then
    return;
  end if;
  if v_current is distinct from p_shown then raise exception 'stale_version'; end if;

  perform public.update_work_schedule(
    p_actor_id, p_organization_id, p_schedule_id, p_valid_from, p_day_minutes, p_note
  );
end;
$$;

-- p_shown: {"valid_from", "employment_type", "weekly_hours", "vacation_days_per_year", "note"}.
create function public.update_shown_employment_condition(
  p_actor_id uuid,
  p_organization_id uuid,
  p_condition_id uuid,
  p_shown jsonb,
  p_valid_from date,
  p_employment_type text,
  p_weekly_hours numeric,
  p_vacation_days_per_year numeric,
  p_note text
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_condition public.employment_conditions;
  v_current jsonb;
begin
  select * into v_condition from public.employment_conditions condition
  where condition.organization_id = p_organization_id and condition.id = p_condition_id
  for no key update;
  if not found then raise exception 'condition_not_found'; end if;
  perform app_private.lock_qualification_actor(p_organization_id, p_actor_id, array['admin', 'buero']::public.org_role[]);

  v_current := jsonb_build_object(
    'valid_from', v_condition.valid_from,
    'employment_type', v_condition.employment_type,
    'weekly_hours', v_condition.weekly_hours,
    'vacation_days_per_year', v_condition.vacation_days_per_year,
    'note', v_condition.note
  );
  if v_current = jsonb_build_object(
    'valid_from', p_valid_from,
    'employment_type', p_employment_type,
    'weekly_hours', p_weekly_hours,
    'vacation_days_per_year', p_vacation_days_per_year,
    'note', p_note
  ) then
    return;
  end if;
  if v_current is distinct from p_shown then raise exception 'stale_version'; end if;

  perform public.update_employment_condition(
    p_actor_id, p_organization_id, p_condition_id, p_valid_from, p_employment_type, p_weekly_hours,
    p_vacation_days_per_year, p_note
  );
end;
$$;

revoke all on function public.update_shown_work_schedule(uuid, uuid, uuid, jsonb, date, integer[], text)
  from public, anon, authenticated;
revoke all on function public.update_shown_employment_condition(
  uuid, uuid, uuid, jsonb, date, text, numeric, numeric, text
) from public, anon, authenticated;
grant execute on function public.update_shown_work_schedule(uuid, uuid, uuid, jsonb, date, integer[], text)
  to service_role;
grant execute on function public.update_shown_employment_condition(
  uuid, uuid, uuid, jsonb, date, text, numeric, numeric, text
) to service_role;
