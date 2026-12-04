-- Standby without a call-out (werk-flow/werkflow-planning#683): one rule per
-- organization says whether Rufbereitschaft counts as working time. The day,
-- the week, the dashboard and the Zeitkonto all read it
-- (lib/time-tracking/standby-rule.ts); on-site standby (Bereitschaftsdienst)
-- always counts, and a call-out is its own activity that always counts.
--
-- 1. standby_working_time_rules: the append-only history of the rule. Each
--    row applies from its start date until a later one; on the same start
--    date the later recorded row wins. A row records who switched, when, and
--    the value in force on that date before the switch. An organization
--    without a row counts no standby without a call-out, in the day views and
--    the Zeitkonto alike: that is a new organization.
-- 2. Existing organizations keep what they count today; the Zeitkonto moves
--    only through an audited switch. Each gets a carried-over row: its day
--    view counts standby unless its default credited-time policy credits
--    standby away from the site with 0 percent. Until its first switch, its
--    Zeitkonto keeps crediting standby by the policy's weights, as before; from
--    that switch's start date on, the rule decides there too
--    (zeitkontoFollowsStandbyRule in lib/time-tracking/standby-rule.ts).
-- 3. save_standby_working_time_rule, the only writer: Admin only, only a
--    real switch, and only from a start after the carried-over rows' 1 January
--    1970. A trigger refuses a start date in or before a closed period;
--    it takes the organization's period-order lock, which a close and a reopen
--    take first, so no close runs between its check and its commit, also for
--    a month without a period row yet. The save touches organization_settings
--    so open views reload. Recorded minutes never change.
-- 4. The period fingerprint includes every switch that reaches the period, so
--    a switch after a preparation makes the close refuse until the period is
--    prepared again. A period no switch reaches keeps its fingerprint.
-- 5. From the start of an organization's first Admin switch on, a stored
--    daily result credits standby as the rule says (100 percent where it is
--    working time, 0 elsewhere), or the preparation is refused
--    (standby_credit_mismatch). Before that start the database checks
--    nothing, for a new organization too, whose Zeitkonto the app already
--    credits by the rule from its first day (app_private.standby_credit_checked_on).
--    After an Instant Rollback the previous release, which credits by the
--    policy's weights, cannot store a result that disagrees with a switch:
--    not rollback-safe for preparing a month an Admin's switch reaches,
--    refused and never miscredited. Every other month it prepares as before.
--
-- Expand-only: new objects, a fingerprint that is unchanged until the first
-- switch, and a check that refuses only results that disagree with an
-- Admin's switch on or after its start.
--
-- Prevention: Tier 1 (ledger guard, grants, function checks, the credit
-- check), Tier 2 supabase/tests/standby_working_time_rules.sql.

-- 1. The rule's history.
create table public.standby_working_time_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  effective_from date not null,
  counts_as_working_time boolean not null,
  -- The value in force on effective_from before this row; null on a carried-over row.
  previous_counts_as_working_time boolean,
  -- Written by this migration for an organization that existed before the rule.
  carried_over boolean not null default false,
  -- Null once the Admin's account is deleted: the switch stays, the person does not.
  recorded_by uuid references auth.users (id) on delete set null,
  recorded_at timestamptz not null default now(),
  constraint standby_working_time_rules_switch_check check (
    carried_over or previous_counts_as_working_time is not null
  )
);

create index standby_working_time_rules_organization_idx
  on public.standby_working_time_rules (organization_id, effective_from, recorded_at);
create index standby_working_time_rules_recorded_by_fk_idx
  on public.standby_working_time_rules (recorded_by);

create trigger guard_event_ledger_history before update or delete on public.standby_working_time_rules
  for each row execute function app_private.guard_event_ledger_history();

-- 2. Existing organizations keep what they count today, written before the
-- guard below: these rows predate the rule and reach no closed period's result.
insert into public.standby_working_time_rules (
  organization_id, effective_from, counts_as_working_time, carried_over
)
select organization.id, date '1970-01-01', coalesce((
  -- The weight of standby away from the site in the default policy's version
  -- in force on today's Berlin date: above 0 its day view counts standby. A
  -- policy that starts later gives no weight yet, so standby counts, as today.
  select credit_rule.credit_percentage > 0
  from public.time_account_policies policy
  join public.time_account_policy_versions policy_version on policy_version.policy_id = policy.id
  join public.time_account_policy_credit_rules credit_rule
    on credit_rule.policy_version_id = policy_version.id
  where policy.organization_id = organization.id and policy.is_default and policy.retired_at is null
    and credit_rule.activity_kind = 'standby' and credit_rule.standby_context = 'remote'
    and policy_version.effective_from <= (now() at time zone 'Europe/Berlin')::date
  order by policy_version.effective_from desc, policy_version.version desc
  limit 1
), true), true
from public.organizations organization;

-- A switch applies to every day from its start: none may lie in a closed
-- period (WFP01 period_closed). The period-order lock first, as a close and a
-- reopen take it: a close of a month that has no period row yet waits for
-- this commit, and its fingerprint then includes the switch. Then the same
-- share locks as a write of recorded time.
create function app_private.refuse_standby_rule_in_closed_period()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.organization_id::text || ':p1-23-period-order', 0));
  perform app_private.assert_time_facts_period_open(new.organization_id, new.effective_from, 'infinity'::date);
  return new;
end;
$$;

revoke all on function app_private.refuse_standby_rule_in_closed_period()
  from public, anon, authenticated, service_role;

create trigger refuse_standby_rule_in_closed_period before insert on public.standby_working_time_rules
  for each row execute function app_private.refuse_standby_rule_in_closed_period();

