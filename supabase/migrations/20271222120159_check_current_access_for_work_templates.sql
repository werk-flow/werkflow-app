-- Check office access at statement time (werk-flow/werkflow-planning#1574).
-- The callers check before locking the template, instruction, job or project.
-- apply_work_template takes the target advisory lock first on a fresh write.
--
-- Job and project creation reach this helper from SECURITY DEFINER functions.
-- Their volatile private steps must be owner-only, while the template RPCs run
-- as service_role and need execute here. Keep this check stable and lock-free.
-- A suspension after the check can still commit before the write.
create or replace function app_private.assert_work_template_manager(
  p_organization_id uuid,
  p_actor_id uuid
)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_actor_id is null or not exists (
    select 1
    from public.organization_members member
    where member.organization_id = p_organization_id
      and member.user_id = p_actor_id
      and member.role in ('admin', 'buero')
      and app_private.p1_24_has_effective_access(member.organization_id, member.user_id, statement_timestamp())
  ) then
    raise exception 'work_template_not_authorized';
  end if;
end;
$$;
