-- A customer with history is archived, not deleted, and every identity change
-- of a customer, contact or site keeps its history
-- (migration 20261130090001_archive_customers_and_keep_master_data_history.sql).
-- An edit of a contact or site is saved only over the values its form showed
-- (migration 20271222120207_save_the_shown_site_and_contact_values.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('44000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'archive-admin@example.test', '', now(), '{}',
 '{"first_name":"Admin","last_name":"Archiv"}', now(), now()),
('44000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'archive-buero@example.test', '', now(), '{}',
 '{"first_name":"Büro","last_name":"Archiv"}', now(), now()),
('44000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'archive-employee@example.test', '', now(), '{}',
 '{"first_name":"Employee","last_name":"Archiv"}', now(), now()),
('44000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'archive-outsider@example.test', '', now(), '{}',
 '{"first_name":"Outsider","last_name":"Archiv"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('44000000-0000-0000-0000-000000000010', 'Archive SQL', '44000000-0000-0000-0000-000000000001', 'ARCHSQL'),
('44000000-0000-0000-0000-000000000011', 'Archive SQL other', '44000000-0000-0000-0000-000000000004', 'ARCHSQLO');
insert into public.organization_members (organization_id, user_id, role) values
('44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000002', 'buero'),
('44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000003', 'employee');

-- 20: linked by work; 21: unlinked; 22: linked by a request only; 23: by a
-- follow-up only; 29: another organization's linked customer.
insert into public.clients (id, organization_id, name, phone, email, address) values
('44000000-0000-0000-0000-000000000020', '44000000-0000-0000-0000-000000000010',
 'Hausverwaltung Lindenhof GmbH', '030 1111111', 'lindenhof@example.test', 'Lindenweg 1, 10115 Berlin'),
('44000000-0000-0000-0000-000000000021', '44000000-0000-0000-0000-000000000010',
 'Versehentlich angelegt', null, null, null),
('44000000-0000-0000-0000-000000000022', '44000000-0000-0000-0000-000000000010',
 'Nur Anfrage', null, null, null),
('44000000-0000-0000-0000-000000000023', '44000000-0000-0000-0000-000000000010',
 'Nur Nachfassen', null, null, null),
('44000000-0000-0000-0000-000000000029', '44000000-0000-0000-0000-000000000011',
 'Fremder Kunde', null, null, null);
insert into public.client_contacts (id, organization_id, client_id, name, phone) values
('44000000-0000-0000-0000-000000000030', '44000000-0000-0000-0000-000000000010',
 '44000000-0000-0000-0000-000000000020', 'Erika Musterfrau', '0171 1111111'),
('44000000-0000-0000-0000-000000000031', '44000000-0000-0000-0000-000000000010',
 '44000000-0000-0000-0000-000000000021', 'Max Mustermann', null);
insert into public.client_sites (id, organization_id, client_id, name, street, postal_code, city) values
('44000000-0000-0000-0000-000000000040', '44000000-0000-0000-0000-000000000010',
 '44000000-0000-0000-0000-000000000020', 'Haus Nord', 'Nordring 2', '10115', 'Berlin');
insert into public.projects (id, organization_id, name, project_number, client_id, created_by) values
('44000000-0000-0000-0000-000000000050', '44000000-0000-0000-0000-000000000010', 'Sanierung',
 'ARCH-P-1', '44000000-0000-0000-0000-000000000020', '44000000-0000-0000-0000-000000000001');
insert into public.jobs (id, organization_id, job_number, title, client_id, created_by) values
('44000000-0000-0000-0000-000000000051', '44000000-0000-0000-0000-000000000010', 'ARCH-J-1', 'Wartung',
 '44000000-0000-0000-0000-000000000020', '44000000-0000-0000-0000-000000000001'),
('44000000-0000-0000-0000-000000000059', '44000000-0000-0000-0000-000000000011', 'ARCH-J-9', 'Fremd',
 '44000000-0000-0000-0000-000000000029', '44000000-0000-0000-0000-000000000004');
insert into public.client_requests (organization_id, client_id, summary) values
('44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000022', 'Heizung kalt');
insert into public.client_follow_ups (
  organization_id, client_id, title, owner_user_id, due_at, created_by, updated_by
) values (
  '44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000023', 'Rückruf',
  '44000000-0000-0000-0000-000000000002', '2037-12-01T08:00:00Z',
  '44000000-0000-0000-0000-000000000001', '44000000-0000-0000-0000-000000000001'
);

-- Runs one statement and requires the named refusal.
create function pg_temp.expect_refusal(p_label text, p_statement text, p_refusal text) returns void
language plpgsql as $$
begin
  begin
    execute p_statement;
  exception when others then
    if sqlerrm is distinct from p_refusal then
      raise exception '% refused with % instead of %', p_label, sqlerrm, p_refusal;
    end if;
    return;
  end;
  raise exception '% was not refused', p_label;
end;
$$;
grant execute on function pg_temp.expect_refusal(text, text, text) to service_role;

-- Browser roles reach neither the history nor the write functions.
do $$
begin
  if has_table_privilege('authenticated', 'public.client_master_events', 'SELECT')
    or has_table_privilege('anon', 'public.client_master_events', 'SELECT')
  then raise exception 'a browser role can read the customer master-data history'; end if;
  if has_function_privilege('authenticated', 'public.set_client_archived(uuid,uuid,uuid,boolean)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.delete_unlinked_client(uuid,uuid,uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.update_client_master(uuid,uuid,uuid,jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.update_client_contact(uuid,uuid,uuid,jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.update_client_site(uuid,uuid,uuid,jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.list_customer_page(uuid,text,integer,integer,boolean)', 'EXECUTE')
  then raise exception 'a browser role can run a customer master-data write function'; end if;
end;
$$;

set local role service_role;

-- A linked customer cannot be deleted by any role or path.
do $$
declare
  v_result jsonb;
begin
  v_result := public.delete_unlinked_client(
    '44000000-0000-0000-0000-000000000002', '44000000-0000-0000-0000-000000000010',
    '44000000-0000-0000-0000-000000000020');
  if v_result is distinct from '{"deleted": false, "links": {"jobs": 1, "projects": 1}}'::jsonb then
    raise exception 'deleting a customer with work did not refuse with its links: %', v_result;
  end if;
  v_result := public.delete_unlinked_client(
    '44000000-0000-0000-0000-000000000002', '44000000-0000-0000-0000-000000000010',
    '44000000-0000-0000-0000-000000000022');
  if v_result -> 'links' is distinct from '{"requests": 1}'::jsonb then
    raise exception 'deleting a customer with a request did not refuse: %', v_result;
  end if;
  v_result := public.delete_unlinked_client(
    '44000000-0000-0000-0000-000000000002', '44000000-0000-0000-0000-000000000010',
    '44000000-0000-0000-0000-000000000023');
  if v_result -> 'links' is distinct from '{"follow_ups": 1}'::jsonb then
    raise exception 'deleting a customer with a follow-up did not refuse: %', v_result;
  end if;
end;
$$;
select pg_temp.expect_refusal('the service role deleting a linked customer directly',
  $sql$delete from public.clients where id = '44000000-0000-0000-0000-000000000020'$sql$,
  'client_has_history');
reset role;
select pg_temp.expect_refusal('the table owner deleting a linked customer directly',
  $sql$delete from public.clients where id = '44000000-0000-0000-0000-000000000022'$sql$,
  'client_has_history');
set local role service_role;
do $$
begin
  if (select count(*) from public.clients
      where id in ('44000000-0000-0000-0000-000000000020', '44000000-0000-0000-0000-000000000022',
                   '44000000-0000-0000-0000-000000000023')) <> 3
    or not exists (select 1 from public.jobs where id = '44000000-0000-0000-0000-000000000051'
      and client_id = '44000000-0000-0000-0000-000000000020')
  then raise exception 'a refused deletion removed a linked customer or detached its work'; end if;
end;
$$;

-- The foreign organization, a field worker and an outsider are refused.
select pg_temp.expect_refusal('archiving another organization''s customer',
  $sql$select public.set_client_archived('44000000-0000-0000-0000-000000000002',
    '44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000029', true)$sql$,
  'client_not_found');
select pg_temp.expect_refusal('a field worker archiving a customer',
  $sql$select public.set_client_archived('44000000-0000-0000-0000-000000000003',
    '44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000020', true)$sql$,
  'not_authorized');
select pg_temp.expect_refusal('an outsider deleting a customer',
  $sql$select public.delete_unlinked_client('44000000-0000-0000-0000-000000000004',
    '44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000021')$sql$,
  'not_authorized');
select pg_temp.expect_refusal('a field worker changing a customer',
  $sql$select public.update_client_master('44000000-0000-0000-0000-000000000003',
    '44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000020', '{"name":"X"}')$sql$,
  'not_authorized');
select pg_temp.expect_refusal('changing another organization''s contact',
  $sql$select public.update_client_contact('44000000-0000-0000-0000-000000000002',
    '44000000-0000-0000-0000-000000000011', '44000000-0000-0000-0000-000000000030', '{"name":"X"}')$sql$,
  'contact_not_found');

-- An unlinked mistaken entry is deleted with its contact.
do $$
declare
  v_result jsonb;
begin
  v_result := public.delete_unlinked_client(
    '44000000-0000-0000-0000-000000000002', '44000000-0000-0000-0000-000000000010',
    '44000000-0000-0000-0000-000000000021');
  if v_result is distinct from '{"deleted": true, "links": {}}'::jsonb
    or exists (select 1 from public.clients where id = '44000000-0000-0000-0000-000000000021')
    or exists (select 1 from public.client_contacts where id = '44000000-0000-0000-0000-000000000031')
  then raise exception 'an unlinked customer was not deleted: %', v_result; end if;
end;
$$;

-- Archive and restore write history with the actor.
do $$
declare
  v_client public.clients;
begin
  v_client := public.set_client_archived(
    '44000000-0000-0000-0000-000000000002', '44000000-0000-0000-0000-000000000010',
    '44000000-0000-0000-0000-000000000020', true);
  if v_client.archived_at is null then raise exception 'archiving did not mark the customer'; end if;
  if not exists (
    select 1 from public.client_master_events event
    where event.client_id = '44000000-0000-0000-0000-000000000020' and event.event_type = 'archived'
      and event.actor_id = '44000000-0000-0000-0000-000000000002'
      and event.contact_id is null and event.site_id is null
  ) then raise exception 'archiving wrote no history entry with its actor'; end if;
  if exists (select 1 from public.client_master_events event
    where event.client_id = '44000000-0000-0000-0000-000000000020' and event.event_type = 'changed')
  then raise exception 'archiving wrote a field change'; end if;
end;
$$;
select pg_temp.expect_refusal('archiving an archived customer',
  $sql$select public.set_client_archived('44000000-0000-0000-0000-000000000002',
    '44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000020', true)$sql$,
  'client_already_archived');

-- An archived customer leaves the default list, stays findable under the
-- archived filter and as a likely duplicate, and keeps its work.
do $$
declare
  v_active jsonb := public.list_customer_page(
    '44000000-0000-0000-0000-000000000010', '', 1, 50, false);
  v_archived jsonb := public.list_customer_page(
    '44000000-0000-0000-0000-000000000010', 'Erika', 1, 50, true);
begin
  if v_active -> 'clients' @> '[{"id": "44000000-0000-0000-0000-000000000020"}]'::jsonb
    or (v_active ->> 'total')::integer is distinct from 2
  then raise exception 'an archived customer stayed in the default customer list: %', v_active; end if;
  if (v_archived ->> 'total')::integer is distinct from 1
    or not v_archived -> 'clients' @> '[{"id": "44000000-0000-0000-0000-000000000020"}]'::jsonb
  then raise exception 'the archived filter did not find the archived customer by its contact: %', v_archived; end if;
  if not exists (
    select 1 from public.find_client_duplicates('44000000-0000-0000-0000-000000000010', '',
      'Neuer Kunde', '030 1111111', '', '', 10) match
    where match.client_id = '44000000-0000-0000-0000-000000000020'
  ) then raise exception 'an archived customer was not found as a likely duplicate'; end if;
  if not exists (select 1 from public.jobs where id = '44000000-0000-0000-0000-000000000051'
    and client_id = '44000000-0000-0000-0000-000000000020')
  then raise exception 'archiving detached the customer''s work'; end if;
end;
$$;

do $$
begin
  perform public.set_client_archived(
    '44000000-0000-0000-0000-000000000001', '44000000-0000-0000-0000-000000000010',
    '44000000-0000-0000-0000-000000000020', false);
  if (select archived_at from public.clients where id = '44000000-0000-0000-0000-000000000020') is not null
    or not exists (
      select 1 from public.client_master_events event
      where event.client_id = '44000000-0000-0000-0000-000000000020' and event.event_type = 'restored'
        and event.actor_id = '44000000-0000-0000-0000-000000000001')
  then raise exception 'restoring did not unmark the customer or wrote no history entry'; end if;
end;
$$;
select pg_temp.expect_refusal('restoring an active customer',
  $sql$select public.set_client_archived('44000000-0000-0000-0000-000000000002',
    '44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000020', false)$sql$,
  'client_not_archived');

-- An identity change writes one entry per field with the old and new value
-- and its actor; a note alone writes none.
do $$
declare
  v_count integer;
begin
  perform public.update_client_master(
    '44000000-0000-0000-0000-000000000002', '44000000-0000-0000-0000-000000000010',
    '44000000-0000-0000-0000-000000000020',
    '{"name": "Hausverwaltung Lindenhof GmbH & Co. KG", "phone": null, "notes": "Schlüssel beim Hausmeister", "client_type": "gewerblich"}');
  select count(*) into v_count from public.client_master_events event
  where event.client_id = '44000000-0000-0000-0000-000000000020' and event.event_type = 'changed';
  if v_count is distinct from 3 then raise exception 'a customer change wrote % field entries instead of 3', v_count; end if;
  if not exists (select 1 from public.client_master_events event
    where event.client_id = '44000000-0000-0000-0000-000000000020'
      and event.actor_id = '44000000-0000-0000-0000-000000000002'
      and event.event_payload = '{"field": "phone", "old": "030 1111111", "new": null}'::jsonb)
    or not exists (select 1 from public.client_master_events event
    where event.client_id = '44000000-0000-0000-0000-000000000020'
      and event.event_payload = '{"field": "name", "old": "Hausverwaltung Lindenhof GmbH", "new": "Hausverwaltung Lindenhof GmbH & Co. KG"}'::jsonb)
  then raise exception 'a customer change did not keep the old and new value with its actor'; end if;
  if exists (select 1 from public.client_master_events event
    where event.client_id = '44000000-0000-0000-0000-000000000020' and event.event_payload ->> 'field' = 'notes')
  then raise exception 'a note change was recorded as an identity change'; end if;
  if (select notes from public.clients where id = '44000000-0000-0000-0000-000000000020')
    is distinct from 'Schlüssel beim Hausmeister'
  then raise exception 'the customer change did not save its note'; end if;
end;
$$;

-- Contacts and sites keep their history too, archiving included.
do $$
begin
  perform public.update_client_contact(
    '44000000-0000-0000-0000-000000000002', '44000000-0000-0000-0000-000000000010',
    '44000000-0000-0000-0000-000000000030', '{"phone": "0171 2222222", "role": "Hausmeisterin"}');
  perform public.update_client_site(
    '44000000-0000-0000-0000-000000000002', '44000000-0000-0000-0000-000000000010',
    '44000000-0000-0000-0000-000000000040', '{"street": "Nordring 4", "is_active": false}');
  if not exists (select 1 from public.client_master_events event
    where event.contact_id = '44000000-0000-0000-0000-000000000030'
      and event.client_id = '44000000-0000-0000-0000-000000000020'
      and event.event_payload = '{"field": "phone", "old": "0171 1111111", "new": "0171 2222222"}'::jsonb)
  then raise exception 'a contact change wrote no history entry'; end if;
  if exists (select 1 from public.client_master_events event
    where event.contact_id = '44000000-0000-0000-0000-000000000030' and event.event_payload ->> 'field' = 'role')
  then raise exception 'a contact role change was recorded as an identity change'; end if;
  if (select count(*) from public.client_master_events event
      where event.site_id = '44000000-0000-0000-0000-000000000040'
        and (event.event_type = 'archived'
          or event.event_payload = '{"field": "street", "old": "Nordring 2", "new": "Nordring 4"}'::jsonb)) <> 2
  then raise exception 'a site change or its archiving wrote no history entry'; end if;
end;
$$;

-- An edit carries the values its form opened with (20271222120207): a colleague's change of
-- another field stays, a change of the same field refuses the whole edit, and the same save
-- sent again writes nothing.
insert into public.client_contacts (id, organization_id, client_id, name, role, phone, notes, is_primary) values
('44000000-0000-0000-0000-000000000034', '44000000-0000-0000-0000-000000000010',
 '44000000-0000-0000-0000-000000000020', 'Petra Pohl', '', '030 3000001', ' Klingel defekt ', true),
('44000000-0000-0000-0000-000000000035', '44000000-0000-0000-0000-000000000010',
 '44000000-0000-0000-0000-000000000020', 'Jan Vogt', null, null, null, false);
insert into public.client_sites (id, organization_id, client_id, name, street, postal_code, city, access_notes) values
('44000000-0000-0000-0000-000000000044', '44000000-0000-0000-0000-000000000010',
 '44000000-0000-0000-0000-000000000020', 'Haus Süd', 'Südring 1', '10115', 'Berlin', 'Türcode 1111'),
('44000000-0000-0000-0000-000000000045', '44000000-0000-0000-0000-000000000010',
 '44000000-0000-0000-0000-000000000020', 'Haus West', null, null, null, null);
create function pg_temp.edit_contact(p_changes jsonb) returns public.client_contacts language sql as $$
  select public.update_client_contact('44000000-0000-0000-0000-000000000002',
    '44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000034', p_changes);
$$;
create function pg_temp.edit_site(p_changes jsonb) returns public.client_sites language sql as $$
  select public.update_client_site('44000000-0000-0000-0000-000000000002',
    '44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000044', p_changes);
$$;
do $$
declare
  v_site public.client_sites;
  v_contact public.client_contacts;
  v_site_events integer;
  v_contact_events integer;
begin
  -- A colleague enters the new door code and makes the other contact the main one.
  perform pg_temp.edit_site('{"access_notes": "Türcode 2222"}');
  perform public.update_client_contact('44000000-0000-0000-0000-000000000002',
    '44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000035', '{"is_primary": true}');

  v_site := pg_temp.edit_site('{"street": "Südring 1", "postal_code": "10117", "city": "Berlin",
    "_expected": {"street": "Südring 1", "postal_code": "10115", "city": "Berlin"}}');
  if v_site.postal_code is distinct from '10117' or v_site.access_notes is distinct from 'Türcode 2222'
  then raise exception 'an address edit did not save, or took back a colleague''s door code: %', v_site; end if;
  v_contact := pg_temp.edit_contact('{"phone": "030 3000002", "_expected": {"phone": "030 3000001"}}');
  if v_contact.phone is distinct from '030 3000002' or v_contact.is_primary is distinct from false
    or (select is_primary from public.client_contacts where id = '44000000-0000-0000-0000-000000000035')
      is distinct from true
  then raise exception 'a phone edit did not save, or moved the main contact: %', v_contact; end if;

  -- The answer was lost: the same save again finds its own values.
  select count(*) into v_site_events from public.client_master_events
  where site_id = '44000000-0000-0000-0000-000000000044';
  select count(*) into v_contact_events from public.client_master_events
  where contact_id = '44000000-0000-0000-0000-000000000034';
  if pg_temp.edit_site('{"street": "Südring 1", "postal_code": "10117", "city": "Berlin",
      "_expected": {"street": "Südring 1", "postal_code": "10115", "city": "Berlin"}}') is distinct from v_site
    or pg_temp.edit_contact('{"phone": "030 3000002", "_expected": {"phone": "030 3000001"}}')
      is distinct from v_contact
  then raise exception 'the same save sent again did not answer with the saved row'; end if;

  -- The same field changed meanwhile: nothing of the edit is written, its other fields included.
  begin
    perform pg_temp.edit_site('{"access_notes": "Türcode 3333", "notes": "Hund im Hof",
      "_expected": {"access_notes": "Türcode 1111", "notes": null}}');
    raise exception 'a site edit over a colleague''s door code was accepted';
  exception when raise_exception then
    if sqlerrm <> 'site_changed' then raise; end if;
  end;
  -- One part of the address changed: the opened address is another one.
  begin
    perform pg_temp.edit_site('{"street": "Südring 1", "postal_code": "10115", "city": "Potsdam",
      "_expected": {"street": "Südring 1", "postal_code": "10115", "city": "Berlin"}}');
    raise exception 'an address edit over a colleague''s postal code was accepted';
  exception when raise_exception then
    if sqlerrm <> 'site_changed' then raise; end if;
  end;
  begin
    perform pg_temp.edit_contact('{"phone": "030 3000003", "role": "Hausmeisterin",
      "_expected": {"phone": "030 3000001", "role": ""}}');
    raise exception 'a contact edit over a colleague''s phone number was accepted';
  exception when raise_exception then
    if sqlerrm <> 'contact_changed' then raise; end if;
  end;
  if (select site from public.client_sites site where site.id = v_site.id) is distinct from v_site
    or (select contact from public.client_contacts contact where contact.id = v_contact.id)
      is distinct from v_contact
    or (select count(*) from public.client_master_events where site_id = v_site.id)
      is distinct from v_site_events
    or (select count(*) from public.client_master_events where contact_id = v_contact.id)
      is distinct from v_contact_events
  then raise exception 'a repeated or refused edit changed the row or its history'; end if;
end;
$$;

-- The Einsatzort and the role there are one value: a colleague moved the contact, so an edit
-- of the role at the old Einsatzort is refused.
do $$
declare
  v_contact public.client_contacts;
begin
  v_contact := pg_temp.edit_contact('{"site_id": "44000000-0000-0000-0000-000000000044", "site_role": "mieter",
    "_expected": {"site_id": null, "site_role": null}}');
  if v_contact.site_role is distinct from 'mieter' then
    raise exception 'linking a contact to an Einsatzort did not save: %', v_contact; end if;
  perform pg_temp.edit_contact('{"site_id": "44000000-0000-0000-0000-000000000045", "site_role": "mieter"}');
  begin
    perform pg_temp.edit_contact('{"site_id": "44000000-0000-0000-0000-000000000044", "site_role": "zugangskontakt",
      "_expected": {"site_id": "44000000-0000-0000-0000-000000000044", "site_role": "mieter"}}');
    raise exception 'a role edit over a colleague''s Einsatzort was accepted';
  exception when raise_exception then
    if sqlerrm <> 'contact_changed' then raise; end if;
  end;
end;
$$;

-- How a value is stored refuses no edit: null, empty and blank text are one value, and
-- blanks around a text do not count.
do $$
declare
  v_contact public.client_contacts;
begin
  v_contact := pg_temp.edit_contact('{"role": "Hausmeisterin", "notes": "Klingel repariert",
    "_expected": {"role": null, "notes": "Klingel defekt"}}');
  if v_contact.role is distinct from 'Hausmeisterin' or v_contact.notes is distinct from 'Klingel repariert'
  then raise exception 'an edit was not saved over an empty and an untrimmed stored text: %', v_contact; end if;
end;
$$;

select pg_temp.expect_refusal('an edit that names no opened value for a changed field',
  $sql$select pg_temp.edit_site('{"notes": "Hund im Hof", "city": "Berlin", "_expected": {"notes": null}}')$sql$,
  'invalid_input');
select pg_temp.expect_refusal('an edit of another organization''s site with its opened value',
  $sql$select public.update_client_site('44000000-0000-0000-0000-000000000004',
    '44000000-0000-0000-0000-000000000011', '44000000-0000-0000-0000-000000000044',
    '{"notes": "Hund im Hof", "_expected": {"notes": null}}')$sql$,
  'site_not_found');
select pg_temp.expect_refusal('a field worker''s edit over a changed value',
  $sql$select public.update_client_contact('44000000-0000-0000-0000-000000000003',
    '44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000034',
    '{"phone": "030 3000003", "_expected": {"phone": "030 3000001"}}')$sql$,
  'not_authorized');

-- An identity change without its history entry is impossible: a direct write
-- outside the functions records the change without an actor.
-- (Each Data API call is its own transaction; this one still holds the actor
-- the calls above named, so it forgets it first.)
select set_config('app.client_actor_id', '', true);
update public.clients set email = 'neu@example.test'
where id = '44000000-0000-0000-0000-000000000020';
update public.client_contacts set name = 'Erika Mustermann'
where id = '44000000-0000-0000-0000-000000000030';
do $$
begin
  if not exists (select 1 from public.client_master_events event
    where event.client_id = '44000000-0000-0000-0000-000000000020' and event.actor_id is null
      and event.event_payload = '{"field": "email", "old": "lindenhof@example.test", "new": "neu@example.test"}'::jsonb)
    or not exists (select 1 from public.client_master_events event
    where event.contact_id = '44000000-0000-0000-0000-000000000030' and event.actor_id is null
      and event.event_payload ->> 'field' = 'name')
  then raise exception 'a direct identity change left no history entry'; end if;
end;
$$;

-- Deleting a contact or site keeps its history: the delete refuses while
-- history exists (a contact or site is archived instead).
select pg_temp.expect_refusal('deleting a contact with history',
  $sql$delete from public.client_contacts where id = '44000000-0000-0000-0000-000000000030'$sql$,
  'update or delete on table "client_contacts" violates foreign key constraint "client_master_events_contact_id_fkey" on table "client_master_events"');
select pg_temp.expect_refusal('deleting a site with history',
  $sql$delete from public.client_sites where id = '44000000-0000-0000-0000-000000000040'$sql$,
  'update or delete on table "client_sites" violates foreign key constraint "client_master_events_site_id_fkey" on table "client_master_events"');

-- An unlinked customer whose contact and site have history is still deleted
-- with them and their history.
do $$
declare
  v_result jsonb;
begin
  insert into public.clients (id, organization_id, name) values
  ('44000000-0000-0000-0000-000000000024', '44000000-0000-0000-0000-000000000010', 'Doppelt angelegt');
  insert into public.client_contacts (id, organization_id, client_id, name) values
  ('44000000-0000-0000-0000-000000000032', '44000000-0000-0000-0000-000000000010',
   '44000000-0000-0000-0000-000000000024', 'Tippfehler');
  insert into public.client_sites (id, organization_id, client_id, name) values
  ('44000000-0000-0000-0000-000000000042', '44000000-0000-0000-0000-000000000010',
   '44000000-0000-0000-0000-000000000024', 'Tippfehler');
  perform public.update_client_contact('44000000-0000-0000-0000-000000000002',
    '44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000032', '{"name": "Korrigiert"}');
  perform public.update_client_site('44000000-0000-0000-0000-000000000002',
    '44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000042', '{"name": "Korrigiert"}');
  v_result := public.delete_unlinked_client('44000000-0000-0000-0000-000000000002',
    '44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000024');
  if v_result ->> 'deleted' is distinct from 'true'
    or exists (select 1 from public.client_master_events where client_id = '44000000-0000-0000-0000-000000000024')
  then raise exception 'an unlinked customer with contact and site history was not deleted: %', v_result; end if;
end;
$$;

-- The history is append-only for every role.
select pg_temp.expect_refusal('rewriting a history entry',
  $sql$update public.client_master_events set event_payload = '{"field": "name"}'
    where client_id = '44000000-0000-0000-0000-000000000020'$sql$,
  'permission denied for table client_master_events');
reset role;
select pg_temp.expect_refusal('the table owner rewriting a history entry',
  $sql$update public.client_master_events set actor_id = null
    where client_id = '44000000-0000-0000-0000-000000000020'$sql$,
  'event_ledger_history_immutable');
select pg_temp.expect_refusal('the table owner deleting a history entry',
  $sql$delete from public.client_master_events where client_id = '44000000-0000-0000-0000-000000000020'$sql$,
  'event_ledger_history_immutable');

-- An address saved before today's input limit, longer than any payload cap,
-- still changes, and its history keeps both complete values.
insert into public.clients (id, organization_id, name, address) values
('44000000-0000-0000-0000-000000000024', '44000000-0000-0000-0000-000000000010',
 'Alte Adresse', repeat('Lindenweg 1, Hinterhaus, ', 1000));
do $$
declare
  v_long text := repeat('Lindenweg 1, Hinterhaus, ', 1000);
begin
  perform public.update_client_master(
    '44000000-0000-0000-0000-000000000002', '44000000-0000-0000-0000-000000000010',
    '44000000-0000-0000-0000-000000000024', '{"address": "Lindenweg 1, 10115 Berlin"}');
  if not exists (select 1 from public.client_master_events event
    where event.client_id = '44000000-0000-0000-0000-000000000024'
      and event.event_payload = jsonb_build_object('field', 'address', 'old', v_long, 'new', 'Lindenweg 1, 10115 Berlin'))
  then raise exception 'a change of an oversized address did not keep both complete values'; end if;
end;
$$;

-- A former Büro user's account can be deleted after their customer edits: the
-- history keeps the change and forgets the actor.
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('44000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'client-history-leaver@example.test', '', now(), '{}',
 '{"first_name":"Ehemals","last_name":"Büro"}', now(), now());
insert into public.organization_members (organization_id, user_id, role) values
('44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000007', 'buero');
select public.update_client_master(
  '44000000-0000-0000-0000-000000000007', '44000000-0000-0000-0000-000000000010',
  '44000000-0000-0000-0000-000000000020', '{"phone": "030 7777777"}');
delete from public.organization_members
where organization_id = '44000000-0000-0000-0000-000000000010'
  and user_id = '44000000-0000-0000-0000-000000000007';
delete from auth.users where id = '44000000-0000-0000-0000-000000000007';
do $$
begin
  if not exists (select 1 from public.client_master_events event
    where event.client_id = '44000000-0000-0000-0000-000000000020'
      and event.actor_id is null
      and event.event_payload ->> 'new' = '030 7777777')
  then raise exception 'deleting a former member''s account did not keep the change without its actor'; end if;
end;
$$;

-- Invoice preferences use the customer's existing grants and manager-only policy.
insert into public.clients (id, organization_id, name) values
('44000000-0000-0000-0000-000000000025', '44000000-0000-0000-0000-000000000010', 'Erika Musterfrau');
do $$
begin
  if not exists (select 1 from public.clients where id = '44000000-0000-0000-0000-000000000025'
    and invoice_email is null and invoice_delivery = 'email')
  then raise exception 'an existing-style customer has no email delivery default'; end if;
  if has_column_privilege('anon', 'public.clients', 'invoice_email', 'SELECT')
    or has_column_privilege('authenticated', 'public.clients', 'invoice_email', 'UPDATE')
  then raise exception 'invoice contact data widened client privileges'; end if;
end;
$$;
set local role service_role;
select public.update_client_master(
  '44000000-0000-0000-0000-000000000002', '44000000-0000-0000-0000-000000000010',
  '44000000-0000-0000-0000-000000000025', '{"invoice_email":" rechnung@lindenhof.example ","invoice_delivery":"post"}');
do $$
begin
  if not exists (select 1 from public.clients where id = '44000000-0000-0000-0000-000000000025'
    and invoice_email = 'rechnung@lindenhof.example' and invoice_delivery = 'post')
  then raise exception 'invoice preferences were not saved and trimmed together'; end if;
  if not exists (select 1 from jsonb_array_elements(public.list_customer_page(
    '44000000-0000-0000-0000-000000000010', 'Erika Musterfrau', 1, 50, false) -> 'clients') client
    where client ->> 'invoiceEmail' = 'rechnung@lindenhof.example' and client ->> 'invoiceDelivery' = 'post')
  then raise exception 'list editing lost the invoice delivery details'; end if;
  if public.read_organization_export_page('44000000-0000-0000-0000-000000000010', 'clients', null, 50)
      -> 'columns' ?| array['invoice_email', 'invoice_delivery']
    or exists (select 1 from jsonb_array_elements(public.read_organization_export_page(
      '44000000-0000-0000-0000-000000000010', 'clients', null, 50) -> 'rows') row
      where row ?| array['invoice_email', 'invoice_delivery'])
  then raise exception 'the previous build receives invoice columns its export dictionary does not know'; end if;
  if not (public.read_organization_export_page_with_invoice_delivery(
    '44000000-0000-0000-0000-000000000010', 'clients', null, 50) -> 'columns' ?& array['invoice_email', 'invoice_delivery'])
    or not exists (select 1 from jsonb_array_elements(public.read_organization_export_page_with_invoice_delivery(
      '44000000-0000-0000-0000-000000000010', 'clients', null, 50) -> 'rows') row
      where row ->> 'invoice_email' = 'rechnung@lindenhof.example' and row ->> 'invoice_delivery' = 'post')
  then raise exception 'the current build loses customer invoice delivery data in its export'; end if;
  if public.read_organization_export_page('44000000-0000-0000-0000-000000000099', 'clients', null, 50)
      -> 'columns' ?| array['invoice_email', 'invoice_delivery']
  then raise exception 'an empty customer export breaks the previous build'; end if;
  if has_function_privilege('authenticated', 'public.read_organization_export_page_with_invoice_delivery(uuid,text,jsonb,integer)', 'execute')
    or has_function_privilege('anon', 'public.read_organization_export_page_with_invoice_delivery(uuid,text,jsonb,integer)', 'execute')
  then raise exception 'the invoice delivery export widened execution grants'; end if;
  if (select count(*) from public.client_master_events where client_id = '44000000-0000-0000-0000-000000000025'
    and event_payload ->> 'field' in ('invoice_email', 'invoice_delivery')
    and actor_id = '44000000-0000-0000-0000-000000000002') <> 2
  then raise exception 'invoice preferences lost their master-data history'; end if;
  begin
    update public.clients set invoice_email = 'not an address' where id = '44000000-0000-0000-0000-000000000025';
    raise exception 'an invalid invoice email was accepted';
  exception when check_violation then null;
  end;
  begin
    update public.clients set invoice_email = repeat('a', 250) || '@example.com' where id = '44000000-0000-0000-0000-000000000025';
    raise exception 'an oversized invoice email was accepted';
  exception when check_violation then null;
  end;
  begin
    update public.clients set invoice_delivery = 'fax' where id = '44000000-0000-0000-0000-000000000025';
    raise exception 'an unknown delivery channel was accepted';
  exception when check_violation then null;
  end;
end;
$$;
select pg_temp.expect_refusal('foreign invoice preferences',
  $q$select public.update_client_master('44000000-0000-0000-0000-000000000001',
    '44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000029',
    '{"invoice_email":"foreign@lindenhof.example"}')$q$, 'client_not_found');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '44000000-0000-0000-0000-000000000003', true);
do $$
begin
  if exists (select invoice_email, invoice_delivery from public.clients)
  then raise exception 'an employee reads customer invoice preferences'; end if;
end;
$$;
select set_config('request.jwt.claim.sub', '44000000-0000-0000-0000-000000000004', true);
do $$
begin
  if exists (select invoice_email, invoice_delivery from public.clients
    where organization_id = '44000000-0000-0000-0000-000000000010')
  then raise exception 'a foreign manager reads customer invoice preferences'; end if;
end;
$$;
select set_config('request.jwt.claim.sub', '44000000-0000-0000-0000-000000000002', true);
do $$
begin
  if not exists (select invoice_email, invoice_delivery from public.clients
    where id = '44000000-0000-0000-0000-000000000025' and invoice_delivery = 'post')
  then raise exception 'Büro cannot read its own customer invoice preferences'; end if;
end;
$$;
reset role;
set local role service_role;
select public.delete_unlinked_client('44000000-0000-0000-0000-000000000001',
  '44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000025');
do $$
begin
  if exists (select 1 from public.clients where id = '44000000-0000-0000-0000-000000000025')
    or exists (select 1 from public.client_master_events where client_id = '44000000-0000-0000-0000-000000000025')
  then raise exception 'customer deletion left invoice delivery personal data'; end if;
end;
$$;
reset role;

-- A customer edit compares only the fields that were changed (20271222120218).
set local role service_role;
do $$
declare
  v_admin uuid := '44000000-0000-0000-0000-000000000001';
  v_office uuid := '44000000-0000-0000-0000-000000000002';
  v_org uuid := '44000000-0000-0000-0000-000000000010';
  v_customer uuid := '44000000-0000-0000-0000-000000000023';
  v_rename jsonb := '{"name":"Alpha","_expected":{"name":"Nur Nachfassen"}}';
  v_saved public.clients;
  v_repeated public.clients;
  v_tuple tid;
  v_bad jsonb;
begin
  -- The previous release saves without opened values. Notes have no history.
  perform public.update_client_master(v_office, v_org, v_customer, '{"notes":"Office"}');
  perform pg_temp.expect_refusal('a stale customer note with a phone change',
    format('select public.update_client_master(%L,%L,%L,%L)', v_admin, v_org, v_customer,
      '{"notes":"Admin","phone":"030 123","_expected":{"notes":null,"phone":null}}'), 'client_changed');
  if not exists (select 1 from public.clients where id = v_customer and notes = 'Office' and phone is null)
    or exists (select 1 from public.client_master_events where client_id = v_customer)
  then raise exception 'a refused note edit changed the customer or its history'; end if;

  v_saved := public.update_client_master(v_office, v_org, v_customer, v_rename);
  select ctid into v_tuple from public.clients where id = v_customer;
  v_repeated := public.update_client_master(v_office, v_org, v_customer, v_rename);
  if v_repeated is distinct from v_saved
    or (select ctid from public.clients where id = v_customer) is distinct from v_tuple
  then raise exception 'a repeated customer save rewrote the row or returned another customer'; end if;
  perform pg_temp.expect_refusal('a stale customer name',
    format('select public.update_client_master(%L,%L,%L,%L)', v_admin, v_org, v_customer,
      '{"name":"Beta","_expected":{"name":"Nur Nachfassen"}}'), 'client_changed');
  if (select name from public.clients where id = v_customer) is distinct from 'Alpha'
    or (select count(*) from public.client_master_events where client_id = v_customer) <> 1
    or not exists (select 1 from public.client_master_events where client_id = v_customer
      and actor_id = v_office and event_payload = '{"field":"name","old":"Nur Nachfassen","new":"Alpha"}'::jsonb)
  then raise exception 'a repeated or refused name edit changed the saved name or its history'; end if;

  -- The other editor saw a blank phone for null. The new name and note stay.
  v_saved := public.update_client_master(v_admin, v_org, v_customer, '{"phone":"030 123","_expected":{"phone":""}}');
  if v_saved.name is distinct from 'Alpha' or v_saved.notes is distinct from 'Office'
    or v_saved.phone is distinct from '030 123'
  then raise exception 'a phone edit lost another customer field or treated null and empty as different'; end if;

  for v_bad in select value from jsonb_array_elements('[null, [], false, 1, "Alpha", {}, {"name":"Alpha","phone":null}]')
  loop
    perform pg_temp.expect_refusal('malformed opened customer values',
      format('select public.update_client_master(%L,%L,%L,%L)', v_admin, v_org, v_customer,
        jsonb_build_object('name', 'Alpha', '_expected', v_bad)), 'invalid_input');
  end loop;
end;
$$;

-- Even a repeat with matching values must pass the actor and organization checks.
select pg_temp.expect_refusal('a field worker repeating a customer edit',
  $q$select public.update_client_master('44000000-0000-0000-0000-000000000003',
    '44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000023',
    '{"name":"Alpha","_expected":{"name":"Alpha"}}')$q$, 'not_authorized');
select pg_temp.expect_refusal('a manager editing in a foreign organization',
  $q$select public.update_client_master('44000000-0000-0000-0000-000000000001',
    '44000000-0000-0000-0000-000000000011', '44000000-0000-0000-0000-000000000029',
    '{"notes":"Admin","_expected":{"notes":null}}')$q$, 'not_authorized');
select pg_temp.expect_refusal('a manager editing a foreign customer',
  $q$select public.update_client_master('44000000-0000-0000-0000-000000000001',
    '44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000029',
    '{"notes":"Admin","_expected":{"notes":null}}')$q$, 'client_not_found');
reset role;

-- Organization teardown still removes linked customers and their history.
delete from public.organizations where id = '44000000-0000-0000-0000-000000000011';
delete from public.organizations where id = '44000000-0000-0000-0000-000000000010';
do $$
begin
  if exists (select 1 from public.clients where organization_id in (
      '44000000-0000-0000-0000-000000000010', '44000000-0000-0000-0000-000000000011'))
    or exists (select 1 from public.client_master_events where organization_id =
      '44000000-0000-0000-0000-000000000010')
  then raise exception 'organization teardown left customers or their history'; end if;
end;
$$;

rollback;
