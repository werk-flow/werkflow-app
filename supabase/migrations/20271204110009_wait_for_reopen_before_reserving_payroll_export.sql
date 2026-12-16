-- A payroll export could be reserved for a month that is open again.
--
-- reserve_payroll_export read the period's state without a lock. While a
-- reopen of the month had not committed, the read still saw 'closed'. The
-- insert then waited for the reopen on its foreign key, and went through: a
-- payroll file of a month whose hours can change again.
--
-- The read now locks the period row FOR SHARE, which conflicts with the FOR
-- UPDATE of reopen_time_period and close_time_period. The reservation locks no
-- other period and no account, and neither function locks a payroll export, so
-- the lock adds no cycle. Not FOR UPDATE: two first exports at the same moment
-- still meet the unique version of their close, which lets only one through.
--
-- Everything else in the function stays as in
-- 20271003130001_pay_a_standby_allowance_through_the_payroll_export.sql;
-- CREATE OR REPLACE keeps its grants.

create or replace function public.reserve_payroll_export(
  p_actor_id uuid,
  p_organization_id uuid,
  p_period_id uuid,
  p_mapping_version_id uuid,
  p_generator_version text,
  p_content_fingerprint text,
  p_supersedes_export_id uuid,
  p_operation_id uuid,
  p_request_hash text
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare period_record public.time_periods%rowtype; export_id uuid; next_version integer;
begin
  if not app_private.is_p1_23_org_manager(p_organization_id, p_actor_id) then raise exception 'forbidden'; end if;
  select id into export_id from public.payroll_exports where organization_id = p_organization_id and operation_id = p_operation_id;
  if found then
    if not exists (select 1 from public.payroll_exports where id = export_id and request_hash = p_request_hash)
      then raise exception 'operation_id_conflict'; end if;
    return export_id;
  end if;
  -- FOR SHARE waits for a reopen that has not committed and then rereads the
  -- state, and it holds a later reopen back until this reservation commits.
  select * into period_record from public.time_periods where id = p_period_id and organization_id = p_organization_id
  for share;
  if not found or period_record.state <> 'closed' then raise exception 'period_not_closed'; end if;
  if not exists (select 1 from public.payroll_mapping_versions where id = p_mapping_version_id and organization_id = p_organization_id)
    then raise exception 'mapping_not_found'; end if;
  if exists (
    select 1 from public.time_period_employee_results result
    where result.calculation_id = period_record.current_calculation_id and not exists (
      select 1 from public.payroll_employee_mappings mapping
      where mapping.mapping_version_id = p_mapping_version_id and mapping.employee_record_id = result.employee_record_id
    )
  ) then raise exception 'missing_employee_mapping'; end if;
  if exists (
    select required.value_kind, required.activity_kind
    from (
      select value_kind, null::public.time_segment_kind as activity_kind
      from unnest(enum_range(null::public.payroll_mapping_value_kind)) value_kind
      where value_kind::text not in ('credited_activity', 'standby_allowance')
      union all
      select 'credited_activity'::public.payroll_mapping_value_kind, activity_kind
      from unnest(enum_range(null::public.time_segment_kind)) activity_kind
    ) required
    where not exists (
      select 1 from public.payroll_code_mappings mapping
      where mapping.mapping_version_id = p_mapping_version_id
        and mapping.value_kind = required.value_kind
        and mapping.activity_kind is not distinct from required.activity_kind
    )
  ) then raise exception 'missing_code_mapping'; end if;
  -- 5. The previous release's generator writes no Pauschale: refused for a
  -- period an enabled Pauschale reaches, so it never publishes an export
  -- without money the period owes. A rule reaches the period when it starts
  -- on or before its end and no later rule replaces it by its first day in
  -- the period, the later of its start and the period's.
  if p_generator_version = 'p1-23-v1' and exists (
    select 1 from public.standby_allowance_rules rule
    where rule.organization_id = p_organization_id
      and rule.amount_cents is not null
      and rule.effective_from <= period_record.period_end_date
      and not exists (
        select 1 from public.standby_allowance_rules later
        where later.organization_id = p_organization_id
          and later.effective_from <= greatest(rule.effective_from, period_record.period_start_date)
          and (later.effective_from, later.recorded_at, later.id) > (rule.effective_from, rule.recorded_at, rule.id)
      )
  ) then raise exception 'export_generator_outdated'; end if;

  with abandoned as (
    update public.payroll_exports abandoned_export
    set state = 'failed', failure_reason = 'generation_abandoned', updated_at = now()
    where abandoned_export.organization_id = p_organization_id
      and abandoned_export.period_id = p_period_id
      and abandoned_export.state in ('requested', 'generating')
      and abandoned_export.updated_at < now() - interval '15 minutes'
    returning abandoned_export.id
  )
  insert into public.payroll_export_events (organization_id, export_id, event_type, operation_id, actor_id,
    event_payload)
  select p_organization_id, abandoned.id, 'failed', gen_random_uuid(), p_actor_id,
    jsonb_build_object('failure_reason', 'generation_abandoned')
  from abandoned;

  select coalesce(max(version), 0) + 1 into next_version from public.payroll_exports
    where close_version_id = period_record.current_close_version_id;
  export_id := gen_random_uuid();
  insert into public.payroll_exports (
    id, organization_id, period_id, close_version_id, mapping_version_id,
    operation_id, request_hash, version, state, generator_version,
    content_fingerprint, supersedes_export_id, requested_by
  ) values (export_id, p_organization_id, p_period_id, period_record.current_close_version_id,
    p_mapping_version_id, p_operation_id, p_request_hash, next_version, 'generating',
    p_generator_version, p_content_fingerprint, p_supersedes_export_id, p_actor_id);
  insert into public.payroll_export_events (organization_id, export_id, event_type, operation_id, actor_id)
    values (p_organization_id, export_id, 'generating', gen_random_uuid(), p_actor_id);
  return export_id;
end;
$$;
