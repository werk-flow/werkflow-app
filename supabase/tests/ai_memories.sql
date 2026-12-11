-- WerkFlow KI's notes (migration 20271021090000, werk-flow/werkflow-planning#538,
-- B10 of #20): only the author reads their person note and its versions,
-- never another person, an admin, a foreign organization or anyone the
-- organization layer; a write over the cap or over a newer version is
-- refused; ten versions stay and a revert writes a new one; an approved
-- `merken` change writes exactly its line, once, naming its approval, and one whose line is gone
-- fails; a removed or suspended member's note is unreadable and unwritable;
-- a replaced version goes after 12 months. Runs in one transaction and rolls back.
begin;

do $$
declare
  api_role text;
  ai_table text;
begin
  foreach api_role in array array['anon', 'authenticated'] loop
    if has_function_privilege(api_role, 'public.save_person_memory(uuid, uuid, integer, text, integer)', 'execute') then
      raise exception 'A client role may write a note: %', api_role;
    end if;
  end loop;
  if not has_function_privilege('service_role', 'public.save_person_memory(uuid, uuid, integer, text, integer)',
      'execute') then
    raise exception 'service_role lost execute on save_person_memory';
  end if;
  foreach ai_table in array array['ai_memories', 'ai_memory_versions'] loop
    foreach api_role in array array['anon', 'authenticated', 'service_role'] loop
      if has_table_privilege(api_role, 'public.' || ai_table, 'INSERT,UPDATE,DELETE,TRUNCATE') then
        raise exception 'A role may write % directly: %', ai_table, api_role;
      end if;
    end loop;
    if has_table_privilege('anon', 'public.' || ai_table, 'SELECT') then
      raise exception 'anon may read %', ai_table;
    end if;
  end loop;
  if not exists (select 1 from cron.job where jobname = 'werkflow-ai-memory-retention') then
    raise exception 'The daily note version retention job is not scheduled';
  end if;
end;
$$;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('ae700000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'memory-admin@example.test', '', now(), '{}',
 '{"first_name":"Admin","last_name":"Notiz"}', now(), now()),
('ae700000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'memory-buero@example.test', '', now(), '{}',
 '{"first_name":"Buero","last_name":"Notiz"}', now(), now()),
