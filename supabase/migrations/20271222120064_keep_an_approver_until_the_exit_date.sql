-- A planned exit date took the approval from its person before that date.
--
-- 1. work_artifact_actor_can_approve refused the person at once, and the
--    substitute of a default holder.
-- 2. Each change of an Admin or Büro membership stores the default holders of
--    every responsibility anew, and the list left out everybody with an exit
--    date. They and their substitutes lost each approval that reads the list,
--    also after the office took the exit date back.
--
-- An exit date after today's business date in Berlin now still counts, the exit
-- date itself does not. The stored list says who has the role
-- (append_role_default_responsibility_snapshot, apply_responsibility_configuration)
-- and each reader asks whether the person is still employed. A list still needs
-- one person without an exit date. is_time_approval_holder and
-- is_p1_23_time_holder now ask it of the actor and of the delegator, with and
-- without a stored list, as p1_23_time_approval_source and the app do.
--
-- In work_artifact_actor_can_approve the substitute of a named holder loses the
-- approval with that holder's exit, as in the app. The function asks the
-- effective access of the actor and of the delegator itself. One
-- clock_timestamp() gives the day and the moment of that access: a suspension
-- that falls due while the caller waits for a lock counts.
--
-- Expand-only: signatures, owners and grants stay. The previous release hides
-- the review from a person with a planned exit, as before. No backfill: the next
-- change of an Admin or Büro membership stores a complete list.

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
    where configuration.organization_id = p_organization_id
      and configuration.responsibility = 'work_artifact_approval'
      and configuration.effective_from <= now()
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

