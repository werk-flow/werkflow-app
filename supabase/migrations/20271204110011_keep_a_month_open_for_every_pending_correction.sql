-- A month closed while a Zeitkorrektur that takes time out of it was pending
-- (werk-flow/werkflow-planning#847).
--
-- The close refused a pending correction only when it proposed a time in the
-- month. A deletion proposes no time, and an edit can move time to another
-- month. The month closed, and the approval was then refused with
-- period_closed, so nobody could approve the request until a reopen.
--
-- close_time_period now refuses with the same period_pending_corrections when
-- a recorded or a proposed time of the request lies in the month. It counts
-- the day as app_private.file_time_correction_request and the approval's guard
-- count it: a clock-out or break end at 00:00 belongs to the day before.
-- Refusing, not declining the request: a person decides about recorded time.
--
-- Everything else in the function, its signature and its grants stay as in
-- 20271204110010_wait_for_earlier_writes_at_a_first_period_close.sql.

create or replace function public.close_time_period(
  p_actor_id uuid,
  p_organization_id uuid,
  p_period_id uuid,
  p_operation_id uuid,
  p_request_hash text
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  period_record public.time_periods%rowtype;
begin
  if not app_private.is_p1_23_time_holder(p_organization_id, p_actor_id) then
    raise exception 'forbidden';
  end if;
  select * into period_record from public.time_periods period
  where period.id = p_period_id and period.organization_id = p_organization_id;
  if not found then raise exception 'period_not_found'; end if;
  perform pg_advisory_xact_lock(hashtextextended(
    p_organization_id::text || ':p1-23-period-order', 0
  ));
  perform pg_advisory_xact_lock(hashtextextended(
    p_organization_id::text || ':p1-23-period:' || period_record.period_start_date::text, 0
  ));
  -- Waits for every write that found this month without a period row. Before the
  -- period row's own lock: such a write may still take that row FOR SHARE.
  perform pg_advisory_xact_lock(hashtextextended(
    p_organization_id::text || ':p1-23-unprepared-month:' || period_record.period_start_date::text, 0
  ));
  if exists (
    select 1 from public.time_periods earlier
    where earlier.organization_id = p_organization_id
      and earlier.period_end_date < period_record.period_end_date
      and earlier.state <> 'closed'
  ) or exists (
    select 1 from public.time_periods later
    where later.organization_id = p_organization_id
      and later.period_end_date > period_record.period_end_date
      and later.state = 'closed'
  ) then
    raise exception 'period_order_conflict';
  end if;

  perform 1 from public.time_periods period
  where period.id = p_period_id and period.organization_id = p_organization_id
  for update;
  -- An earlier month that was never prepared counts into this one through an open
  -- session or the account balance, so a write still running there refuses the
  -- close, and a new one waits for it. First come the rows the base function
  -- writes or refers to: a write holds one of them before it asks for its month,
  -- so waiting for a row with the months in hand would be a deadlock. Trying the
  -- months doesn't wait either: such a write may hold this period's row already.
  if not exists (
    select 1 from public.time_period_events event
    where event.organization_id = p_organization_id and event.operation_id = p_operation_id
  ) then
    perform 1 from public.time_accounts account
    where account.organization_id = p_organization_id
    order by account.employee_record_id
    for update;
    perform 1 from public.employee_records employee
    where employee.organization_id = p_organization_id
    order by employee.id
    for key share;
    if exists (
      select 1
      from generate_series(
        timestamp '2000-01-01', period_record.period_start_date - interval '1 month', interval '1 month'
      ) as month(start_date)
      where not pg_try_advisory_xact_lock(hashtextextended(
        p_organization_id::text || ':p1-23-unprepared-month:' || month.start_date::date::text, 0
      ))
    ) then
      raise exception 'stale_calculation';
    end if;
  end if;
  -- A replay of a completed close returns its result from the base function.
  -- No session of the period can be open then: this check refused the close
  -- while one was, and the closed period refuses a new one.
  if exists (
    select 1 from public.time_sessions session
    where session.organization_id = p_organization_id
      and session.ended_at is null
      and session.started_at
        < ((period_record.period_end_date + 1)::timestamp at time zone 'Europe/Berlin')
  ) then
    raise exception 'period_open_sessions';
  end if;
  if not exists (
    select 1 from public.time_period_events event
    where event.organization_id = p_organization_id and event.operation_id = p_operation_id
  ) and exists (
    select 1
    from public.time_correction_requests request
    join public.time_correction_request_revisions revision
      on revision.request_id = request.id and revision.revision = request.current_revision
    cross join lateral jsonb_array_elements(
      coalesce(revision.before_snapshot -> 'facts', '[]'::jsonb)
        || coalesce(revision.proposed_snapshot -> 'facts', '[]'::jsonb)
    ) fact
    cross join lateral (
      select nullif(fact.value ->> 'timestamp', '')::timestamptz at time zone 'Europe/Berlin' as local_at
    ) local
    where request.organization_id = p_organization_id
      and request.status in ('submitted', 'clarification_required')
      and local.local_at::date
        - case when fact.value ->> 'entryType' in ('clock_out', 'break_end')
            and local.local_at::time = time '00:00' then 1 else 0 end
        between period_record.period_start_date and period_record.period_end_date
  ) then
    raise exception 'period_pending_corrections';
  end if;

  return public.close_time_period_p1_23_base(
    p_actor_id, p_organization_id, p_period_id, p_operation_id, p_request_hash
  );
end;
$$;
