-- A sickness report or an approved vacation is a fact, so it is recorded for a
-- closed month too. The month keeps the numbers it closed with, so the server
-- names it. A closed month changes only through an audited reopening.

-- The holding part of assert_time_facts_period_open, for a write that a closed
-- month does not refuse. True when one of the months is closed.
create function app_private.hold_time_periods(p_organization_id uuid, p_first_date date, p_last_date date)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_state public.time_period_state;
  v_closed boolean := false;
begin
  -- Race-free against close_time_period, which takes the period row FOR
  -- UPDATE before it compares the source fingerprint. FOR SHARE conflicts with
  -- that lock. If the close holds it first, this statement waits, rereads the
  -- committed row and sees 'closed'. If this write holds it first, the close
  -- waits for this commit, and its fingerprint then includes the write, so it
  -- refuses with stale_calculation. A month without a period row has no row to
  -- lock; hold_unprepared_months holds its close back instead, and comes first
  -- so that this statement sees a row committed meanwhile.
  -- Ordering by start date keeps writers that span two periods deadlock-free.
  perform app_private.hold_unprepared_months(p_organization_id, p_first_date, p_last_date);
  for v_state in
    select period.state from public.time_periods period
    where period.organization_id = p_organization_id
      and period.period_start_date <= p_last_date
      and period.period_end_date >= p_first_date
    order by period.period_start_date
    for share
  loop
    v_closed := v_closed or v_state = 'closed';
  end loop;
  return v_closed;
end;
$$;
revoke all on function app_private.hold_time_periods(uuid, date, date) from public, anon, authenticated, service_role;

