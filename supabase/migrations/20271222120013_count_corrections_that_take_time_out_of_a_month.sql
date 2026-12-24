-- A prepared month is stale once an approved Zeitkorrektur takes time out of it.
--
-- The period fingerprint took a correction only for an applied time in the
-- month. A deletion has none, and a move has its times elsewhere, so the close
-- accepted the minutes from before (werk-flow/werkflow-planning#1173). The
-- preparation also reads the day before the month, and an end at 00:00 closes
-- the day before it (werk-flow/werkflow-planning#1172).
--
-- Three parts join the fingerprint, each only where the month has such a
-- source. Every other month keeps its fingerprint and stays prepared. Closed
-- months keep their stored calculation.

-- 1. Whether a correction's recorded or applied time counts on one of the
-- days. A clock-out or break end at 00:00 counts on the day it ends, as in
-- 20271204110011_keep_a_month_open_for_every_pending_correction.sql.
create function app_private.time_correction_touches_days(
  p_before jsonb,
  p_applied jsonb,
  p_first_date date,
  p_last_date date
)
returns boolean language sql stable set search_path to '' as $$
  select exists (
    select 1
    from jsonb_array_elements(
      coalesce(p_before -> 'facts', '[]'::jsonb) || coalesce(p_applied -> 'facts', '[]'::jsonb)
    ) fact
    cross join lateral (
      select nullif(fact.value ->> 'timestamp', '')::timestamptz at time zone 'Europe/Berlin' as local_at
    ) local
    where local.local_at::date
      - case when fact.value ->> 'entryType' in ('clock_out', 'break_end')
          and local.local_at::time = time '00:00' then 1 else 0 end
      between p_first_date and p_last_date
  );
$$;
revoke all on function app_private.time_correction_touches_days(jsonb, jsonb, date, date)
  from public, anon, authenticated, service_role;

-- 2. The period fingerprint: the body of
-- 20270111100007_count_standby_without_a_call_out_by_an_organization_rule.sql plus
--   outside_corrections: approved corrections that touch the month or the day
--     before it, and have no applied time in the month. Every one on that day
--     counts, also when it does not run over midnight: which one reaches the
--     month depends on how the app pairs the entries, and the rest warning of
--     the 1st reads that day's last end. A second copy of the pairing here
--     could let a month close with old hours; a preparation too many cannot;
--   evening_segments: the live time of the day before, for a person with a
--     correction there, since the preparation reads that day's sessions whole;
--   last_midnight_ends: the ends at the month's last 00:00.
create or replace function app_private.compute_p1_23_source_fingerprint(
  p_organization_id uuid,
  p_period_start_date date,
  p_period_end_date date
)
returns text language sql stable security definer set search_path = '' as $$
  select encode(extensions.digest((jsonb_build_object(
    'period_sources', app_private.compute_p1_23_source_fingerprint_base(
      p_organization_id,
      p_period_start_date,
      p_period_end_date
    ),
    'holiday_settings', coalesce((
      select jsonb_build_object(
        'holiday_region', settings.holiday_region,
        'holiday_region_history', settings.holiday_region_history
      )
      from public.organization_settings settings
      where settings.organization_id = p_organization_id
    ), '{}'::jsonb),
    'closure_days', coalesce((
      select jsonb_agg(to_jsonb(closure_day) order by closure_day.closure_date, closure_day.id)
      from public.organization_closure_days closure_day
      where closure_day.organization_id = p_organization_id
        and closure_day.closure_date between p_period_start_date and p_period_end_date
    ), '[]'::jsonb)
  ) || coalesce((
    select jsonb_build_object(
      'school_days',
      jsonb_agg(jsonb_build_array(school.employee_record_id, school.school_date)
        order by school.employee_record_id, school.school_date)
    )
    from (
      select distinct school_day.employee_record_id, day::date as school_date
      from public.school_days school_day
      cross join lateral generate_series(
        greatest(school_day.start_date, p_period_start_date)::timestamp,
        least(coalesce(school_day.end_date, p_period_end_date), p_period_end_date)::timestamp,
        interval '1 day'
      ) day
      where school_day.organization_id = p_organization_id
        and school_day.cancelled_at is null
        and school_day.start_date <= p_period_end_date
        and coalesce(school_day.end_date, p_period_end_date) >= p_period_start_date
        and (school_day.kind = 'block' or extract(isodow from day)::integer - 1 = school_day.weekday)
    ) school
    having count(*) > 0
  ), '{}'::jsonb) || coalesce((
    select jsonb_build_object(
      'standby_rules',
      jsonb_agg(jsonb_build_array(rule.id, rule.effective_from, rule.counts_as_working_time)
        order by rule.effective_from, rule.recorded_at, rule.id)
    )
    from public.standby_working_time_rules rule
    where rule.organization_id = p_organization_id
      and not rule.carried_over
      and rule.effective_from <= p_period_end_date
    having count(*) > 0
  ), '{}'::jsonb) || coalesce((
    select jsonb_build_object('outside_corrections', jsonb_agg(application.id order by application.id))
    from public.time_correction_applications application
    where application.organization_id = p_organization_id
      and app_private.time_correction_touches_days(
        application.before_snapshot, application.applied_snapshot, p_period_start_date - 1, p_period_end_date
      )
      -- The base holds every correction with an applied time in the month.
      and not exists (
        select 1 from jsonb_array_elements(coalesce(application.applied_snapshot -> 'facts', '[]'::jsonb)) fact
        where (nullif(fact.value ->> 'timestamp', '')::timestamptz at time zone 'Europe/Berlin')::date
          between p_period_start_date and p_period_end_date
      )
    having count(*) > 0
  ), '{}'::jsonb) || coalesce((
    select jsonb_build_object('evening_segments', jsonb_agg(to_jsonb(segment) order by segment.id))
    from public.time_segments segment
    where segment.organization_id = p_organization_id
      and segment.ended_at > ((p_period_start_date - 1)::timestamp at time zone 'Europe/Berlin')
      and segment.ended_at <= (p_period_start_date::timestamp at time zone 'Europe/Berlin')
      and exists (
        select 1
        from public.time_correction_applications application
        join public.time_correction_requests request
          on request.id = application.request_id and request.organization_id = application.organization_id
        where application.organization_id = p_organization_id
          and request.subject_employee_record_id = segment.employee_record_id
          and app_private.time_correction_touches_days(
            application.before_snapshot, application.applied_snapshot,
            p_period_start_date - 1, p_period_start_date - 1
          )
      )
    having count(*) > 0
  ), '{}'::jsonb) || coalesce((
    select jsonb_build_object('last_midnight_ends', jsonb_agg(to_jsonb(entry) order by entry.id))
    from public.time_entries entry
    where entry.organization_id = p_organization_id
      and entry.entry_type in ('clock_out', 'break_end')
      and entry.timestamp = ((p_period_end_date + 1)::timestamp at time zone 'Europe/Berlin')
    having count(*) > 0
  ), '{}'::jsonb))::text, 'sha256'), 'hex');
$$;