-- Server-only: the day views read it through the cached organization
-- settings; the save function below is its only writer.
alter table public.standby_working_time_rules enable row level security;
revoke all on table public.standby_working_time_rules from public, anon, authenticated, service_role;
grant select on table public.standby_working_time_rules to service_role;

-- Whether standby without a call-out counts as working time on a Berlin date:
-- the switch with the latest start on or before it, the later recorded one on
-- the same start; none counts nothing (lib/time-tracking/standby-rule.ts).
create function app_private.standby_counts_on(p_organization_id uuid, p_local_date date)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce((
    select rule.counts_as_working_time
    from public.standby_working_time_rules rule
    where rule.organization_id = p_organization_id and rule.effective_from <= p_local_date
    order by rule.effective_from desc, rule.recorded_at desc, rule.id desc
    limit 1
  ), false);
$$;

revoke all on function app_private.standby_counts_on(uuid, date) from public, anon, authenticated, service_role;

-- Whether the database checks the Zeitkonto's standby credit on a Berlin
-- date: from the start of the organization's first Admin switch on, for every
-- organization. This is narrower than where the app credits standby by the
-- rule (zeitkontoFollowsStandbyRule in lib/time-tracking/standby-rule.ts): a
-- new organization follows the rule from its first day there, but before its
-- first switch the previous release, after an Instant Rollback, still
-- prepares its months by the policy's weights. Wherever this is true the app
-- follows the rule too; lib/time-tracking/standby-rule.property.test.ts and
-- supabase/tests/standby_working_time_rules.sql prove the two agree.
create function app_private.standby_credit_checked_on(p_organization_id uuid, p_local_date date)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (
    select 1 from public.standby_working_time_rules rule
    where rule.organization_id = p_organization_id and not rule.carried_over
      and rule.effective_from <= p_local_date
  );
$$;

revoke all on function app_private.standby_credit_checked_on(uuid, date)
  from public, anon, authenticated, service_role;

-- 3. An Admin switches the rule from a start date.
create function public.save_standby_working_time_rule(
  p_actor_id uuid,
  p_organization_id uuid,
  p_counts_as_working_time boolean,
  p_effective_from date,
  p_expected_rule_count integer
)
returns void
language plpgsql
-- Definer, as create_time_account_policy_version: the Admin check
-- (is_p1_23_org_admin) is an RLS helper service_role cannot run. Only
-- service_role executes this function, it checks the actor's role in the
-- organization itself, and its search_path is empty.
security definer
set search_path to ''
as $$
declare
  v_previous boolean;
begin
  if p_actor_id is null or p_organization_id is null or p_counts_as_working_time is null
    or p_effective_from is null or p_expected_rule_count is null
  then
    raise exception 'invalid_input';
  end if;

  -- One switch at a time per organization, so the count below and the value
  -- in force stay true until this one commits.
  perform pg_advisory_xact_lock(hashtextextended(p_organization_id::text || ':standby_rule', 0));
  if not app_private.is_p1_23_org_admin(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;
  if (
    select count(*) from public.standby_working_time_rules rule
    where rule.organization_id = p_organization_id
  ) <> p_expected_rule_count then
    raise exception 'settings_changed';
  end if;
  -- A bound under PostgREST's 1,000-row cap, so every reader gets the whole
  -- history in one read (lib/conventions/unpaged-reads.test.ts).
  if p_expected_rule_count >= 500 then
    raise exception 'standby_rule_history_full';
  end if;
  -- 1 January 1970 is the carried-over rows' start: a switch before it would
  -- lose to them from that day on, and the date itself stays theirs
  -- (lib/time-tracking/standby-rule.ts, STANDBY_RULE_CARRIED_OVER_FROM).
  if p_effective_from <= date '1970-01-01' then
    raise exception 'standby_rule_before_carried_over';
  end if;

  v_previous := app_private.standby_counts_on(p_organization_id, p_effective_from);
  if v_previous = p_counts_as_working_time then
    raise exception 'standby_rule_unchanged';
  end if;

  insert into public.standby_working_time_rules (
    organization_id, effective_from, counts_as_working_time, previous_counts_as_working_time, recorded_by
  ) values (
    p_organization_id, p_effective_from, p_counts_as_working_time, v_previous, p_actor_id
  );

  -- Open week views and member lists reload on this table's change. Every
  -- organization gets its row at creation; a missing row stays missing, since
  -- creating it would change the period fingerprint's holiday settings.
  update public.organization_settings settings
  set updated_at = now()
  where settings.organization_id = p_organization_id;
end;
$$;

revoke all on function public.save_standby_working_time_rule(uuid, uuid, boolean, date, integer)
  from public, anon, authenticated;
grant execute on function public.save_standby_working_time_rule(uuid, uuid, boolean, date, integer)
  to service_role;

-- 4. The period fingerprint: the body of
-- 20261202090000_record_apprentice_school_days.sql plus the switches that
-- reach the period (any with a start on or before its end).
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
  ), '{}'::jsonb))::text, 'sha256'), 'hex');
$$;

-- 5. From an organization's first Admin switch on, a stored daily result credits standby as the rule says.
create function app_private.refuse_standby_credit_against_the_rule()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if app_private.standby_credit_checked_on(new.organization_id, new.local_date)
    and new.credit_percentage is distinct from (
    case when new.standby_context = 'on_site'
      or app_private.standby_counts_on(new.organization_id, new.local_date)
    then 100 else 0 end
  ) then
    raise exception 'standby_credit_mismatch';
  end if;
  return new;
end;
$$;

revoke all on function app_private.refuse_standby_credit_against_the_rule()
  from public, anon, authenticated, service_role;

create trigger refuse_standby_credit_against_the_rule before insert on public.time_period_daily_results
  for each row when (new.activity_kind = 'standby')
  execute function app_private.refuse_standby_credit_against_the_rule();
