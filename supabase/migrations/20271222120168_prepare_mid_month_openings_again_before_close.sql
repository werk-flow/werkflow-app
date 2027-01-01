-- A Zeitkonto counts only the days from its opening date since
-- werk-flow/werkflow-planning#1532.
--
-- 1. compute_p1_23_source_fingerprint: add one part to 20271222120153 so an open
--    month in which an account opens after its first day, prepared under the old
--    rule, needs a fresh calculation. The base already holds the event that every
--    opening and every change of its date writes, so a constant is enough.
-- 2. prepare_time_period: refuse such a month when the app does not say that it
--    counted from that day. The previous build would store the old numbers under the
--    new fingerprint, during a release or after a rollback. The rest of the function is
--    20271222120037_keep_earlier_employments.sql's.
--
-- Same signatures, results and grants.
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
    select jsonb_build_object('last_midnight_ends', jsonb_agg(to_jsonb(entry) order by entry.id))
    from public.time_entries entry
    where entry.organization_id = p_organization_id
      and entry.entry_type in ('clock_out', 'break_end')
      and entry.timestamp = ((p_period_end_date + 1)::timestamp at time zone 'Europe/Berlin')
    having count(*) > 0
  ), '{}'::jsonb) || coalesce((
    select jsonb_build_object('older_break_ends', jsonb_agg(entry.id order by entry.id))
    from public.time_entries entry
    where entry.organization_id = p_organization_id
      and entry.entry_type = 'break_end'
      and entry.status = 'approved'
      and entry.timestamp >= ((p_period_start_date - 1)::timestamp at time zone 'Europe/Berlin')
      and entry.timestamp < ((p_period_end_date + 1)::timestamp at time zone 'Europe/Berlin')
    having count(*) > 0
  ), '{}'::jsonb) || coalesce((
    select jsonb_build_object('older_day_ends', jsonb_agg(source.id order by source.id))
    from (
      select entry.id
      from public.time_entries entry
      where entry.organization_id = p_organization_id
        and entry.status = 'approved'
        and entry.timestamp >= ((p_period_start_date - 1)::timestamp at time zone 'Europe/Berlin')
        and (entry.timestamp < ((p_period_end_date + 1)::timestamp at time zone 'Europe/Berlin')
          or (entry.timestamp = ((p_period_end_date + 1)::timestamp at time zone 'Europe/Berlin')
            and entry.entry_type in ('clock_out', 'break_end')))
      union all
      select application.id
      from public.time_correction_applications application
      where application.organization_id = p_organization_id
        and app_private.time_correction_touches_days(
          application.before_snapshot, application.applied_snapshot, p_period_start_date - 1, p_period_end_date
        )
    ) source
    having count(*) > 0
  ), '{}'::jsonb) || coalesce((
    select jsonb_build_object('earlier_employments', jsonb_agg(
      jsonb_build_array(earlier.employee_record_id, earlier.first_day, earlier.last_day)
      order by earlier.employee_record_id, earlier.last_day))
    from public.employee_earlier_employments earlier
    where earlier.organization_id = p_organization_id
      and coalesce(earlier.first_day, p_period_start_date) <= p_period_end_date
      and earlier.last_day >= p_period_start_date
    having count(*) > 0
  ), '{}'::jsonb) || case when exists (
    select 1 from public.vacation_requests request
    where request.organization_id = p_organization_id
      and request.status = 'approved'
      and request.start_date <= p_period_end_date
      and request.end_date >= p_period_start_date
  ) or exists (
    select 1 from public.sickness_reports report
    where report.organization_id = p_organization_id
      and report.status = 'reported'
      and report.start_date <= p_period_end_date
      and coalesce(report.end_date, p_period_end_date) >= p_period_start_date
  ) then '{"absence_minutes_on_days_off": 0}'::jsonb else '{}'::jsonb end || case when exists (
    select 1 from public.time_accounts account
    where account.organization_id = p_organization_id
      and account.opened_on > p_period_start_date
      and account.opened_on <= p_period_end_date
  ) then '{"balance_from_opening_date": 0}'::jsonb else '{}'::jsonb end)::text, 'sha256'), 'hex');
