-- Where a WerkFlow KI draft came from (migration 20271204100000, werk-flow/werkflow-planning#541,
-- B19 and B20 of #20): save_ai_offer_draft writes an offer's content through save_offer_content and
-- records the draft in the same transaction, only for the author of the thread in its organization;
-- a repeat of the call records nothing more; an attempt key of a person's save, or a refused save,
-- records nothing; the row is append-only and outlives its thread; no client role reads or writes
-- it, and should a grant appear, a person reads only their own drafts. Runs in one transaction and rolls back.
begin;

do $$
begin
  if has_function_privilege('anon', 'public.save_ai_offer_draft(uuid,uuid,uuid,integer,uuid,jsonb,jsonb,uuid,text)', 'EXECUTE')
    or has_function_privilege('authenticated',
      'public.save_ai_offer_draft(uuid,uuid,uuid,integer,uuid,jsonb,jsonb,uuid,text)', 'EXECUTE') then
    raise exception 'A client role may write a KI draft';
  end if;
  if not has_function_privilege('service_role',
      'public.save_ai_offer_draft(uuid,uuid,uuid,integer,uuid,jsonb,jsonb,uuid,text)', 'EXECUTE') then
    raise exception 'service_role lost execute on save_ai_offer_draft';
  end if;
  if has_table_privilege('anon', 'public.ai_drafts', 'SELECT')
    or has_table_privilege('authenticated', 'public.ai_drafts', 'SELECT')
    or has_table_privilege('authenticated', 'public.ai_drafts', 'INSERT')
    or has_table_privilege('service_role', 'public.ai_drafts', 'INSERT')
    or has_table_privilege('service_role', 'public.ai_drafts', 'UPDATE')
    or has_table_privilege('service_role', 'public.ai_drafts', 'DELETE') then
    raise exception 'A role reads or writes KI drafts beside the server read and the save';
  end if;
  if has_function_privilege('authenticated', 'app_private.ai_draft_of_call(uuid,uuid,uuid,text,uuid)', 'EXECUTE')
    or has_function_privilege('authenticated',
      'app_private.record_ai_offer_draft(uuid,uuid,uuid,integer,uuid,text)', 'EXECUTE')
    or has_function_privilege('anon', 'app_private.record_ai_offer_draft(uuid,uuid,uuid,integer,uuid,text)', 'EXECUTE')
  then
    raise exception 'A client role may read or record a KI draft through its helpers';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.ai_drafts'::regclass) then
    raise exception 'ai_drafts has no row level security';
  end if;
end;
$$;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('ae700000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'ai-draft-admin@example.test', '', now(), '{}',
 '{"first_name":"Admin","last_name":"Entwurf"}', now(), now()),
('ae700000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'ai-draft-buero@example.test', '', now(), '{}',
 '{"first_name":"Büro","last_name":"Entwurf"}', now(), now()),
('ae700000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'ai-draft-foreign@example.test', '', now(), '{}',
 '{"first_name":"Fremd","last_name":"Entwurf"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('ae700000-0000-4000-8000-000000000010', 'KI Entwürfe', 'ae700000-0000-4000-8000-000000000001', 'AIDRF1'),
('ae700000-0000-4000-8000-000000000011', 'KI Entwürfe Fremd', 'ae700000-0000-4000-8000-000000000003', 'AIDRF2');
insert into public.organization_members (organization_id, user_id, role) values
('ae700000-0000-4000-8000-000000000010', 'ae700000-0000-4000-8000-000000000002', 'buero');
insert into public.clients (id, organization_id, name, client_type, address) values
('ae700000-0000-4000-8000-000000000020', 'ae700000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin'),
('ae700000-0000-4000-8000-000000000021', 'ae700000-0000-4000-8000-000000000011',
 'Fremde Hausverwaltung GmbH', 'gewerblich', 'Fremdweg 1, 10117 Berlin');
-- 30: the Büro member's thread, 31: the admin's.
insert into public.ai_threads (id, organization_id, user_id) values
('ae700000-0000-4000-8000-000000000030', 'ae700000-0000-4000-8000-000000000010',
 'ae700000-0000-4000-8000-000000000002'),
('ae700000-0000-4000-8000-000000000031', 'ae700000-0000-4000-8000-000000000010',
 'ae700000-0000-4000-8000-000000000001');

create function pg_temp.expect_refusal(p_label text, p_statement text, p_refusal text) returns void
language plpgsql as $$
begin
  begin
    execute p_statement;
  exception when others then
    if sqlerrm is distinct from p_refusal then
      raise exception '% refused with % (%) instead of %', p_label, sqlerrm, sqlstate, p_refusal;
    end if;
    return;
  end;
  raise exception '% was not refused', p_label;
end;
$$;
-- One Titel with one priced Position, and its totals, as the editor's save sends them.
create function pg_temp.sections() returns jsonb language sql immutable as $$
  select jsonb_build_array(jsonb_build_object('title', 'Heizung', 'netCents', 8900, 'positions', jsonb_build_array(
    jsonb_build_object('kind', 'free', 'name', 'Montage', 'description', '', 'quantity', '1', 'unit', 'hour',
      'unitLabel', 'Std', 'unitPriceCents', 8900, 'priceQuantity', 1, 'taxRateBasisPoints', 1900,
      'amountCents', 8900, 'source', null, 'priceSource', jsonb_build_object('kind', 'manuell'),
      'packageSource', null))));
$$;
create function pg_temp.totals() returns jsonb language sql immutable as $$
  select '{"netCents": 8900, "taxCents": 1691, "grossCents": 10591, "packages": true}'::jsonb;
$$;
-- The offer's draft as `p_actor` in `p_thread` onto `p_version` under `p_key`.
create function pg_temp.draft(p_actor uuid, p_thread uuid, p_version integer, p_key uuid) returns jsonb
language sql as $$
  select public.save_ai_offer_draft(p_actor, 'ae700000-0000-4000-8000-000000000010',
    (select id from public.offers where organization_id = 'ae700000-0000-4000-8000-000000000010'),
    p_version, p_key, pg_temp.sections(), pg_temp.totals(), p_thread, 'turn-1:tool:1');
$$;
-- The save's recorder called directly, as service_role may.
create function pg_temp.record(p_actor uuid, p_offer uuid, p_version integer, p_thread uuid) returns void
language sql as $$
  select app_private.record_ai_offer_draft('ae700000-0000-4000-8000-000000000010', p_actor, p_offer, p_version,
    p_thread, 'turn-9:tool:1');
$$;
grant execute on function pg_temp.record(uuid, uuid, integer, uuid) to service_role;
grant execute on function pg_temp.expect_refusal(text, text, text), pg_temp.draft(uuid, uuid, integer, uuid),
  pg_temp.sections(), pg_temp.totals() to service_role;

set local role service_role;

select public.create_offer('ae700000-0000-4000-8000-000000000002', 'ae700000-0000-4000-8000-000000000010',
  'ae700000-0000-4000-8000-000000000040', 'Heizung erneuern', 'ae700000-0000-4000-8000-000000000020',
  null, null, null, null);

-- Another person's thread, another organization's member, and a version the offer is not at write nothing.
select pg_temp.expect_refusal('a draft in the admin''s thread',
  $sql$select pg_temp.draft('ae700000-0000-4000-8000-000000000002', 'ae700000-0000-4000-8000-000000000031', 1,
    'ae700000-0000-4000-8000-000000000050')$sql$, 'ai_thread_not_found');
select pg_temp.expect_refusal('a draft by a member of another organization',
  $sql$select pg_temp.draft('ae700000-0000-4000-8000-000000000003', 'ae700000-0000-4000-8000-000000000030', 1,
    'ae700000-0000-4000-8000-000000000051')$sql$, 'not_authorized');
select pg_temp.expect_refusal('a draft onto a version the offer is not at',
  $sql$select pg_temp.draft('ae700000-0000-4000-8000-000000000002', 'ae700000-0000-4000-8000-000000000030', 7,
    'ae700000-0000-4000-8000-000000000052')$sql$, 'offer_changed');

-- An attempt key that a save of the person used is no draft's: the call is refused and records nothing.
select public.save_offer_content('ae700000-0000-4000-8000-000000000002', 'ae700000-0000-4000-8000-000000000010',
  (select id from public.offers where organization_id = 'ae700000-0000-4000-8000-000000000010'), 1,
  'ae700000-0000-4000-8000-000000000054', pg_temp.sections(), pg_temp.totals());
select pg_temp.expect_refusal('a draft under the attempt key of a person''s save',
  $sql$select pg_temp.draft('ae700000-0000-4000-8000-000000000002', 'ae700000-0000-4000-8000-000000000030', 2,
    'ae700000-0000-4000-8000-000000000054')$sql$, 'ai_attempt_key_taken');
do $$
begin
  if exists (select 1 from public.ai_drafts where organization_id = 'ae700000-0000-4000-8000-000000000010') then
    raise exception 'a person''s save gained a KI draft row';
  end if;
end;
$$;

-- The author's draft writes the content and its row in one call; a repeat answers the first save.
do $$
declare
  v_first jsonb := pg_temp.draft('ae700000-0000-4000-8000-000000000002', 'ae700000-0000-4000-8000-000000000030',
    2, 'ae700000-0000-4000-8000-000000000053');
  v_repeat jsonb := pg_temp.draft('ae700000-0000-4000-8000-000000000002', 'ae700000-0000-4000-8000-000000000030',
    2, 'ae700000-0000-4000-8000-000000000053');
  -- The same call under a fresh key onto the current version still answers its first save.
  v_rekeyed jsonb := pg_temp.draft('ae700000-0000-4000-8000-000000000002', 'ae700000-0000-4000-8000-000000000030',
    3, 'ae700000-0000-4000-8000-000000000055');
begin
  if v_first ->> 'contentVersion' is distinct from '3' or v_repeat ->> 'contentVersion' is distinct from '3'
    or v_rekeyed ->> 'contentVersion' is distinct from '3' then
    raise exception 'the draft answered %, its repeat % and its rekeyed repeat %', v_first, v_repeat, v_rekeyed;
  end if;
  if (select count(*) from public.ai_drafts where organization_id = 'ae700000-0000-4000-8000-000000000010') <> 1
    or not exists (select 1 from public.ai_drafts draft
      where draft.organization_id = 'ae700000-0000-4000-8000-000000000010' and draft.object_type = 'offer'
        and draft.object_version = 3 and draft.user_id = 'ae700000-0000-4000-8000-000000000002'
        and draft.thread_id = 'ae700000-0000-4000-8000-000000000030' and draft.item_key = 'turn-1:tool:1') then
    raise exception 'the draft was not recorded once for its author, thread, call and version';
  end if;
  if (select content_version from public.offers where organization_id = 'ae700000-0000-4000-8000-000000000010')
    is distinct from 3 then
    raise exception 'the repeat saved a second version';
  end if;
end;
$$;

-- The recorder checks what it records itself, though only the save calls it: another organization's offer,
-- another person's thread, a member of another organization and a version the offer is not at record nothing.
select public.create_offer('ae700000-0000-4000-8000-000000000003', 'ae700000-0000-4000-8000-000000000011',
  'ae700000-0000-4000-8000-000000000041', 'Fremdes Angebot', 'ae700000-0000-4000-8000-000000000021',
  null, null, null, null);
select pg_temp.expect_refusal('a draft row for another organization''s offer',
  format($sql$select pg_temp.record('ae700000-0000-4000-8000-000000000002', %L, 1,
    'ae700000-0000-4000-8000-000000000030')$sql$,
    (select id from public.offers where organization_id = 'ae700000-0000-4000-8000-000000000011')),
  'offer_not_found');
select pg_temp.expect_refusal('a draft row in another person''s thread',
  format($sql$select pg_temp.record('ae700000-0000-4000-8000-000000000002', %L, 3,
    'ae700000-0000-4000-8000-000000000031')$sql$,
    (select id from public.offers where organization_id = 'ae700000-0000-4000-8000-000000000010')),
  'ai_thread_not_found');
select pg_temp.expect_refusal('a draft row for a member of another organization',
  format($sql$select pg_temp.record('ae700000-0000-4000-8000-000000000003', %L, 3,
    'ae700000-0000-4000-8000-000000000030')$sql$,
    (select id from public.offers where organization_id = 'ae700000-0000-4000-8000-000000000010')),
  'not_authorized');
select pg_temp.expect_refusal('a draft row for a version the offer is not at',
  format($sql$select pg_temp.record('ae700000-0000-4000-8000-000000000002', %L, 2,
    'ae700000-0000-4000-8000-000000000030')$sql$,
    (select id from public.offers where organization_id = 'ae700000-0000-4000-8000-000000000010')),
  'offer_changed');
do $$
begin
  if (select count(*) from public.ai_drafts where organization_id = 'ae700000-0000-4000-8000-000000000010') <> 1 then
    raise exception 'a refused recorder call left a draft row';
  end if;
end;
$$;

reset role;

-- The row is append-only; deleting its thread keeps it without the thread.
select pg_temp.expect_refusal('a changed draft row',
  $sql$update public.ai_drafts set object_version = 4
    where organization_id = 'ae700000-0000-4000-8000-000000000010'$sql$, 'event_ledger_history_immutable');
select pg_temp.expect_refusal('a deleted draft row',
  $sql$delete from public.ai_drafts where organization_id = 'ae700000-0000-4000-8000-000000000010'$sql$,
  'event_ledger_history_immutable');
delete from public.ai_threads where id = 'ae700000-0000-4000-8000-000000000030';
do $$
begin
  if (select count(*) from public.ai_drafts where organization_id = 'ae700000-0000-4000-8000-000000000010'
      and thread_id is null and object_version = 3) <> 1 then
    raise exception 'a deleted thread took its draft row with it';
  end if;
end;
$$;

-- Should a grant to a client role appear, the policy shows a person only their own drafts.
grant select on table public.ai_drafts to authenticated;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"ae700000-0000-4000-8000-000000000001","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.ai_drafts where organization_id = 'ae700000-0000-4000-8000-000000000010') <> 0 then
    raise exception 'an admin reads another person''s draft';
  end if;
end;
$$;
select set_config('request.jwt.claims', '{"sub":"ae700000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.ai_drafts where organization_id = 'ae700000-0000-4000-8000-000000000010') <> 1 then
    raise exception 'the author does not read their own draft';
  end if;
end;
$$;

rollback;
