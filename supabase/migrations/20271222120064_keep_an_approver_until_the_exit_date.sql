-- A planned exit date took the approval of Arbeitsnachweise from its person at
-- once, and from the substitute of a default holder. The app and
-- app_private.p1_23_time_approval_source count a person until their exit date.
--
-- An exit date after today's business date in Berlin now still counts, the exit
-- date itself does not. The substitute of a named holder loses the approval with
-- that holder's exit, as in the app. The function asks the effective access of
-- the actor and of the delegator itself. One clock_timestamp() gives the day and
-- the moment of that access: a suspension that falls due while the caller waits
-- for a lock counts.
--
-- Expand-only: signature, owner and grants stay. The previous release hides the
-- review from a person with a planned exit, as before.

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
