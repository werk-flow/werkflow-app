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
-- it is, as a card ends one way. It answers the item keys of the rows it
-- denied, so the route sends them to the open tabs. The previous build keeps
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
  declined text[]
)
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  v_started record;
  v_approval public.ai_approvals;
  v_declined text[] := '{}';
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
      v_declined := v_declined || v_approval.item_key;
    end loop;
  end if;
  return query select v_started.verdict, v_started.run_id, v_started.user_item_id, v_started.user_item_sequence,
    v_started.answer_item_id, v_started.answer_item_sequence, v_started.files, v_declined;
end;
$$;
revoke all on function public.start_ai_turn_declining_cards(uuid, uuid, uuid, text, text, text, bigint, uuid[],
  integer, bigint) from public, anon, authenticated;
grant execute on function public.start_ai_turn_declining_cards(uuid, uuid, uuid, text, text, text, bigint, uuid[],
  integer, bigint) to service_role;
