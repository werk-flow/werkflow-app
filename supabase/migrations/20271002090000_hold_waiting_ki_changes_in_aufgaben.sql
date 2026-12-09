-- WerkFlow KI's changes that wait for their author join that person's Aufgaben
-- (werk-flow/werkflow-planning#536, part 2): the office's pending sets and the
-- caller's own open approvals come back in one call, so Aufgaben make no
-- further backend request (lab.office.cold-start).

-- A person's waiting approvals by expiry: the read seeks past the ones that
-- expired unanswered and never touches the decided ones.
create index ai_approvals_waiting_idx on public.ai_approvals (organization_id, user_id, status, expires_at);

-- The office's pending Aufgaben sets (public.read_manager_attention_sets) and
-- the caller's own approvals that wait and have not expired, soonest expiry
-- first, while WerkFlow KI is switched on: only then can the card be decided.
-- Each set holds at most p_limit + 1 rows; one more is an overflow.
create function public.read_office_attention_sets(p_organization_id uuid, p_user_id uuid, p_limit integer)
returns jsonb
language sql
stable
security invoker
set search_path to ''
as $$
  select public.read_manager_attention_sets(p_organization_id, p_limit) || pg_catalog.jsonb_build_object(
    'ai_approvals', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(pending) order by pending.expires_at, pending.id)
      from (
        select approval.id, approval.thread_id, approval.expires_at,
          item.body -> 'approval' ->> 'title' as title
        from public.ai_approvals approval
        join public.ai_thread_items item
          on item.thread_id = approval.thread_id and item.organization_id = p_organization_id
          and item.idempotency_key = approval.item_key
        where approval.organization_id = p_organization_id
          and approval.user_id = p_user_id
          and approval.status = 'pending'
          and approval.expires_at > now()
          and exists (
            select from public.ai_organization_settings setting
            where setting.organization_id = p_organization_id and setting.enabled
          )
        order by approval.expires_at, approval.id
        limit p_limit + 1
      ) pending
    ), '[]'::jsonb)
  );
$$;
revoke all on function public.read_office_attention_sets(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.read_office_attention_sets(uuid, uuid, integer) to service_role;

-- How many entries of a thread lie from p_from up to p_before, at most
-- p_max_rows + 1, and their bytes as the window counts them (lib/ai/thread-reads.ts):
-- a message's text, nothing for a file, a row's whole body. The chat's window
-- measures a reach back to a waiting card before it reads the entries, so no
-- body it would discard leaves the database. Only the service calls it, for a
-- thread it read as the caller's.
create function public.measure_ai_thread_span(
  p_organization_id uuid, p_thread_id uuid, p_from bigint, p_before bigint, p_max_rows integer
)
returns jsonb
language sql
stable
security invoker
set search_path to ''
as $$
  select pg_catalog.jsonb_build_object(
    'rows', pg_catalog.count(*),
    'bytes', coalesce(pg_catalog.sum(case
      when span.kind in ('user_message', 'assistant_message')
        then pg_catalog.octet_length(coalesce(span.body ->> 'text', ''))
      when span.kind = 'file' then 0
      else pg_catalog.octet_length(span.body::text)
    end), 0)
  )
  from (
    select item.kind, item.body
    from public.ai_thread_items item
    where item.organization_id = p_organization_id and item.thread_id = p_thread_id
      and item.sequence >= p_from and item.sequence < p_before
    order by item.sequence
    limit p_max_rows + 1
  ) span;
$$;
revoke all on function public.measure_ai_thread_span(uuid, uuid, bigint, bigint, integer) from public, anon, authenticated;
grant execute on function public.measure_ai_thread_span(uuid, uuid, bigint, bigint, integer) to service_role;