$$;

create or replace function public.prepare_time_period(
  p_actor_id uuid,
  p_organization_id uuid,
  p_period_start_date date,
  p_period_end_date date,
  p_source_fingerprint text,
  p_employee_results jsonb,
  p_daily_results jsonb,
  p_sources jsonb,
  p_findings jsonb,
  p_operation_id uuid,
  p_request_hash text
) returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if not app_private.is_p1_23_org_manager(p_organization_id, p_actor_id) then
    raise exception 'forbidden';
  end if;
  if jsonb_typeof(p_employee_results) is distinct from 'array'
     or jsonb_typeof(p_daily_results) is distinct from 'array'
     or jsonb_typeof(p_sources) is distinct from 'array'
     or jsonb_typeof(p_findings) is distinct from 'array' then
    raise exception 'invalid_period_payload';
  end if;
  if exists (
    select employed.employee_record_id
    from app_private.employee_records_employed_between(
      p_organization_id, p_period_start_date, p_period_end_date
    ) employed
    except
    select (value->>'employee_record_id')::uuid
    from jsonb_array_elements(p_employee_results)
  ) or exists (
    select (value->>'employee_record_id')::uuid
    from jsonb_array_elements(p_employee_results)
    except
    select employed.employee_record_id
    from app_private.employee_records_employed_between(
      p_organization_id, p_period_start_date, p_period_end_date
    ) employed
  ) then
    raise exception 'incomplete_period_population';
  end if;
  -- The app says how many earlier employments its targets counted, and the count is
  -- stored nowhere. A release from before this table sends none: it would give the days
  -- of an earlier employment no target and no absence, so such a month is refused.
  if exists (
    select 1 from jsonb_array_elements(p_employee_results) result
    where coalesce((result.value ->> 'earlier_employments')::integer, 0) is distinct from (
      select count(*) from public.employee_earlier_employments earlier
      where earlier.organization_id = p_organization_id
        and earlier.employee_record_id = (result.value ->> 'employee_record_id')::uuid
        and coalesce(earlier.first_day, p_period_start_date) <= p_period_end_date
        and earlier.last_day >= p_period_start_date
    )
  ) then
    raise exception 'incomplete_period_population';
  end if;
  -- The app says from which day it counted a Zeitkonto that opens after the first day, and
  -- the day is stored nowhere. A release from before this migration sends none: it would count
  -- the days before the opening too, so such a month is refused.
  if exists (
    select 1 from jsonb_array_elements(p_employee_results) result
    join public.time_accounts account
      on account.organization_id = p_organization_id
      and account.employee_record_id = (result.value ->> 'employee_record_id')::uuid
    where account.opened_on > p_period_start_date
      and account.opened_on <= p_period_end_date
      and (result.value ->> 'account_opened_on')::date is distinct from account.opened_on
  ) then
    raise exception 'stale_source_fingerprint';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_daily_results) daily
    where not exists (
      select 1 from jsonb_array_elements(p_employee_results) result
      where result->>'id' = daily->>'employee_result_id'
    )
  ) or exists (
    select 1 from jsonb_array_elements(p_sources) source
    where not exists (
      select 1 from jsonb_array_elements(p_employee_results) result
      where result->>'id' = source->>'employee_result_id'
    )
  ) then
    raise exception 'invalid_result_payload_parent';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(
    p_organization_id::text || ':p1-23-period:' || p_period_start_date::text, 0
  ));
  return public.prepare_time_period_p1_23_base(
    p_actor_id, p_organization_id, p_period_start_date, p_period_end_date,
    p_source_fingerprint, p_employee_results, p_daily_results, p_sources,
    p_findings, p_operation_id, p_request_hash
  );
end;
$$;
