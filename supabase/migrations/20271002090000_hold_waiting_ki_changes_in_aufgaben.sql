-- WerkFlow KI's changes that wait for their author join that person's Aufgaben
-- (werk-flow/werkflow-planning#536, part 2): the office's pending sets and the
-- caller's own open approvals come back in one call, so Aufgaben make no
-- further backend request (lab.office.cold-start).
-- The office's pending Aufgaben sets (public.read_manager_attention_sets) and
-- the caller's own pending WerkFlow KI approvals, in one call: the approvals
-- join Aufgaben without another backend request. Each set holds at most
-- p_limit + 1 rows; one more is an overflow.
create function public.read_office_attention_sets(p_organization_id uuid, p_user_id uuid, p_limit integer)
returns jsonb
language sql
stable
security invoker
set search_path to ''
as $$
  select public.read_manager_attention_sets(p_organization_id, p_limit) || pg_catalog.jsonb_build_object(
    'ai_approvals', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(pending) order by pending.created_at, pending.id)
      from (
        select approval.id, approval.thread_id, approval.created_at, approval.expires_at,
          item.body -> 'approval' ->> 'title' as title
        from public.ai_approvals approval
        join public.ai_thread_items item
          on item.thread_id = approval.thread_id and item.organization_id = p_organization_id
          and item.idempotency_key = approval.item_key
        where approval.organization_id = p_organization_id
          and approval.user_id = p_user_id
          and approval.status = 'pending'
          and approval.expires_at > now()
        order by approval.created_at, approval.id
        limit p_limit + 1
      ) pending
    ), '[]'::jsonb)
  );
$$;
revoke all on function public.read_office_attention_sets(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.read_office_attention_sets(uuid, uuid, integer) to service_role;
