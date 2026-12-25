-- The absence changes a closed month was closed without: one row per change and
-- closed month it can touch. The app reads the changed days from the payload and
-- asks read_closed_months_missing_absences whether the month still differs there.
-- Only changes the month's current close did not count come back, so the answer
-- grows with late changes and not with the absence history.
create function public.read_absence_changes_after_close(
  p_organization_id uuid, p_first_date date, p_last_date date
)
returns table (period_start_date date, employee_record_id uuid, event_payload jsonb)
language sql stable security invoker set search_path = '' as $$
  with closed as (
    select period.period_start_date, period.period_end_date,
      -- A close refuses once an absence of the month changed after its
      -- preparation, so it counts every change before the preparation and none
      -- after it. Its own time would miss a change that waited for the close.
      calculation.generated_at as changed_from
    from public.time_periods period
    join public.time_period_close_versions close
      on close.id = period.current_close_version_id and close.organization_id = period.organization_id
    join public.time_period_calculations calculation
      on calculation.id = close.calculation_id and calculation.organization_id = close.organization_id
    where period.organization_id = p_organization_id
      and period.state = 'closed'
      and period.period_start_date <= p_last_date
      and period.period_end_date >= p_first_date
  ), changes as (
    select event.id, event.employee_record_id, event.event_payload, event.created_at
    from public.sickness_report_events event
    where event.organization_id = p_organization_id
      and event.event_type in ('reported', 'ended', 'corrected', 'cancelled')
      and event.created_at >= (select min(closed.changed_from) from closed)
    union all
    select event.id, event.employee_record_id, event.event_payload, event.created_at
    from public.vacation_request_events event
    where event.organization_id = p_organization_id
      and event.event_type in ('approved', 'cancelled')
      and event.created_at >= (select min(closed.changed_from) from closed)
  )
  select closed.period_start_date, changes.employee_record_id, changes.event_payload
  from changes
  cross join lateral (
    -- From the first to the last day the payload names. Every day when it does
    -- not say, so the app decides. Ending a report names its two ends alone; with
    -- any other key a missing start is a day that cannot be read.
    select
      case when bool_and(side.readable) then min(coalesce(side.first_day, side.last_day))
        else '-infinity'::date end as first_day,
      case when bool_and(side.readable) then max(coalesce(side.last_day, 'infinity'::date))
        else 'infinity'::date end as last_day
    from (
      select
        case when pg_input_is_valid(days ->> 'start_date', 'date') then (days ->> 'start_date')::date end as first_day,
        case when pg_input_is_valid(days ->> 'end_date', 'date') then (days ->> 'end_date')::date end as last_day,
        coalesce(
          (pg_input_is_valid(days ->> 'start_date', 'date')
            or jsonb_build_object('before', changes.event_payload -> 'before', 'after', changes.event_payload -> 'after')
              = jsonb_build_object(
                'before', jsonb_build_object('end_date', changes.event_payload #> '{before,end_date}'),
                'after', jsonb_build_object('end_date', changes.event_payload #> '{after,end_date}')))
          and (pg_input_is_valid(days ->> 'end_date', 'date') or days -> 'end_date' = 'null'),
          false
        ) as readable
      from unnest(case when changes.event_payload ? 'before'
        then array[changes.event_payload -> 'before', changes.event_payload -> 'after']
        else array[changes.event_payload] end) as days
    ) side
  ) changed
  join closed
    on changes.created_at >= closed.changed_from
    and changed.first_day <= closed.period_end_date
    and changed.last_day >= closed.period_start_date
  order by closed.period_start_date, changes.created_at, changes.id
$$;
revoke all on function public.read_absence_changes_after_close(uuid, date, date)
  from public, anon, authenticated, service_role;
grant execute on function public.read_absence_changes_after_close(uuid, date, date) to service_role;