('ae700000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'memory-foreign@example.test', '', now(), '{}',
 '{"first_name":"Fremd","last_name":"Notiz"}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code) values
('ae700000-0000-4000-8000-000000000010', 'Notiz SQL', 'ae700000-0000-4000-8000-000000000001', 'AIMEM1'),
('ae700000-0000-4000-8000-000000000011', 'Notiz Fremd', 'ae700000-0000-4000-8000-000000000003', 'AIMEM2');
insert into public.organization_members (organization_id, user_id, role) values
('ae700000-0000-4000-8000-000000000010', 'ae700000-0000-4000-8000-000000000002', 'buero'),
('ae700000-0000-4000-8000-000000000011', 'ae700000-0000-4000-8000-000000000002', 'employee');

-- A write's refusal, or null when it saved.
create function pg_temp.save(p_org uuid, p_user uuid, p_version integer, p_content text, p_restore integer)
returns text language plpgsql as $$
begin
  perform public.save_person_memory(p_org, p_user, p_version, p_content, p_restore);
  return null;
exception when raise_exception then
  return sqlerrm;
end;
$$;
-- The notes and versions a person reads in the two organizations, as `notes | versions`.
create function pg_temp.visible_notes(p_user uuid) returns text language plpgsql as $$
declare
  visible text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select concat_ws(' | ',
    coalesce((select string_agg(content, ',' order by content collate "C") from public.ai_memories
      where organization_id in ('ae700000-0000-4000-8000-000000000010', 'ae700000-0000-4000-8000-000000000011')), ''),
    coalesce((select string_agg(distinct content collate "C", ',' order by content collate "C") from public.ai_memory_versions
      where organization_id in ('ae700000-0000-4000-8000-000000000010', 'ae700000-0000-4000-8000-000000000011')), '')
  ) into visible;
  execute 'reset role';
  return visible;
end;
$$;
grant execute on function pg_temp.save(uuid, uuid, integer, text, integer), pg_temp.visible_notes(uuid)
  to service_role;

set local role service_role;
do $$
declare
  v_org constant uuid := 'ae700000-0000-4000-8000-000000000010';
  v_foreign_org constant uuid := 'ae700000-0000-4000-8000-000000000011';
  v_admin constant uuid := 'ae700000-0000-4000-8000-000000000001';
  v_author constant uuid := 'ae700000-0000-4000-8000-000000000002';
  v_foreign constant uuid := 'ae700000-0000-4000-8000-000000000003';
  v_refusal text;
begin
  if pg_temp.save(v_org, v_author, 0, 'Kurze Antworten', null) is not null
    or pg_temp.save(v_org, v_admin, 0, 'Admin-Notiz', null) is not null
    or pg_temp.save(v_foreign_org, v_foreign, 0, 'Fremd-Notiz', null) is not null
    or pg_temp.save(v_foreign_org, v_author, 0, 'Andere Firma', null) is not null then
    raise exception 'A member could not write their own note';
  end if;
  v_refusal := pg_temp.save(v_org, v_author, 0, 'Veraltet', null);
  if v_refusal is distinct from 'ai_memory_changed' then
    raise exception 'A write over a newer version was not refused: %', v_refusal;
  end if;
  v_refusal := pg_temp.save(v_org, v_author, 1, repeat('ä', 1001), null);
  if v_refusal is distinct from 'ai_memory_too_large' then
    raise exception 'A note over its 2000-byte cap was not refused: %', v_refusal;
  end if;
  if pg_temp.save(v_org, v_author, 1, repeat('ä', 1000), null) is not null
    or pg_temp.save(v_org, v_author, 2, 'Kurze Antworten', null) is not null then
    raise exception 'A note at its cap was refused';
  end if;
  v_refusal := pg_temp.save(v_org, v_foreign, 0, 'Eingeschleust', null);
  if v_refusal is distinct from 'ai_actor_without_access' then
    raise exception 'A non-member wrote a note in the organization: %', v_refusal;
  end if;
end;
$$;
reset role;
-- The organization layer, which Admin and Büro of the organization read (werk-flow/werkflow-planning#539,
-- supabase/tests/ai_organization_memory.sql), and no one a person's note.
insert into public.ai_memories (organization_id, document, content)
values ('ae700000-0000-4000-8000-000000000010', 'betrieb', 'Betriebsregel');

do $$
begin
  if pg_temp.visible_notes('ae700000-0000-4000-8000-000000000002')
      is distinct from 'Andere Firma,Betriebsregel,Kurze Antworten | Andere Firma,Kurze Antworten,'
        || repeat('ä', 1000) then
    raise exception 'The author does not read exactly their own notes: %',
      pg_temp.visible_notes('ae700000-0000-4000-8000-000000000002');
  end if;
  if pg_temp.visible_notes('ae700000-0000-4000-8000-000000000001')
      is distinct from 'Admin-Notiz,Betriebsregel | Admin-Notiz' then
    raise exception 'The admin reads another person''s note, or not the organization layer';
  end if;
  if pg_temp.visible_notes('ae700000-0000-4000-8000-000000000003') is distinct from 'Fremd-Notiz | Fremd-Notiz' then
    raise exception 'A foreign organization''s member reads a note of the organization';
  end if;
end;
$$;

-- Ten versions stay; a revert writes the kept text as a new version.
set local role service_role;
do $$
declare
  v_org constant uuid := 'ae700000-0000-4000-8000-000000000010';
  v_author constant uuid := 'ae700000-0000-4000-8000-000000000002';
  v_memory uuid := (select id from public.ai_memories where organization_id = v_org and user_id = v_author);
  v_version integer;
  v_refusal text;
begin
  for v_version in 3..12 loop
    if pg_temp.save(v_org, v_author, v_version, 'Fassung ' || v_version, null) is not null then
      raise exception 'Version % was refused', v_version;
    end if;
  end loop;
  if (select array_agg(version order by version) from public.ai_memory_versions where memory_id = v_memory)
      is distinct from array[4, 5, 6, 7, 8, 9, 10, 11, 12, 13] then
    raise exception 'Not exactly the last ten versions stay';
  end if;
  v_refusal := pg_temp.save(v_org, v_author, 13, null, 5);
  if v_refusal is not null
    or (select content from public.ai_memories where id = v_memory) is distinct from 'Fassung 4'
    or (select source from public.ai_memory_versions where memory_id = v_memory and version = 14)
      is distinct from 'revert' then
    raise exception 'A revert did not write the kept text as a new version: %, %', v_refusal,
      (select content || ' v' || version from public.ai_memories where id = v_memory);
  end if;
  if pg_temp.save(v_org, v_author, 14, null, 2) is distinct from 'ai_memory_version_not_found' then
    raise exception 'A revert to a version no longer kept was not refused';
  end if;
end;
$$;

-- An approved `merken` change writes its line once as a version of WerkFlow KI; one whose line is gone fails.
select public.set_ai_organization_enabled('ae700000-0000-4000-8000-000000000010',
  'ae700000-0000-4000-8000-000000000001', true);
select * from public.start_ai_turn('ae700000-0000-4000-8000-000000000010',
  'ae700000-0000-4000-8000-000000000002', 'ae700000-0000-4000-8000-000000000020', 'Merken',
  'memory-turn', 'Merk dir das', 1000000);
do $$
declare
  v_org constant uuid := 'ae700000-0000-4000-8000-000000000010';
  v_author constant uuid := 'ae700000-0000-4000-8000-000000000002';
  v_thread constant uuid := 'ae700000-0000-4000-8000-000000000020';
  v_run uuid := (select id from public.ai_runs where organization_id = v_org and idempotency_key = 'memory-turn');
  v_change jsonb := '{"aktion":"ersetzen","alt":"Fassung 4","neu":"Angebote mit Skonto"}';
  v_gone jsonb := '{"aktion":"entfernen","alt":"Nicht in der Notiz"}';
  v_ids uuid[];
begin
  perform public.record_ai_approval(v_org, v_author, v_run, 'memory-turn:tool:' || card.n, 'toolu_' || card.n,
    'merken', card.arguments,
    '{"revision":2,"label":"Merken","control":"confirm","outcome":"ok","approval":{"title":"Notiz","fields":[]}}',
    'ledger:' || card.n, 'claude-haiku-5-5', 'v1', 'tool_call_merken_ok')
  from (values (1, v_change), (2, v_gone)) as card (n, arguments);
  perform public.settle_ai_run(v_org, v_run, 'succeeded');
  v_ids := array(select id from public.ai_approvals where thread_id = v_thread order by item_key);
  perform public.decide_ai_card(v_org, v_author, v_thread, 'approve',
    jsonb_build_object(v_ids[1]::text, v_change, v_ids[2]::text, v_gone));
  if (select content from public.ai_memories where organization_id = v_org and user_id = v_author)
      is distinct from 'Angebote mit Skonto'
    or (select mv.source || ' ' || (mv.via ->> 'approvalId') || ' ' || (mv.via ->> 'threadId')
        from public.ai_memory_versions mv join public.ai_memories m on m.id = mv.memory_id
        where m.organization_id = v_org and m.user_id = v_author and mv.version = m.version)
      is distinct from 'ki ' || v_ids[1] || ' ' || v_thread then
    raise exception 'An approved change did not write its line as a version of WerkFlow KI naming its approval';
  end if;
  if (select array_agg(status::text order by item_key) from public.ai_approvals where thread_id = v_thread)
      is distinct from array['executed', 'failed'] then
    raise exception 'The approved change did not run once, or the one whose line is gone did not fail';
  end if;
  -- A repeated approval runs nothing more.
  perform public.decide_ai_card(v_org, v_author, v_thread, 'approve', jsonb_build_object(v_ids[1]::text, v_change));
  if (select version from public.ai_memories where organization_id = v_org and user_id = v_author)
      is distinct from 15 then
    raise exception 'A repeated approval wrote the note again';
  end if;
end;
$$;
reset role;

-- A replaced version goes 12 months after it was written; the current note stays however old.
update public.ai_memory_versions set created_at = now() - interval '13 months'
where organization_id = 'ae700000-0000-4000-8000-000000000011';
update public.ai_memory_versions mv set created_at = now() - interval '13 months'
from public.ai_memories m
where m.id = mv.memory_id and m.user_id = 'ae700000-0000-4000-8000-000000000002'
  and m.organization_id = 'ae700000-0000-4000-8000-000000000010' and mv.version = 14;
select app_private.delete_expired_ai_memory_versions();
do $$
begin
  if (select count(*) from public.ai_memory_versions where organization_id = 'ae700000-0000-4000-8000-000000000011')
      is distinct from 2::bigint
    or exists (select 1 from public.ai_memory_versions where version = 14
      and organization_id = 'ae700000-0000-4000-8000-000000000010') then
    raise exception 'The retention job kept a replaced version past 12 months or deleted a current note';
  end if;
end;
$$;

-- A suspension that becomes due inside the transaction blocks note saves and both approval tools.
savepoint suspension_after_transaction_start;
set local role service_role;
do $$
declare
  v_org constant uuid := 'ae700000-0000-4000-8000-000000000010';
  v_author constant uuid := 'ae700000-0000-4000-8000-000000000002';
  v_thread constant uuid := 'ae700000-0000-4000-8000-000000000020';
  v_run uuid;
begin
  select started.run_id into v_run
  from public.start_ai_turn(v_org, v_author, v_thread, 'Merken',
    'suspension-turn', 'Merk dir das', 1000000) started;
  perform public.record_ai_approval(v_org, v_author, v_run, 'suspension-merken:tool:1', 'toolu_suspension_memory',
    'merken', '{"aktion":"hinzufuegen","neu":"Neue Notiz"}',
    '{"revision":2,"label":"Merken","control":"confirm","outcome":"ok","approval":{"title":"Notiz","fields":[]}}',
    'ledger:suspension', 'claude-haiku-5-5', 'v1', 'tool_call_merken_ok');
  perform public.record_ai_approval(v_org, v_author, v_run, 'suspension-anfrage:tool:1', 'toolu_suspension_request',
    'anfrage_anlegen', '{"kurzbeschreibung":"Heizung prüfen"}',
    '{"revision":2,"label":"Anfrage anlegen","control":"confirm","outcome":"ok","approval":{"title":"Neue Anfrage","fields":[]}}',
    'ledger:suspension-request', 'claude-haiku-5-5', 'v1', 'tool_call_anfrage_anlegen_ok');
  perform public.settle_ai_run(v_org, v_run, 'succeeded');
end;
$$;
reset role;

-- Only scheduled_for is compared to the access check's clock.
insert into public.personnel_access_lifecycles (
  organization_id, employee_record_id, state, state_effective_at, scheduled_state, scheduled_for
)
select organization_id, id, 'active', now(), 'suspended', pg_catalog.clock_timestamp()
from public.employee_records
where organization_id = 'ae700000-0000-4000-8000-000000000010' and user_id = 'ae700000-0000-4000-8000-000000000002';

set local role service_role;
do $$
declare
  v_org constant uuid := 'ae700000-0000-4000-8000-000000000010';
  v_author constant uuid := 'ae700000-0000-4000-8000-000000000002';
  v_thread constant uuid := 'ae700000-0000-4000-8000-000000000020';
  v_item_key text;
  v_approval record;
  v_refusal text;
  v_decision jsonb;
begin
  foreach v_item_key in array array['suspension-anfrage:tool:1', 'suspension-merken:tool:1'] loop
    select id, tool_name, arguments into strict v_approval from public.ai_approvals
    where organization_id = v_org and thread_id = v_thread and item_key = v_item_key;
    v_refusal := null;
    v_decision := null;
    begin
      v_decision := public.decide_ai_card(v_org, v_author, v_thread, 'approve',
        jsonb_build_object(v_approval.id::text, v_approval.arguments));
    exception when raise_exception then
      v_refusal := sqlerrm;
    end;
    if v_refusal is distinct from 'ai_actor_without_access' then
      raise exception 'A suspension due after transaction start must block % approval (refusal %, written %)',
        v_approval.tool_name, v_refusal, v_decision -> 'written';
    end if;
  end loop;
  v_refusal := pg_temp.save(v_org, v_author, 15, 'Gesperrt', null);
  if v_refusal is distinct from 'ai_actor_without_access' then
    raise exception 'A suspension due after transaction start must block a direct note save (refusal %)', v_refusal;
  end if;
end;
$$;
rollback to savepoint suspension_after_transaction_start;

-- A suspended member writes nothing; a removed member's note goes with their membership.
insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at)
values ('ae700000-0000-4000-8000-000000000011', (select id from public.employee_records
  where organization_id = 'ae700000-0000-4000-8000-000000000011' and user_id = 'ae700000-0000-4000-8000-000000000002'),
  'suspended', now());
do $$
begin
  if pg_temp.save('ae700000-0000-4000-8000-000000000011', 'ae700000-0000-4000-8000-000000000002', 1, 'Gesperrt', null)
      is distinct from 'ai_actor_without_access' then
    raise exception 'A suspended member wrote their note';
  end if;
  if pg_temp.visible_notes('ae700000-0000-4000-8000-000000000002') like '%Andere Firma%' then
    raise exception 'A suspended member read their note';
  end if;
end;
$$;
delete from public.organization_members
where organization_id = 'ae700000-0000-4000-8000-000000000010' and user_id = 'ae700000-0000-4000-8000-000000000002';
insert into public.organization_members (organization_id, user_id, role) values
('ae700000-0000-4000-8000-000000000010', 'ae700000-0000-4000-8000-000000000002', 'buero');
do $$
begin
  if pg_temp.visible_notes('ae700000-0000-4000-8000-000000000002') is distinct from 'Betriebsregel | ' then
    raise exception 'A removed and re-added member reads their old note: %',
      pg_temp.visible_notes('ae700000-0000-4000-8000-000000000002');
  end if;
end;
$$;

rollback;