create or replace function app_private.append_role_default_responsibility_snapshot(
  p_organization_id uuid,
  p_responsibility public.organization_responsibility,
  p_actor_id uuid,
  p_reason text
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  new_configuration_id uuid;
begin
  insert into public.organization_responsibility_configurations (
    organization_id, responsibility, mode, effective_from, created_by
  )
  values (
    p_organization_id, p_responsibility, 'role_default', clock_timestamp(), p_actor_id
  )
  returning id into new_configuration_id;

  insert into public.organization_responsibility_assignments (
    organization_id, configuration_id, employee_record_id, source, role_snapshot
  )
  select
    member.organization_id, new_configuration_id, employee.id, 'role_default', member.role
  from public.organization_members member
  join public.employee_records employee
    on employee.organization_id = member.organization_id
   and employee.user_id = member.user_id
  where member.organization_id = p_organization_id
    and member.role in ('admin', 'buero');

  if not exists (
    select 1 from public.organization_responsibility_assignments assignment
    join public.employee_records employee on employee.id = assignment.employee_record_id
    where assignment.configuration_id = new_configuration_id
      and employee.exit_date is null
  ) then
    raise exception 'responsibility_requires_active_holder';
  end if;

  insert into public.organization_responsibility_events (
    organization_id, responsibility, event_type, configuration_id, event_payload, created_by
  )
  values (
    p_organization_id,
    p_responsibility,
    'configuration_changed',
    new_configuration_id,
    jsonb_build_object('mode', 'role_default', 'reason', p_reason),
    p_actor_id
  );
  return new_configuration_id;
end;
$$;

create or replace function public.apply_responsibility_configuration(
  p_organization_id uuid,
  p_responsibility public.organization_responsibility,
  p_mode public.responsibility_configuration_mode,
  p_employee_record_ids uuid[],
  p_actor_id uuid,
  p_expected_configuration_id uuid
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  current_configuration_id uuid;
  new_configuration_id uuid;
  holder_id uuid;
begin
  perform pg_advisory_xact_lock(
    hashtextextended(p_organization_id::text || ':responsibility-holders', 0)
  );
  perform pg_advisory_xact_lock(
    hashtextextended(p_organization_id::text || ':' || p_responsibility::text, 0)
  );

  if p_actor_id is distinct from (
    select o.admin_id from public.organizations o where o.id = p_organization_id
  ) then
    raise exception 'responsibility_configuration_admin_only';
  end if;

  select c.id into current_configuration_id
  from public.organization_responsibility_configurations c
  where c.organization_id = p_organization_id
    and c.responsibility = p_responsibility
    and c.effective_from <= clock_timestamp()
  order by c.effective_from desc, c.created_at desc, c.id desc
  limit 1;

  if current_configuration_id is distinct from p_expected_configuration_id then
    raise exception 'responsibility_configuration_changed';
  end if;

  if p_mode = 'selected'
     and coalesce(array_length(p_employee_record_ids, 1), 0) = 0 then
    raise exception 'responsibility_requires_active_holder';
  end if;

  if p_mode = 'selected' and exists (
    select 1
    from unnest(p_employee_record_ids) requested(employee_record_id)
    where not exists (
      select 1
      from public.employee_records employee
      join public.organization_members member
        on member.organization_id = employee.organization_id
       and member.user_id = employee.user_id
      where employee.id = requested.employee_record_id
        and employee.organization_id = p_organization_id
        and employee.exit_date is null
    )
  ) then
    raise exception 'responsibility_holder_not_active_member';
  end if;

  insert into public.organization_responsibility_configurations (
    organization_id, responsibility, mode, effective_from, created_by
  )
  values (
    p_organization_id, p_responsibility, p_mode, clock_timestamp(), p_actor_id
  )
  returning id into new_configuration_id;

  if p_mode = 'role_default' then
    insert into public.organization_responsibility_assignments (
      organization_id, configuration_id, employee_record_id, source, role_snapshot
    )
    select
      member.organization_id, new_configuration_id, employee.id, 'role_default', member.role
    from public.organization_members member
    join public.employee_records employee
      on employee.organization_id = member.organization_id
     and employee.user_id = member.user_id
    where member.organization_id = p_organization_id
      and member.role in ('admin', 'buero');
  else
    foreach holder_id in array p_employee_record_ids
    loop
      insert into public.organization_responsibility_assignments (
        organization_id, configuration_id, employee_record_id, source
      )
      values (
        p_organization_id, new_configuration_id, holder_id, 'direct'
      )
      on conflict (configuration_id, employee_record_id) do nothing;
    end loop;
  end if;

  if not exists (
    select 1 from public.organization_responsibility_assignments assignment
    join public.employee_records employee on employee.id = assignment.employee_record_id
    where assignment.configuration_id = new_configuration_id
      and employee.exit_date is null
  ) then
    raise exception 'responsibility_requires_active_holder';
  end if;

  insert into public.organization_responsibility_events (
    organization_id, responsibility, event_type, configuration_id, event_payload, created_by
  )
  values (
    p_organization_id,
    p_responsibility,
    'configuration_changed',
    new_configuration_id,
    jsonb_build_object('mode', p_mode, 'holder_employee_record_ids', to_jsonb(p_employee_record_ids)),
    p_actor_id
  );
  return new_configuration_id;
end;
$$;

create or replace function app_private.is_p1_23_time_holder(
  p_organization_id uuid,
  p_actor_id uuid
)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  actor_employee_id uuid;
  latest_configuration_id uuid;
  business_date date := (clock_timestamp() at time zone 'Europe/Berlin')::date;
begin
  if not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id) then
    return false;
  end if;

  select employee.id into actor_employee_id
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
    and configuration.effective_from <= current_timestamp
  order by configuration.effective_from desc, configuration.created_at desc, configuration.id desc
  limit 1;

  if latest_configuration_id is null then
    return app_private.is_p1_23_org_manager(p_organization_id, p_actor_id);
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
     and (delegator.exit_date is null or delegator.exit_date > business_date)
    where delegation.organization_id = p_organization_id
      and delegation.responsibility = 'time_approval'
      and delegation.substitute_employee_record_id = actor_employee_id
      and delegation.valid_from <= business_date and delegation.valid_until >= business_date
      and (delegation.revoked_from is null or delegation.revoked_from > business_date)
      and app_private.employee_record_has_effective_access(delegation.delegator_employee_record_id)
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
  v_business_date date := (clock_timestamp() at time zone 'Europe/Berlin')::date;
begin
  if p_actor_id = p_target_user_id then return false; end if;
  if not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id) then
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
    and effective_from <= clock_timestamp()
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
   and (delegator.exit_date is null or delegator.exit_date > v_business_date)
  where delegation.organization_id = p_organization_id
    and delegation.responsibility = 'time_approval'
    and delegation.substitute_employee_record_id = v_actor_employee_id
    and delegation.valid_from <= v_business_date
    and delegation.valid_until >= v_business_date
    and (delegation.revoked_from is null or delegation.revoked_from > v_business_date)
    and app_private.employee_record_has_effective_access(delegation.delegator_employee_record_id)
  order by delegation.valid_from desc, delegation.id
  limit 1;

  return found and (
    v_direct or v_role_source = 'admin'
    or (v_role_source = 'buero' and v_target_role = 'employee')
  );
end;
$$;
