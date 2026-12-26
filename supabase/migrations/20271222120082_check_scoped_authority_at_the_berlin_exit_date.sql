-- The exit date is the first Berlin day without scoped authority.
-- A substitution may span it. Check both people at the start of the
-- requested window when saving, and again when they act.

create or replace function public.create_responsibility_delegation(
  p_organization_id uuid,
  p_responsibility public.organization_responsibility,
  p_delegator_employee_record_id uuid,
  p_substitute_employee_record_id uuid,
  p_valid_from date,
  p_valid_until date,
  p_note text,
  p_actor_id uuid
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  current_configuration_id uuid;
  new_delegation_id uuid;
  checked_at timestamptz;
  berlin_today date;
begin
  perform pg_advisory_xact_lock(
    hashtextextended(p_organization_id::text || ':' || p_responsibility::text, 0)
  );

  checked_at := clock_timestamp();
  berlin_today := (checked_at at time zone 'Europe/Berlin')::date;

  if p_actor_id is distinct from (
    select o.admin_id from public.organizations o where o.id = p_organization_id
  ) then
    raise exception 'responsibility_configuration_admin_only';
  end if;

  if p_valid_from < berlin_today or p_valid_until < p_valid_from then
    raise exception 'responsibility_delegation_invalid_dates';
  end if;

  select c.id into current_configuration_id
  from public.organization_responsibility_configurations c
  where c.organization_id = p_organization_id
    and c.responsibility = p_responsibility
    and c.effective_from <= checked_at
  order by c.effective_from desc, c.created_at desc, c.id desc
  limit 1;

  if not exists (
    select 1 from public.organization_responsibility_assignments assignment
    join public.employee_records delegator
      on delegator.id = assignment.employee_record_id
     and delegator.organization_id = p_organization_id
    where assignment.configuration_id = current_configuration_id
      and assignment.employee_record_id = p_delegator_employee_record_id
      and (delegator.exit_date is null or delegator.exit_date > p_valid_from)
  ) then
    raise exception 'responsibility_delegator_not_current_holder';
  end if;

  if not exists (
    select 1
    from public.employee_records employee
    join public.organization_members member
      on member.organization_id = employee.organization_id
     and member.user_id = employee.user_id
    where employee.id = p_substitute_employee_record_id
      and employee.organization_id = p_organization_id
      and (employee.exit_date is null or employee.exit_date > p_valid_from)
  ) then
    raise exception 'responsibility_substitute_not_active_member';
  end if;

  if p_delegator_employee_record_id = p_substitute_employee_record_id then
    raise exception 'responsibility_delegation_same_person';
  end if;

  if exists (
    select 1
    from public.organization_responsibility_delegations existing_delegation
    where existing_delegation.organization_id = p_organization_id
      and existing_delegation.responsibility = p_responsibility
      and existing_delegation.substitute_employee_record_id = p_substitute_employee_record_id
      and daterange(
        existing_delegation.valid_from,
        least(
          existing_delegation.valid_until + 1,
          coalesce(existing_delegation.revoked_from, existing_delegation.valid_until + 1)
        ),
        '[)'
      ) && daterange(p_valid_from, p_valid_until + 1, '[)')
  ) then
    raise exception 'responsibility_delegation_overlap';
  end if;

  insert into public.organization_responsibility_delegations (
    organization_id, responsibility, delegator_employee_record_id,
    substitute_employee_record_id, valid_from, valid_until, note, created_by
  )
  values (
    p_organization_id, p_responsibility, p_delegator_employee_record_id,
    p_substitute_employee_record_id, p_valid_from, p_valid_until,
    nullif(btrim(p_note), ''), p_actor_id
  )
  returning id into new_delegation_id;

  insert into public.organization_responsibility_events (
    organization_id, responsibility, event_type, delegation_id,
    primary_employee_record_id, related_employee_record_id, event_payload, created_by
  )
  values (
    p_organization_id,
    p_responsibility,
    'delegation_created',
    new_delegation_id,
    p_delegator_employee_record_id,
    p_substitute_employee_record_id,
    jsonb_build_object('valid_from', p_valid_from, 'valid_until', p_valid_until),
    p_actor_id
  );
  return new_delegation_id;
end;
$$;

create or replace function app_private.work_lead_scope(p_organization_id uuid, p_user_id uuid)
returns table (project_id uuid, job_id uuid)
language sql
stable
security definer
set search_path to ''
as $$
  with call_moment as (
    select clock_timestamp() as checked_at
  ), lead as (
    select work_lead.project_id, work_lead.job_id
    from public.work_leads work_lead
    join public.employee_records employee
      on employee.id = work_lead.employee_record_id
     and employee.organization_id = work_lead.organization_id
    join public.organization_members member
      on member.organization_id = employee.organization_id
     and member.user_id = employee.user_id
    cross join call_moment
    where work_lead.organization_id = p_organization_id
      and work_lead.ended_at is null
      and employee.user_id = p_user_id
      and (employee.exit_date is null
        or employee.exit_date > (call_moment.checked_at at time zone 'Europe/Berlin')::date)
      and app_private.p1_24_has_effective_access(p_organization_id, p_user_id, call_moment.checked_at)
  )
  select lead.project_id, null::uuid
  from lead
  where lead.project_id is not null
  union all
  select job.project_id, job.id
  from lead
  join public.jobs job on job.id = lead.job_id and job.organization_id = p_organization_id
  union all
  select job.project_id, job.id
  from lead
  join public.jobs job on job.project_id = lead.project_id and job.organization_id = p_organization_id
  where not exists (
    select 1 from public.work_leads own_lead
    where own_lead.job_id = job.id and own_lead.ended_at is null
  );
$$;

create or replace function public.name_work_lead(
  p_organization_id uuid,
  p_actor_id uuid,
  p_project_id uuid,
  p_job_id uuid,
  p_lead_user_id uuid,
  p_expected_lead_id uuid
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  checked_at timestamptz;
  v_record_id uuid;
  v_open public.work_leads%rowtype;
  v_lead_id uuid;
begin
  if not app_private.p1_24_is_manager(p_organization_id, p_actor_id) then
    raise exception 'work_lead_not_authorized';
  end if;
  -- The target's row lock orders concurrent calls on the same work.
  if num_nonnulls(p_project_id, p_job_id) <> 1 then raise exception 'work_lead_target_invalid'; end if;
  if p_project_id is not null then
    perform 1 from public.projects project
    where project.id = p_project_id and project.organization_id = p_organization_id
    for no key update;
  else
    perform 1 from public.jobs job
    where job.id = p_job_id and job.organization_id = p_organization_id
    for no key update;
  end if;
  if not found then raise exception 'work_lead_target_not_found'; end if;

  checked_at := clock_timestamp();
  select employee.id into v_record_id
  from public.employee_records employee
  join public.organization_members member
    on member.organization_id = employee.organization_id and member.user_id = employee.user_id
  where employee.organization_id = p_organization_id
    and employee.user_id = p_lead_user_id
    and (employee.exit_date is null
      or employee.exit_date > (checked_at at time zone 'Europe/Berlin')::date);
  if v_record_id is null
    or not app_private.p1_24_has_effective_access(p_organization_id, p_lead_user_id, checked_at) then
    raise exception 'work_lead_member_not_eligible';
  end if;

  select * into v_open from public.work_leads work_lead
  where work_lead.organization_id = p_organization_id
    and work_lead.ended_at is null
    and (work_lead.project_id = p_project_id or work_lead.job_id = p_job_id);
  if found and v_open.employee_record_id = v_record_id then
    return jsonb_build_object('leadId', v_open.id, 'changed', false);
  end if;
  if v_open.id is distinct from p_expected_lead_id then raise exception 'work_lead_changed'; end if;
  if v_open.id is not null then
    update public.work_leads set ended_at = now(), ended_by = p_actor_id where id = v_open.id;
  end if;

  insert into public.work_leads (organization_id, project_id, job_id, employee_record_id, started_by)
  values (p_organization_id, p_project_id, p_job_id, v_record_id, p_actor_id)
  returning id into v_lead_id;
  return jsonb_build_object('leadId', v_lead_id, 'changed', true);
end;
$$;

create or replace function app_private.work_artifact_actor_can_approve(
  p_organization_id uuid,
  p_actor_id uuid
)
returns boolean language sql stable security definer set search_path = '' as $$
  with call_moment as (
    select clock_timestamp() as called_at
  ), business_day as (
    select call_moment.called_at, (call_moment.called_at at time zone 'Europe/Berlin')::date as today
    from call_moment
  ), latest_configuration as (
    select configuration.id, configuration.mode
    from public.organization_responsibility_configurations configuration
    cross join call_moment
    where configuration.organization_id = p_organization_id
      and configuration.responsibility = 'work_artifact_approval'
      and configuration.effective_from <= call_moment.called_at
    order by configuration.effective_from desc, configuration.created_at desc, configuration.id desc
    limit 1
  ), active_member as not materialized (
    select member.user_id, member.role, employee.id as employee_record_id
    from public.organization_members member
    join public.employee_records employee
      on employee.organization_id = member.organization_id
     and employee.user_id = member.user_id
    cross join business_day
    where member.organization_id = p_organization_id
      and (employee.exit_date is null or employee.exit_date > business_day.today)
      and app_private.p1_24_has_effective_access(member.organization_id, member.user_id, business_day.called_at)
  ), holder as not materialized (
    select active_member.user_id, active_member.employee_record_id
    from active_member left join latest_configuration configuration on true
    where ((configuration.id is null or configuration.mode = 'role_default')
        and active_member.role in ('admin', 'buero'))
      or (configuration.mode = 'selected' and exists (
        select 1 from public.organization_responsibility_assignments assignment
        where assignment.configuration_id = configuration.id
          and assignment.employee_record_id = active_member.employee_record_id
      ))
  )
  select exists (select 1 from holder where holder.user_id = p_actor_id)
    or exists (
      select 1
      from public.organization_responsibility_delegations delegation
      join active_member substitute
        on substitute.employee_record_id = delegation.substitute_employee_record_id
       and substitute.user_id = p_actor_id
      join holder on holder.employee_record_id = delegation.delegator_employee_record_id
      cross join business_day
      where delegation.organization_id = p_organization_id
        and delegation.responsibility = 'work_artifact_approval'
        and delegation.valid_from <= business_day.today
        and delegation.valid_until >= business_day.today
        and (delegation.revoked_from is null or delegation.revoked_from > business_day.today)
    );
$$;

create or replace function app_private.is_p1_23_time_holder(
  p_organization_id uuid,
  p_actor_id uuid
)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  actor_employee_id uuid;
  actor_role public.org_role;
  latest_configuration_id uuid;
  checked_at constant timestamptz := clock_timestamp();
  business_date date := (checked_at at time zone 'Europe/Berlin')::date;
begin
  if not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id, checked_at) then
    return false;
  end if;

  select employee.id, member.role into actor_employee_id, actor_role
  from public.employee_records employee
  join public.organization_members member
    on member.organization_id = employee.organization_id and member.user_id = employee.user_id
  where employee.organization_id = p_organization_id and employee.user_id = p_actor_id
    and (employee.exit_date is null or employee.exit_date > business_date);
  if actor_employee_id is null then return false; end if;

  select configuration.id into latest_configuration_id
  from public.organization_responsibility_configurations configuration
  where configuration.organization_id = p_organization_id
    and configuration.responsibility = 'time_approval'
    and configuration.effective_from <= checked_at
  order by configuration.effective_from desc, configuration.created_at desc, configuration.id desc
  limit 1;

  if latest_configuration_id is null then
    return actor_role in ('admin', 'buero');
  end if;

  if exists (
    select 1 from public.organization_responsibility_assignments assignment
    where assignment.configuration_id = latest_configuration_id
      and assignment.employee_record_id = actor_employee_id
  ) then return true; end if;

  return exists (
    select 1
    from public.organization_responsibility_delegations delegation
    join public.organization_responsibility_assignments base_assignment
      on base_assignment.configuration_id = latest_configuration_id
     and base_assignment.employee_record_id = delegation.delegator_employee_record_id
    join public.employee_records delegator
      on delegator.id = delegation.delegator_employee_record_id
     and delegator.organization_id = p_organization_id
     and (delegator.exit_date is null or delegator.exit_date > business_date)
    where delegation.organization_id = p_organization_id
      and delegation.responsibility = 'time_approval'
      and delegation.substitute_employee_record_id = actor_employee_id
      and delegation.valid_from <= business_date and delegation.valid_until >= business_date
      and (delegation.revoked_from is null or delegation.revoked_from > business_date)
      and app_private.p1_24_has_effective_access(p_organization_id, delegator.user_id, checked_at)
  );
end;
$$;

create or replace function app_private.is_time_approval_holder(
  p_organization_id uuid,
  p_actor_id uuid,
  p_target_user_id uuid
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_actor_role public.org_role;
  v_target_role public.org_role;
  v_actor_employee_id uuid;
  v_latest_configuration_id uuid;
  v_direct boolean := false;
  v_role_source public.org_role;
  checked_at constant timestamptz := clock_timestamp();
  v_business_date date := (checked_at at time zone 'Europe/Berlin')::date;
begin
  if p_actor_id = p_target_user_id then return false; end if;
  if not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id, checked_at) then
    return false;
  end if;

  select role into v_actor_role
  from public.organization_members
  where organization_id = p_organization_id and user_id = p_actor_id;
  select role into v_target_role
  from public.organization_members
  where organization_id = p_organization_id and user_id = p_target_user_id;
  select id into v_actor_employee_id
  from public.employee_records
  where organization_id = p_organization_id and user_id = p_actor_id
    and (exit_date is null or exit_date > v_business_date);

  if v_actor_role is null or v_target_role is null or v_actor_employee_id is null then
    return false;
  end if;

  select id into v_latest_configuration_id
  from public.organization_responsibility_configurations
  where organization_id = p_organization_id
    and responsibility = 'time_approval'
    and effective_from <= checked_at
  order by effective_from desc, created_at desc, id desc
  limit 1;

  if v_latest_configuration_id is null then
    return v_actor_role = 'admin'
      or (v_actor_role = 'buero' and v_target_role = 'employee');
  end if;

  select assignment.source = 'direct', assignment.role_snapshot
    into v_direct, v_role_source
  from public.organization_responsibility_assignments assignment
  where assignment.configuration_id = v_latest_configuration_id
    and assignment.organization_id = p_organization_id
    and assignment.employee_record_id = v_actor_employee_id
  limit 1;

  if found then
    return v_direct or v_role_source = 'admin'
      or (v_role_source = 'buero' and v_target_role = 'employee');
  end if;

  select assignment.source = 'direct', assignment.role_snapshot
    into v_direct, v_role_source
  from public.organization_responsibility_delegations delegation
  join public.organization_responsibility_assignments assignment
    on assignment.organization_id = delegation.organization_id
   and assignment.configuration_id = v_latest_configuration_id
   and assignment.employee_record_id = delegation.delegator_employee_record_id
  join public.employee_records delegator
    on delegator.id = delegation.delegator_employee_record_id
   and delegator.organization_id = p_organization_id
   and (delegator.exit_date is null or delegator.exit_date > v_business_date)
  where delegation.organization_id = p_organization_id
    and delegation.responsibility = 'time_approval'
    and delegation.substitute_employee_record_id = v_actor_employee_id
    and delegation.valid_from <= v_business_date
    and delegation.valid_until >= v_business_date
    and (delegation.revoked_from is null or delegation.revoked_from > v_business_date)
    and app_private.p1_24_has_effective_access(p_organization_id, delegator.user_id, checked_at)
  order by delegation.valid_from desc, delegation.id
  limit 1;

  return found and (
    v_direct or v_role_source = 'admin'
    or (v_role_source = 'buero' and v_target_role = 'employee')
  );
end;
$$;

create or replace function app_private.p1_23_time_approval_source(
  p_organization_id uuid, p_actor_id uuid
)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  checked_at constant timestamptz := clock_timestamp();
  business_date date := (checked_at at time zone 'Europe/Berlin')::date;
  latest_configuration_id uuid;
  actor_record_id uuid;
  actor_source text;
begin
  -- A suspended or ended person holds nothing (security.md, "Revocation boundaries").
  if not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id, checked_at) then
    return null;
  end if;

  select employee.id into actor_record_id
  from public.employee_records employee
  join public.organization_members member
    on member.organization_id = employee.organization_id and member.user_id = employee.user_id
  where employee.organization_id = p_organization_id and employee.user_id = p_actor_id
    and (employee.exit_date is null or employee.exit_date > business_date);
  if actor_record_id is null then return null; end if;

  select configuration.id into latest_configuration_id
  from public.organization_responsibility_configurations configuration
  where configuration.organization_id = p_organization_id
    and configuration.responsibility = 'time_approval'
    and configuration.effective_from <= checked_at
  order by configuration.effective_from desc, configuration.created_at desc, configuration.id desc
  limit 1;

  -- The base source of every active member of the organization.
  with active_member as (
    select employee.id as record_id, member.user_id, member.role
    from public.employee_records employee
    join public.organization_members member
      on member.organization_id = employee.organization_id and member.user_id = employee.user_id
    where employee.organization_id = p_organization_id
      and (employee.exit_date is null or employee.exit_date > business_date)
  ),
  base_source as (
    select active_member.record_id, active_member.user_id,
      case
        when latest_configuration_id is null then
          case when active_member.role in ('admin', 'buero') then active_member.role::text end
        when assignment.source = 'direct' then 'direct'
        when assignment.source = 'role_default' then assignment.role_snapshot::text
      end as source
    from active_member
    left join public.organization_responsibility_assignments assignment
      on assignment.configuration_id = latest_configuration_id
     and assignment.employee_record_id = active_member.record_id
  ),
  own_source as (
    select base_source.source from base_source
    where base_source.record_id = actor_record_id and base_source.source is not null
  ),
  inherited_source as (
    select base_source.source
    from public.organization_responsibility_delegations delegation
    join base_source
      on base_source.record_id = delegation.delegator_employee_record_id
     and base_source.source is not null
    where delegation.organization_id = p_organization_id
      and delegation.responsibility = 'time_approval'
      and delegation.substitute_employee_record_id = actor_record_id
      and delegation.valid_from <= business_date and delegation.valid_until >= business_date
      and (delegation.revoked_from is null or delegation.revoked_from > business_date)
      and app_private.p1_24_has_effective_access(p_organization_id, base_source.user_id, checked_at)
    order by delegation.valid_from desc, delegation.valid_until asc, delegation.id asc
    limit 1
  )
  select coalesce((select source from own_source), (select source from inherited_source))
  into actor_source;
  return actor_source;
end;
$$;
