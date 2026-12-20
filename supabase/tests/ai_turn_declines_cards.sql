-- A new message declines the card that waits in its thread (migration
-- 20271220090000, werk-flow/werkflow-planning#862): only a turn that started
-- denies the person's waiting changes, in the same call; a turn refused by the
-- switch, a replayed command or a call for another organization declines
-- nothing, and a card that already ran a change stays as it is. Nothing the
-- card proposed is created. Runs in one transaction and rolls back.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('ae700000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'ai-decline-admin@example.test', '', now(), '{}',
 '{"first_name":"Admin","last_name":"Ablehnung"}', now(), now()),
('ae700000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'ai-decline-buero@example.test', '', now(), '{}',
 '{"first_name":"Büro","last_name":"Ablehnung"}', now(), now()),
('ae700000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'ai-decline-foreign@example.test', '', now(), '{}',
 '{"first_name":"Fremd","last_name":"Ablehnung"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('ae700000-0000-4000-8000-000000000010', 'KI Ablehnung', 'ae700000-0000-4000-8000-000000000001', 'AIDEC1'),
('ae700000-0000-4000-8000-000000000011', 'KI Ablehnung Fremd', 'ae700000-0000-4000-8000-000000000003', 'AIDEC2');
insert into public.organization_members (organization_id, user_id, role) values
('ae700000-0000-4000-8000-000000000010', 'ae700000-0000-4000-8000-000000000002', 'buero'),
('ae700000-0000-4000-8000-000000000011', 'ae700000-0000-4000-8000-000000000002', 'buero');

-- Starts a turn of the author in the thread; returns its verdict and each row it declined as
-- `key/state`, the state its thread row reads after the decline.
create function pg_temp.send(p_org uuid, p_command text) returns table (verdict text, declined text[])
language sql as $$
  select started.verdict, array(
    select row_item ->> 'idempotency_key' || '/' || (row_item -> 'body' -> 'approval' ->> 'state')
    from jsonb_array_elements(started.declined) row_item)
  from public.start_ai_turn_declining_cards(p_org, 'ae700000-0000-4000-8000-000000000002',
    'ae700000-0000-4000-8000-000000000020', 'Anfrage', p_command, 'Nachricht ' || p_command, 1000000,
    '{}', 5, 10000000) started;
$$;
-- The state of a named change, in its approval and on its thread row.
create function pg_temp.state(p_key text) returns text language sql as $$
  select approval.status::text || '/' || (item.body -> 'approval' ->> 'state')
  from public.ai_approvals approval
  join public.ai_thread_items item on item.thread_id = approval.thread_id and item.idempotency_key = approval.item_key
  where approval.organization_id = 'ae700000-0000-4000-8000-000000000010' and approval.item_key = p_key;
$$;
-- Records a waiting change under the given turn's run, then settles that run.
create function pg_temp.propose(p_command text, p_keys text[]) returns void language plpgsql as $$
declare
  v_run uuid := (select id from public.ai_runs where organization_id = 'ae700000-0000-4000-8000-000000000010'
    and idempotency_key = p_command);
  v_key text;
begin
  foreach v_key in array p_keys loop
    perform public.record_ai_approval('ae700000-0000-4000-8000-000000000010',
      'ae700000-0000-4000-8000-000000000002', v_run, v_key, 'toolu_' || v_key, 'anfrage_anlegen',
      jsonb_build_object('kurzbeschreibung', 'Heizung ' || v_key),
      '{"revision":2,"label":"Anfrage anlegen","control":"confirm","outcome":"ok","approval":{"title":"Neue Anfrage","fields":[]}}',
      'ledger:' || v_key, 'claude-haiku-5-5', 'v1', 'tool_call_anfrage_anlegen_ok');
  end loop;
  perform public.settle_ai_run('ae700000-0000-4000-8000-000000000010', v_run, 'succeeded');
end;
$$;
grant execute on function pg_temp.send(uuid, text), pg_temp.state(text), pg_temp.propose(text, text[])
  to service_role;

do $$
begin
  if has_function_privilege('anon', 'public.start_ai_turn_declining_cards(uuid, uuid, uuid, text, text, text, bigint, uuid[], integer, bigint)', 'execute')
    or has_function_privilege('authenticated', 'public.start_ai_turn_declining_cards(uuid, uuid, uuid, text, text, text, bigint, uuid[], integer, bigint)', 'execute')
    or not has_function_privilege('service_role', 'public.start_ai_turn_declining_cards(uuid, uuid, uuid, text, text, text, bigint, uuid[], integer, bigint)', 'execute') then
    raise exception 'A client role may start a turn that declines cards, or service_role may not';
  end if;
end;
$$;

set local role service_role;

select public.set_ai_organization_enabled('ae700000-0000-4000-8000-000000000010',
  'ae700000-0000-4000-8000-000000000001', true);
select public.set_ai_organization_enabled('ae700000-0000-4000-8000-000000000011',
  'ae700000-0000-4000-8000-000000000003', true);

do $$
begin
  -- The first turn finds nothing to decline, then proposes one change.
  if (select declined from pg_temp.send('ae700000-0000-4000-8000-000000000010', 'turn-1')) is distinct from '{}' then
    raise exception 'A turn declined a change before any waited';
  end if;
  perform pg_temp.propose('turn-1', array['turn-1:tool:1']);
  if pg_temp.state('turn-1:tool:1') is distinct from 'pending/pending' then
    raise exception 'The proposed change does not wait';
  end if;

  -- Another organization's call finds no thread and declines nothing.
  begin
    perform pg_temp.send('ae700000-0000-4000-8000-000000000011', 'foreign');
    raise exception 'A call for another organization started a turn in the thread';
  exception when raise_exception then
    if sqlerrm is distinct from 'ai_thread_not_found' then
      raise;
    end if;
  end;
  if pg_temp.state('turn-1:tool:1') is distinct from 'pending/pending' then
    raise exception 'A call for another organization declined the card';
  end if;

  -- A replay of the command that proposed the card answers and declines nothing.
  if (select verdict from pg_temp.send('ae700000-0000-4000-8000-000000000010', 'turn-1')) is distinct from 'answered'
    or pg_temp.state('turn-1:tool:1') is distinct from 'pending/pending' then
    raise exception 'A replayed command declined the card';
  end if;

  -- A turn the switch refuses declines nothing.
  perform public.set_ai_organization_enabled('ae700000-0000-4000-8000-000000000010',
    'ae700000-0000-4000-8000-000000000001', false);
  if (select verdict from pg_temp.send('ae700000-0000-4000-8000-000000000010', 'turn-off')) is distinct from 'disabled'
    or pg_temp.state('turn-1:tool:1') is distinct from 'pending/pending' then
    raise exception 'A refused turn declined the card';
  end if;
  perform public.set_ai_organization_enabled('ae700000-0000-4000-8000-000000000010',
    'ae700000-0000-4000-8000-000000000001', true);
end;
$$;

-- A started turn denies the waiting card in the same call, and names its row; nothing is created.
do $$
declare
  v_sent record;
begin
  select * into v_sent from pg_temp.send('ae700000-0000-4000-8000-000000000010', 'turn-2');
  if v_sent.verdict is distinct from 'started' or v_sent.declined is distinct from array['turn-1:tool:1/denied'] then
    raise exception 'A started turn did not decline the waiting card: % %', v_sent.verdict, v_sent.declined;
  end if;
  if pg_temp.state('turn-1:tool:1') is distinct from 'denied/denied' then
    raise exception 'The declined card does not read as denied: %', pg_temp.state('turn-1:tool:1');
  end if;
  if exists (select 1 from public.client_requests
      where organization_id = 'ae700000-0000-4000-8000-000000000010') then
    raise exception 'A declined card created its Anfrage';
  end if;
  perform pg_temp.propose('turn-2', array['turn-2:tool:1', 'turn-2:tool:2']);
end;
$$;

-- A card that already ran a change ends one way: a new message leaves its other change as it is.
reset role;
update public.ai_approvals set status = 'executed', decided_at = now()
where organization_id = 'ae700000-0000-4000-8000-000000000010' and item_key = 'turn-2:tool:1';
set local role service_role;
do $$
declare
  v_sent record;
begin
  select * into v_sent from pg_temp.send('ae700000-0000-4000-8000-000000000010', 'turn-3');
  if v_sent.verdict is distinct from 'started' or v_sent.declined is distinct from '{}'
    or pg_temp.state('turn-2:tool:2') is distinct from 'pending/pending' then
    raise exception 'A new message denied the rest of a card that ran a change';
  end if;
end;
$$;

rollback;