create or replace function app_private.assert_time_facts_period_open(
  p_organization_id uuid, p_first_date date, p_last_date date
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if app_private.hold_time_periods(p_organization_id, p_first_date, p_last_date) then
    raise exception using errcode = 'WFP01', message = 'period_closed';
  end if;
end;
$$;

-- An absence that counts, or stops counting, holds its months until it commits
-- and refuses nothing. A close that runs at the same time then either waits and
-- refuses its stale calculation, or is over before the caller asks for the
-- closed months. One call spans the old and the new days, so every writer takes
-- the months in the same order.
create function app_private.hold_absence_months()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  -- No row counted before an insert.
  v_counted constant boolean := coalesce(old.status in ('approved', 'reported'), false);
  v_counts constant boolean := new.status in ('approved', 'reported');
begin
  if v_counted and v_counts and (new.start_date, new.end_date, new.day_portion)
    is not distinct from (old.start_date, old.end_date, old.day_portion)
  then
    return new;
  end if;
  if v_counted or v_counts then
    -- least and greatest skip the side that does not count, which is null here.
    perform app_private.hold_time_periods(
      new.organization_id,
      least(case when v_counted then old.start_date end, case when v_counts then new.start_date end),
      greatest(
        case when v_counted then coalesce(old.end_date, 'infinity'::date) end,
        case when v_counts then coalesce(new.end_date, 'infinity'::date) end
      )
    );
  end if;
  return new;
end;
$$;
revoke all on function app_private.hold_absence_months() from public, anon, authenticated, service_role;

create trigger hold_absence_months before insert or update on public.sickness_reports
  for each row execute function app_private.hold_absence_months();
create trigger hold_absence_months before insert or update on public.vacation_requests
  for each row execute function app_private.hold_absence_months();

-- The closed months, per person, whose stored days differ from the absences that
-- count now. It decides which kind counts on a day, and whether the whole day or
-- half of it, as resolveDailyTarget in lib/personnel/targets.ts does; the
-- preparation alone knows the minutes. Both run the same cases in
-- lib/time-accounts/absence-closed-months.test.ts.
-- A stored day without target and absence names nothing: the person owed nothing
-- on it. Where the stored day cannot tell a full day from a half one, the month
-- is named: a half day on a holiday or closure day, and a policy that changed
-- inside the month. An open range ends at 'infinity'.
create function public.read_closed_months_missing_absences(
  p_organization_id uuid, p_employee_record_ids uuid[], p_first_date date, p_last_date date
)
returns table (employee_record_id uuid, period_start_date date, differing_dates date[])
language sql stable security definer set search_path = '' as $$
  with stored as (
    select result.employee_record_id, result.policy_version_id,
      period.period_start_date, period.period_end_date, daily.local_date,
      sum(daily.target_minutes) as target,
      sum(daily.vacation_minutes) as vacation,
      sum(daily.sickness_minutes) as sickness
    from public.time_periods period
    join public.time_period_employee_results result
      on result.calculation_id = period.current_calculation_id
      and result.organization_id = period.organization_id
    join public.time_period_daily_results daily
      on daily.employee_result_id = result.id and daily.organization_id = result.organization_id
    where period.organization_id = p_organization_id
      and period.state = 'closed'
      and period.period_start_date <= p_last_date
      and period.period_end_date >= p_first_date
      and result.employee_record_id = any (p_employee_record_ids)
      and daily.local_date between p_first_date and p_last_date
    group by result.id, period.id, daily.local_date
    having sum(daily.target_minutes + daily.vacation_minutes + daily.sickness_minutes) > 0
  ), compared as (
    select stored.*, counted.kind, counted.day_portion,
      case when stored.vacation > 0 then 'vacation' when stored.sickness > 0 then 'sickness' end as stored_kind
    from stored
    left join lateral (
      select absence.kind, absence.day_portion
      from (
        select 'vacation' as kind, request.day_portion
        from public.vacation_requests request
        where request.organization_id = p_organization_id
          and request.employee_record_id = stored.employee_record_id
          and request.status = 'approved'
          and stored.local_date between request.start_date and request.end_date
        union all
        select 'sickness', report.day_portion
        from public.sickness_reports report
        where report.organization_id = p_organization_id
          and report.employee_record_id = stored.employee_record_id
          and report.status = 'reported'
          and stored.local_date between report.start_date and coalesce(report.end_date, 'infinity'::date)
      ) absence
      order by absence.day_portion = 'full' desc, absence.kind = 'vacation' desc
      limit 1
    ) counted on true
  )
  select compared.employee_record_id, compared.period_start_date,
    array_agg(compared.local_date order by compared.local_date)
  from compared
  left join public.time_account_policy_versions version
    on version.id = compared.policy_version_id and version.organization_id = p_organization_id
  where compared.stored_kind is distinct from compared.kind
    or compared.day_portion <> case
      when compared.target = 0 then 'full'
      when compared.target <> compared.vacation + compared.sickness then 'half_day'
      -- A target as long as the absence is a half day, or a whole day whose
      -- absence is informational. The result keeps the policy of the month's
      -- last day; one that changed inside the month leaves the day open.
      when exists (
        select 1 from public.time_account_policy_versions informational
        where informational.organization_id = p_organization_id
          and 'informational' in (informational.vacation_treatment, informational.sickness_treatment)
      ) and (
        exists (
          select 1 from public.time_account_policy_versions changed
          where changed.organization_id = p_organization_id
            and changed.policy_id = version.policy_id
            and changed.effective_from > compared.period_start_date
            and changed.effective_from <= compared.period_end_date
        ) or exists (
          select 1 from public.time_account_policy_assignments assignment
          where assignment.organization_id = p_organization_id
            and assignment.employee_record_id = compared.employee_record_id
            and (
              (assignment.valid_from > compared.period_start_date
                and assignment.valid_from <= compared.period_end_date)
              or (assignment.valid_until >= compared.period_start_date
                and assignment.valid_until < compared.period_end_date)
            )
        )
      ) then 'unknown'
      when 'informational' = case compared.stored_kind
        when 'vacation' then version.vacation_treatment else version.sickness_treatment end then 'full'
      else 'half_day'
    end
  group by compared.employee_record_id, compared.period_start_date
  order by compared.period_start_date, compared.employee_record_id
$$;
revoke all on function public.read_closed_months_missing_absences(uuid, uuid[], date, date)
  from public, anon, authenticated, service_role;
grant execute on function public.read_closed_months_missing_absences(uuid, uuid[], date, date) to service_role;
