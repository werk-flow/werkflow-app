create or replace function app_private.work_handover_actor_can_review(
  p_organization_id uuid,
  p_actor_id uuid
)
returns boolean language sql stable security definer set search_path = '' as $$
  with call_moment as (
    select clock_timestamp() as called_at
  ), business_day as (
    select called_at, (called_at at time zone 'Europe/Berlin')::date as today
    from call_moment
  ), latest_configuration as (
    select configuration.id, configuration.mode
    from public.organization_responsibility_configurations configuration
    cross join call_moment
    where configuration.organization_id = p_organization_id
      and configuration.responsibility = 'work_handover_review'
      and configuration.effective_from <= call_moment.called_at
    order by configuration.effective_from desc, configuration.created_at desc,
      configuration.id desc
    limit 1
  ), actor as (
    select member.role, employee.id as employee_record_id
    from public.organization_members member
    cross join business_day
    left join public.employee_records employee
      on employee.organization_id = member.organization_id
     and employee.user_id = member.user_id
     and (employee.exit_date is null or employee.exit_date > business_day.today)
    where member.organization_id = p_organization_id
      and member.user_id = p_actor_id
      and app_private.p1_24_has_effective_access(member.organization_id, member.user_id, business_day.called_at)
  ), directly_authorized as (
    select actor.employee_record_id
    from actor left join latest_configuration configuration on true
    where (
      (configuration.id is null or configuration.mode = 'role_default')
        and actor.role in ('admin', 'buero')
    ) or (
      configuration.mode = 'selected'
      and actor.employee_record_id is not null
      and exists (
        select 1 from public.organization_responsibility_assignments assignment
        where assignment.configuration_id = configuration.id
          and assignment.employee_record_id = actor.employee_record_id
      )
    )
  ), delegated_authorized as (
    select delegation.substitute_employee_record_id
    from public.organization_responsibility_delegations delegation
    join actor on actor.employee_record_id = delegation.substitute_employee_record_id
    join public.employee_records delegator
      on delegator.id = delegation.delegator_employee_record_id
     and delegator.organization_id = delegation.organization_id
    join public.organization_members member
      on member.organization_id = delegator.organization_id
     and member.user_id = delegator.user_id
    cross join business_day
    left join latest_configuration configuration on true
    where delegation.organization_id = p_organization_id
      and delegation.responsibility = 'work_handover_review'
      and delegation.valid_from <= business_day.today
      and delegation.valid_until >= business_day.today
      and (delegation.revoked_from is null or delegation.revoked_from > business_day.today)
      and (delegator.exit_date is null or delegator.exit_date > business_day.today)
      and app_private.p1_24_has_effective_access(member.organization_id, member.user_id, business_day.called_at)
      and (
        ((configuration.id is null or configuration.mode = 'role_default')
          and member.role in ('admin', 'buero'))
        or (configuration.mode = 'selected' and exists (
          select 1 from public.organization_responsibility_assignments assignment
          where assignment.configuration_id = configuration.id
            and assignment.employee_record_id = delegation.delegator_employee_record_id
        ))
      )
  )
  select exists (select 1 from directly_authorized)
    or exists (select 1 from delegated_authorized);
$$;
