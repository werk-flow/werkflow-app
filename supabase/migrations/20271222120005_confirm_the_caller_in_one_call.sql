-- One call answers who is asking and which organizations they act in
-- (docs/technical/caller-identity.md, "Confirming the caller"). It only confirms:
-- null means "not confirmed", and the server then asks Supabase Auth.
--
-- PostgREST verified the token's signature before this runs. It accepts a
-- token up to 30 seconds after `exp` and any audience, so both are checked here.
--
-- Security definer: `authenticated` reads neither auth.users nor auth.sessions,
-- and an employee not their own employee_records row. No argument names a
-- person, so the function reads only the token's own.
--
-- The body stays a string. A BEGIN ATOMIC body would record a dependency on the
-- auth columns and block Supabase's own migrations; a string fails when it is
-- called, which the server logs.
create function app_private.confirmed_caller()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'user', jsonb_build_object(
      'id', account.id,
      'email', coalesce(account.email, '')
    ),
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
      where member.user_id = account.id
        and app_private.p1_24_has_effective_access(member.organization_id, account.id)
    ), '[]'::jsonb)
  )
  from (select nullif(current_setting('request.jwt.claims', true), '')::jsonb as claims) token
  join auth.users account on account.id = (token.claims ->> 'sub')::uuid
  join auth.sessions session
    on session.id = (token.claims ->> 'session_id')::uuid
   and session.user_id = account.id
  where token.claims ->> 'role' = 'authenticated'
    and token.claims -> 'aud' = '"authenticated"'::jsonb
    and to_timestamp((token.claims ->> 'exp')::double precision) > clock_timestamp()
    and coalesce(to_timestamp((token.claims ->> 'nbf')::double precision) <= clock_timestamp(), true)
    and coalesce(token.claims ->> 'client_id', '') = ''
    and not coalesce((token.claims ->> 'is_anonymous')::boolean, false)
    and session.oauth_client_id is null
    and coalesce(session.not_after > clock_timestamp(), true)
    and account.instance_id = '00000000-0000-0000-0000-000000000000'
    and account.deleted_at is null
    and coalesce(account.banned_until <= clock_timestamp(), true)
    and not account.is_anonymous;
$$;

-- What the Data API exposes. It adds no right of its own.
create function public.confirm_caller()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select app_private.confirmed_caller();
$$;

revoke all on function app_private.confirmed_caller() from public, anon, authenticated, service_role;
revoke all on function public.confirm_caller() from public, anon, authenticated, service_role;
grant execute on function app_private.confirmed_caller() to authenticated;
grant execute on function public.confirm_caller() to authenticated;
