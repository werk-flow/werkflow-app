-- A subject holds a record according to its current login and effective
-- access. Both are stable within this read, even across a year of requests.
create or replace function public.list_time_correction_history_page(
  p_organization_id uuid,
  p_caller_user_id uuid,
  p_visibility text,
  p_page integer default 1,
  p_page_size integer default 50
) returns jsonb language sql stable security invoker set search_path = '' as $$
  with candidates as materialized (
    select * from (
      select id, created_at, subject_employee_record_id, subject_user_id,
        requested_by = p_caller_user_id or subject_user_id = p_caller_user_id as own
      from public.time_correction_requests
      where organization_id = p_organization_id
    ) request
    where p_visibility in ('own', 'own_and_employee_subjects', 'own_and_member_subjects')
      and (p_visibility <> 'own' or request.own)
  ), held as materialized (
    -- Keep the check in the projection. A WHERE clause can be pushed
    -- below DISTINCT and run once per request again.
    select pairs.*, app_private.is_p1_23_employee_record_actor(
      p_organization_id, pairs.subject_employee_record_id, pairs.subject_user_id
    ) as has_access
    from (
      select distinct subject_employee_record_id, subject_user_id from candidates where own
    ) pairs
  ), visible as materialized (
    select request.id, request.created_at
    from candidates request
    where (request.own and exists (
      select 1 from held
      where held.has_access
        and held.subject_employee_record_id is not distinct from request.subject_employee_record_id
        and held.subject_user_id is not distinct from request.subject_user_id
    )) or (
      -- A delegate can see another member's request even if that member
      -- no longer holds the record. A former member has no role to cover.
      p_visibility in ('own_and_employee_subjects', 'own_and_member_subjects')
      and request.subject_user_id <> p_caller_user_id
      and exists (
        select 1 from public.organization_members member
        where member.organization_id = p_organization_id
          and member.user_id = request.subject_user_id
          and (p_visibility = 'own_and_member_subjects' or member.role = 'employee')
      )
    )

    union all
    select request.id, request.created_at
    from public.time_correction_requests request
    where request.organization_id = p_organization_id
      and p_visibility = 'all'
      and (request.subject_user_id <> p_caller_user_id or app_private.is_p1_23_employee_record_actor(
        request.organization_id, request.subject_employee_record_id, request.subject_user_id
      ))
  ), page as (
    select * from visible
    order by created_at desc, id
    limit least(greatest(coalesce(p_page_size, 50), 1), 100)
    offset (greatest(coalesce(p_page, 1), 1)::bigint - 1) * least(greatest(coalesce(p_page_size, 50), 1), 100)
  ) select jsonb_build_object(
    'total', (select count(*) from visible),
    'ids', coalesce((select jsonb_agg(page.id order by page.created_at desc, page.id) from page), '[]')
  );
$$;
revoke all on function public.list_time_correction_history_page(uuid, uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.list_time_correction_history_page(uuid, uuid, text, integer, integer) to service_role;
