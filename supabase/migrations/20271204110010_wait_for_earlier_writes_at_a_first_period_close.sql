-- A month could close over a write that began before the month was first
-- prepared (werk-flow/werkflow-planning#519).
--
-- The guards of recorded time and of account events lock the period rows of
-- their days FOR SHARE, so a close waits for them. A month has no period row
-- before its first preparation, so a write into it locked nothing. While that
-- write was still uncommitted, the month could be prepared and closed, and
-- neither saw it: a clock-in stayed open inside the closed month, where its
-- end fails with period_closed, and an approved adjustment went missing from
-- the month's balance.
--
-- Both guards now take a shared advisory lock on each month of their days that
-- has no period row, then read the rows as before. close_time_period takes the
-- same lock exclusively, so it waits for such a write, and its checks, new
-- statements under read committed, then refuse with period_open_sessions or
-- stale_calculation. Writes never wait for each other.
--
-- A write into an earlier month without a period row counts too: an open
-- session reaches into the closing month, and an account event moves its
-- opening balance. The close refuses with stale_calculation while one runs.
--
-- Only the close takes the exclusive lock, not the preparation: the close
-- compares the fingerprint again. A preparation that waited here would hold
-- back a clock-in that holds its employee record, which the preparation's own
-- inserts then need: a deadlock. At a close the month has its row, so new
-- writes don't ask for this lock, and only those that began before the
-- preparation are waited for.
--
-- The signatures, the errors and the grants stay as before (guards from
-- 20261002110000_refuse_writes_in_closed_periods.sql and
-- 20261028130000_keep_period_close_consistent_with_concurrent_writes.sql,
-- close from 20261107230000_serialize_period_close_and_reopen_per_organization.sql).

create function app_private.hold_unprepared_months(
  p_organization_id uuid,
  p_first_date date,
  p_last_date date
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  -- The bounds keep the number of locks small for an open-ended range: a month
  -- closes only after its last day, and no time account starts before 2000, so
  -- no earlier month closes.
  perform pg_advisory_xact_lock_shared(hashtextextended(
    p_organization_id::text || ':p1-23-unprepared-month:' || month.start_date::date::text, 0
  ))
  from generate_series(
    date_trunc('month', greatest(p_first_date, date '2000-01-01')::timestamp),
    least(p_last_date, (clock_timestamp() at time zone 'Europe/Berlin')::date)::timestamp,
    interval '1 month'
  ) as month(start_date)
  where not exists (
    select 1 from public.time_periods period
    where period.organization_id = p_organization_id
      and period.period_start_date = month.start_date::date
  );
end;
$$;

revoke all on function app_private.hold_unprepared_months(uuid, date, date)
  from public, anon, authenticated, service_role;

create or replace function app_private.assert_time_facts_period_open(
  p_organization_id uuid,
  p_first_date date,
  p_last_date date
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_state public.time_period_state;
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
    if v_state = 'closed' then
      raise exception using errcode = 'WFP01', message = 'period_closed';
    end if;
  end loop;
end;
$$;

create or replace function app_private.assert_p1_23_period_open(
  p_organization_id uuid,
  p_effective_date date
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_state public.time_period_state;
begin
  if p_organization_id is null or p_effective_date is null then
    raise exception 'invalid_effective_date';
  end if;
  perform app_private.hold_unprepared_months(p_organization_id, p_effective_date, p_effective_date);
  for v_state in
    select period.state from public.time_periods period
    where period.organization_id = p_organization_id
      and p_effective_date between period.period_start_date and period.period_end_date
    order by period.period_start_date
    for share
  loop
    if v_state = 'closed' then
      raise exception 'period_closed';
    end if;
  end loop;
end;
$$;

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
      coalesce(revision.proposed_snapshot -> 'facts', '[]'::jsonb)
    ) fact
    where request.organization_id = p_organization_id
      and request.status in ('submitted', 'clarification_required')
      and nullif(fact.value ->> 'timestamp', '') is not null
      and (fact.value ->> 'timestamp')::timestamptz
        >= (period_record.period_start_date::timestamp at time zone 'Europe/Berlin')
      and (fact.value ->> 'timestamp')::timestamptz
        < ((period_record.period_end_date + 1)::timestamp at time zone 'Europe/Berlin')
  ) then
    raise exception 'period_pending_corrections';
  end if;

  return public.close_time_period_p1_23_base(
    p_actor_id, p_organization_id, p_period_id, p_operation_id, p_request_hash
  );
end;
$$;
