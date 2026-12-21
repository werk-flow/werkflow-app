-- A new message in a WerkFlow KI thread declines the card that still waits
-- there (werk-flow/werkflow-planning#862, c2): the card no longer stands in for
-- the composer, so the person may write past it, and writing past it means no.
--
-- start_ai_turn_declining_cards starts the turn exactly as
-- start_ai_turn_with_files does, and only when that turn started, in the same
-- transaction and under the thread lock it took, denies each of the person's
-- waiting changes in the thread through close_ai_approval. A refused turn (the
-- switch, the budget, a run still open, a replayed command) declines nothing,
-- so the card keeps waiting. A change whose card already ran a change stays as
-- it is, as a card ends one way. It answers the thread rows it denied as they
-- read after the decline, so the route sends them to the open tabs without a
-- read that could fail after the decline committed. The previous build keeps
-- calling start_ai_turn_with_files, which stays unchanged.
create function public.start_ai_turn_declining_cards(
  p_organization_id uuid,
  p_user_id uuid,
  p_thread_id uuid,
  p_title text,
  p_command_id text,
  p_text text,
  p_reserve_micro_usd bigint,
  p_file_ids uuid[],
  p_max_files integer,
  p_max_bytes bigint
)
returns table (
  verdict text,
  run_id uuid,
  user_item_id uuid,
  user_item_sequence bigint,
  answer_item_id uuid,
  answer_item_sequence bigint,
  files jsonb,
  declined jsonb
)
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  v_started record;
  v_approval public.ai_approvals;
  v_keys text[] := '{}';
  v_declined jsonb;
begin
  select * into v_started from public.start_ai_turn_with_files(p_organization_id, p_user_id, p_thread_id,
    p_title, p_command_id, p_text, p_reserve_micro_usd, p_file_ids, p_max_files, p_max_bytes);
  if v_started.verdict = 'started' then
    -- The thread is locked since the start; close_ai_approval takes the same lock and each change's row.
    for v_approval in
      select * from public.ai_approvals approval
      where approval.organization_id = p_organization_id and approval.thread_id = p_thread_id
        and approval.user_id = p_user_id and approval.status = 'pending'
      order by approval.id
    loop
      continue when app_private.ai_card_has(v_approval, 'executed');
      perform app_private.close_ai_approval(p_organization_id, p_user_id, v_approval.id, 'denied');
      v_keys := v_keys || v_approval.item_key;
    end loop;
  end if;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('idempotency_key', item.idempotency_key,
      'sequence', item.sequence, 'kind', item.kind, 'status', item.status, 'body', item.body)
      order by item.sequence), '[]')
    into v_declined
    from public.ai_thread_items item
    where item.thread_id = p_thread_id and item.idempotency_key = any(v_keys);
  return query select v_started.verdict, v_started.run_id, v_started.user_item_id, v_started.user_item_sequence,
    v_started.answer_item_id, v_started.answer_item_sequence, v_started.files, v_declined;
end;
$$;
revoke all on function public.start_ai_turn_declining_cards(uuid, uuid, uuid, text, text, text, bigint, uuid[],
  integer, bigint) from public, anon, authenticated;
grant execute on function public.start_ai_turn_declining_cards(uuid, uuid, uuid, text, text, text, bigint, uuid[],
  integer, bigint) to service_role;

-- The office's waiting WerkFlow KI changes in Aufgaben (read_office_attention_sets) read in proportion
-- to what waits, whatever statistics the planner holds (supabase/tests/hot_read_volume.sql). Two plans
-- read an organization's history instead. Right after a vacuum, the small partial
-- ai_approvals_pending_idx on created_at wins over ai_approvals_waiting_idx and filters expires_at after
-- reading every waiting change of the caller. The partial index below is as small, bounds expires_at
-- itself and holds the read's whole order, so it needs no sort and wins at any estimate. Joined on
-- thread, organization and item key, a change could find its item through the thread index on
-- (thread_id, organization_id) and filter the key after reading every item of the thread; the item
-- now joins on its unique key alone, since the approval's foreign key names that item and both rows
-- reference the same thread of the caller's organization.
create index ai_approvals_pending_expiry_idx on public.ai_approvals (organization_id, user_id, expires_at, id)
  where status = 'pending';
create or replace function public.read_office_attention_sets(p_organization_id uuid, p_user_id uuid, p_limit integer)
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
          on item.thread_id = approval.thread_id and item.idempotency_key = approval.item_key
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
    ), '[]'::jsonb),
    'ai_memory_proposals', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(waiting) order by waiting.expires_at, waiting.id)
      from (
        select proposal.id, proposal.document, proposal.change, proposal.expires_at
        from public.ai_memory_proposals proposal
        where proposal.organization_id = p_organization_id and proposal.expires_at > now()
        order by proposal.expires_at, proposal.id
        limit p_limit + 1
      ) waiting
    ), '[]'::jsonb)
  );
$$;
