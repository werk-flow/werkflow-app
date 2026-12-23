-- The memberships of whoever sends the request, so the server can ask for them
-- beside Supabase Auth's `getUser` instead of after it (getUserWithMemberships in
-- lib/data/cached.ts). It is no identity check: a signed-out session's token
-- still gets an answer. The server uses it only when `getUser` accepts the
-- caller and names `user_id`.
--
-- Security definer: an employee cannot read their own employee_records row. No
-- argument names a person, so the function reads only the token's own.
create function app_private.get_caller_memberships()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'user_id', caller.id,
    -- The rows of loadMembershipCandidates (lib/data/cached.ts), only where the
    -- person has effective access: RLS shows them no other organization either.
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object(
        'organization_id', member.organization_id,
        'role', member.role,
        'joined_at', member.joined_at,
        'organizations', jsonb_build_object(
          'id', organization.id,
          'name', organization.name,
          'unique_code', organization.unique_code,
          'employee_records', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', employee.id,
              'user_id', employee.user_id,
              'personnel_access_lifecycles', coalesce((
                select jsonb_agg(jsonb_build_object(
                  'state', lifecycle.state,
                  'scheduled_state', lifecycle.scheduled_state,
                  'scheduled_for', lifecycle.scheduled_for
                ))
                from public.personnel_access_lifecycles lifecycle
                where lifecycle.employee_record_id = employee.id
                  and lifecycle.organization_id = employee.organization_id
              ), '[]'::jsonb),
              'personnel_onboarding_requirements', coalesce((
                select jsonb_agg(jsonb_build_object('id', requirement.id))
                from public.personnel_onboarding_requirements requirement
                where requirement.employee_record_id = employee.id
                  and requirement.organization_id = employee.organization_id
                  and requirement.blocks_access
                  and requirement.state not in ('fulfilled', 'waived', 'cancelled')
              ), '[]'::jsonb)
            ))
            from public.employee_records employee
            where employee.organization_id = member.organization_id
              and employee.user_id = member.user_id
          ), '[]'::jsonb)
        )
      ) order by member.joined_at, member.organization_id)
      from public.organization_members member
      join public.organizations organization on organization.id = member.organization_id
      where member.user_id = caller.id
        and app_private.p1_24_has_effective_access(member.organization_id, caller.id)
    ), '[]'::jsonb)
  )
  from (select auth.uid() as id) caller
  where caller.id is not null;
$$;

-- What the Data API exposes. It adds no right of its own.
create function public.get_caller_memberships()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select app_private.get_caller_memberships();
$$;

revoke all on function app_private.get_caller_memberships() from public, anon, authenticated, service_role;
revoke all on function public.get_caller_memberships() from public, anon, authenticated, service_role;
grant execute on function app_private.get_caller_memberships() to authenticated;
grant execute on function public.get_caller_memberships() to authenticated;
