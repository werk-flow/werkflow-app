-- list_planning_occurrences_in_period reads the visits of the days it is asked for, not every visit since
-- the company started (werk-flow/werkflow-planning#1099).
--
-- A visit overlaps the days when it starts before they end and ends after they start. Written as those
-- two comparisons no index bounds it, because nothing says how long a visit may be. As a range it has
-- one: the two indexes below. No column is added, so no row, Realtime message or export changes.
--
-- A timed visit compares its instants with the Berlin midnights of the days, an all-day visit its dates
-- with the dates, as the readers' filters did. The midnights are worked out per call and never stored,
-- so a change of the time zone rules leaves nothing stale.
--
-- The plan must not depend on statistics, which are young on a new stack and after an import:
-- - The key holds the organization only for the visits the index serves, and only that index holds it.
--   With the plain column the planner finds every index of the organization equally cheap and may walk
--   its whole history.
-- - `offset 0` keeps the people's check a lookup per visit, never a walk through their past.
--   `is not distinct from` checks its organization without offering that index.
-- - Sequential scans are off.
--
-- p_employee_record_ids has no default: null means everyone, so a caller has to say it. PostgREST 14
-- cannot filter a function's rows by an embedded assignment, so the filter lives here.
--
-- Proven by supabase/tests/planning_occurrences.sql and hot_read_volume.sql.

create index planning_occurrences_timed_period_idx on public.planning_occurrences
  using gist ((case when time_kind = 'timed' then organization_id end), tstzrange(start_at, end_at))
  where time_kind = 'timed';
create index planning_occurrences_all_day_period_idx on public.planning_occurrences
  using gist ((case when time_kind = 'all_day' then organization_id end), daterange(start_date, end_date_exclusive))
  where time_kind = 'all_day';

create function public.list_planning_occurrences_in_period(
  p_organization_id uuid, p_days datemultirange, p_employee_record_ids uuid[]
)
returns setof public.planning_occurrences
language sql
stable
security invoker
rows 500
set search_path = ''
set jit = off
set enable_seqscan = off
as $$
  select visit.*
  from (
    select timed.*
    from public.planning_occurrences timed
    where timed.time_kind = 'timed'
      and case when timed.time_kind = 'timed' then timed.organization_id end = p_organization_id
      and tstzrange(timed.start_at, timed.end_at) && (
        select range_agg(tstzrange(lower(days)::timestamp at time zone 'Europe/Berlin', upper(days)::timestamp at time zone 'Europe/Berlin'))
        from unnest(p_days) days)
    union all
    select all_day.*
    from public.planning_occurrences all_day
    where all_day.time_kind = 'all_day'
      and case when all_day.time_kind = 'all_day' then all_day.organization_id end = p_organization_id
      and daterange(all_day.start_date, all_day.end_date_exclusive) && p_days
  ) visit
  where p_employee_record_ids is null
    or exists (
      select 1 from public.planning_occurrence_assignments assignment
      where assignment.occurrence_id = visit.id
        and assignment.employee_record_id = any(p_employee_record_ids)
        and assignment.organization_id is not distinct from p_organization_id
      offset 0)
$$;
revoke all on function public.list_planning_occurrences_in_period(uuid, datemultirange, uuid[]) from public, anon, authenticated;
grant execute on function public.list_planning_occurrences_in_period(uuid, datemultirange, uuid[]) to service_role;
