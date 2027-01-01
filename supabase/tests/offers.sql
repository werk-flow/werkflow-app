-- The office creates an offer for the right customer and recipient, and finds
-- it again (migration 20261210130000_keep_offers_for_the_right_customer_and_recipient.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('38040000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'offer-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('38040000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'offer-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('38040000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'offer-employee@example.test', '', now(), '{}',
 '{"first_name":"Lena","last_name":"Monteurin"}', now(), now()),
('38040000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'offer-outsider@example.test', '', now(), '{}',
 '{"first_name":"Otto","last_name":"Fremd"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('38040000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Angebote', '38040000-0000-4000-8000-000000000001', 'OFFERSQL'),
('38040000-0000-4000-8000-000000000011', 'Fremde Haustechnik Angebote', '38040000-0000-4000-8000-000000000004', 'OFFERSQO');
insert into public.organization_members (organization_id, user_id, role) values
('38040000-0000-4000-8000-000000000010', '38040000-0000-4000-8000-000000000002', 'buero'),
('38040000-0000-4000-8000-000000000010', '38040000-0000-4000-8000-000000000003', 'employee');

-- 20: the customer, 21: its Hausverwaltung, 22: archived, 29: another organization's.
insert into public.clients (id, organization_id, name, client_type, address, archived_at) values
('38040000-0000-4000-8000-000000000020', '38040000-0000-4000-8000-000000000010',
 'WEG Lindenstraße 5', 'gewerblich', 'Lindenstraße 5, 10115 Berlin', null),
('38040000-0000-4000-8000-000000000021', '38040000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin', null),
('38040000-0000-4000-8000-000000000022', '38040000-0000-4000-8000-000000000010',
 'Alte Kundin', 'privat', null, now()),
('38040000-0000-4000-8000-000000000029', '38040000-0000-4000-8000-000000000011',
 'Fremde Kundin', 'privat', null, null);
-- 30: the Hausverwaltung receives its invoices; 31: no role; 32: the customer
-- holds the role itself; 33: the Hausverwaltung's role ended; 39: foreign.
insert into public.client_sites (id, organization_id, client_id, name, street, postal_code, city) values
('38040000-0000-4000-8000-000000000030', '38040000-0000-4000-8000-000000000010',
 '38040000-0000-4000-8000-000000000020', 'Haus Lindenstraße', 'Lindenstraße 5', '10115', 'Berlin'),
('38040000-0000-4000-8000-000000000031', '38040000-0000-4000-8000-000000000010',
 '38040000-0000-4000-8000-000000000020', 'Garage', 'Lindenstraße 7', '10115', 'Berlin'),
('38040000-0000-4000-8000-000000000032', '38040000-0000-4000-8000-000000000010',
 '38040000-0000-4000-8000-000000000020', 'Hinterhaus', 'Lindenstraße 5a', '10115', 'Berlin'),
('38040000-0000-4000-8000-000000000033', '38040000-0000-4000-8000-000000000010',
 '38040000-0000-4000-8000-000000000020', 'Seitenflügel', 'Lindenstraße 5b', '10115', 'Berlin'),
('38040000-0000-4000-8000-000000000039', '38040000-0000-4000-8000-000000000011',
 '38040000-0000-4000-8000-000000000029', 'Fremdes Haus', 'Weg 1', '10115', 'Berlin');
insert into public.client_site_roles (organization_id, site_id, client_id, holder_client_id, role, starts_on, ends_on) values
('38040000-0000-4000-8000-000000000010', '38040000-0000-4000-8000-000000000030',
 '38040000-0000-4000-8000-000000000020', '38040000-0000-4000-8000-000000000021', 'rechnungsempfaenger', null, null),
('38040000-0000-4000-8000-000000000010', '38040000-0000-4000-8000-000000000032',
 '38040000-0000-4000-8000-000000000020', '38040000-0000-4000-8000-000000000020', 'rechnungsempfaenger', null, null),
('38040000-0000-4000-8000-000000000010', '38040000-0000-4000-8000-000000000033',
 '38040000-0000-4000-8000-000000000020', '38040000-0000-4000-8000-000000000021', 'rechnungsempfaenger',
 null, (now() at time zone 'Europe/Berlin')::date - 1);
insert into public.client_contacts (id, organization_id, client_id, name) values
('38040000-0000-4000-8000-000000000040', '38040000-0000-4000-8000-000000000010',
 '38040000-0000-4000-8000-000000000020', 'Erika Musterfrau'),
('38040000-0000-4000-8000-000000000041', '38040000-0000-4000-8000-000000000010',
 '38040000-0000-4000-8000-000000000021', 'Hans Verwalter'),
('38040000-0000-4000-8000-000000000049', '38040000-0000-4000-8000-000000000011',
 '38040000-0000-4000-8000-000000000029', 'Fremder Kontakt');
-- 50: the customer's job, 51: the Hausverwaltung's, 59: another organization's.
insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by) values
('38040000-0000-4000-8000-000000000050', '38040000-0000-4000-8000-000000000010', 'Heizung tauschen',
 'B-80', '38040000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '38040000-0000-4000-8000-000000000002'),
('38040000-0000-4000-8000-000000000051', '38040000-0000-4000-8000-000000000010', 'Zähler ablesen',
 'B-81', '38040000-0000-4000-8000-000000000021', 'nicht_bearbeitet', '38040000-0000-4000-8000-000000000002'),
('38040000-0000-4000-8000-000000000059', '38040000-0000-4000-8000-000000000011', 'Fremder Auftrag',
 'B-89', '38040000-0000-4000-8000-000000000029', 'nicht_bearbeitet', '38040000-0000-4000-8000-000000000004');

create function pg_temp.expect_refusal(p_label text, p_statement text, p_refusal text) returns void
language plpgsql as $$
begin
  begin
    execute p_statement;
  exception when others then
    if sqlerrm is distinct from p_refusal and sqlstate is distinct from p_refusal then
      raise exception '% refused with % (%) instead of %', p_label, sqlerrm, sqlstate, p_refusal;
    end if;
    return;
  end;
  raise exception '% was not refused', p_label;
end;
$$;
grant execute on function pg_temp.expect_refusal(text, text, text) to service_role, authenticated;

-- Grants: the history and every function are server-only; a signed-in role may only select offers.
do $$
declare
  v_role text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    if has_table_privilege(v_role, 'public.offers', 'INSERT')
      or has_table_privilege(v_role, 'public.offers', 'UPDATE')
      or has_table_privilege(v_role, 'public.offers', 'DELETE')
      or has_table_privilege(v_role, 'public.offer_events', 'SELECT')
      or has_table_privilege(v_role, 'public.offer_events', 'INSERT') then
      raise exception '% holds a write or history privilege on offers', v_role;
    end if;
    if has_function_privilege(v_role, 'public.create_offer(uuid,uuid,uuid,text,uuid,uuid,uuid,text,uuid)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.update_offer(uuid,uuid,uuid,integer,uuid,text,uuid,uuid,uuid,date,text,text,uuid)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.list_offer_page(uuid,text,text,uuid,integer,integer)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.get_offer(uuid,uuid)', 'EXECUTE')
      or has_function_privilege(v_role, 'app_private.default_billing_recipient(uuid,uuid,uuid)', 'EXECUTE')
      or has_function_privilege(v_role, 'app_private.lock_office_actor(uuid,uuid)', 'EXECUTE') then
      raise exception '% can execute an offer function', v_role;
    end if;
  end loop;
  if has_table_privilege('anon', 'public.offers', 'SELECT') then
    raise exception 'anon can select offers';
  end if;
  if has_table_privilege('service_role', 'public.offer_events', 'UPDATE')
    or has_table_privilege('service_role', 'public.offer_events', 'DELETE')
    or has_table_privilege('service_role', 'public.offers', 'DELETE') then
    raise exception 'service_role can rewrite offers or their history';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.offers'::regclass)
    or not (select relrowsecurity from pg_class where oid = 'public.offer_events'::regclass) then
    raise exception 'an offer table runs without RLS';
  end if;
end;
$$;

-- The default recipient is the Auftraggeber, whatever the Objekt records
-- (migration 20271001180000_default_the_recipient_to_the_auftraggeber.sql).
do $$
declare
  v_org constant uuid := '38040000-0000-4000-8000-000000000010';
  v_client constant uuid := '38040000-0000-4000-8000-000000000020';
  v_site uuid;
  v_default record;
begin
  foreach v_site in array array['38040000-0000-4000-8000-000000000030', '38040000-0000-4000-8000-000000000031',
    '38040000-0000-4000-8000-000000000032', '38040000-0000-4000-8000-000000000033', null]::uuid[] loop
    v_default := app_private.default_billing_recipient(v_org, v_client, v_site);
    if v_default.recipient_client_id is distinct from v_client or v_default.source is distinct from 'auftraggeber' then
      raise exception 'the default recipient at Objekt % is not the Auftraggeber: %', v_site, v_default;
    end if;
  end loop;
end;
$$;

-- The work trigger takes the same rule: a job at an Objekt whose payer is a
-- Hausverwaltung bills its Auftraggeber.
insert into public.jobs (id, organization_id, title, job_number, client_id, site_id, status, created_by) values
('38040000-0000-4000-8000-000000000052', '38040000-0000-4000-8000-000000000010', 'Haus entlüften',
 'B-82', '38040000-0000-4000-8000-000000000020', '38040000-0000-4000-8000-000000000030',
 'nicht_bearbeitet', '38040000-0000-4000-8000-000000000002');
do $$
begin
  if not exists (select 1 from public.work_billing_parties party
    where party.organization_id = '38040000-0000-4000-8000-000000000010'
      and party.job_id = '38040000-0000-4000-8000-000000000052' and party.version = 1
      and party.source = 'auftraggeber' and party.recipient_client_id = '38040000-0000-4000-8000-000000000020') then
    raise exception 'the work default at an Objekt with a Hausverwaltung as payer is not the Auftraggeber';
  end if;
end;
$$;

-- The Objekt's recorded Rechnungsempfänger, the forms' one-click choice: the
-- current holder, the customer itself when it holds the role, none for an
-- ended role or none at all. Another organization's Objekt is refused, and
-- no browser role runs the read.
do $$
declare
  v_org constant uuid := '38040000-0000-4000-8000-000000000010';
begin
  if public.get_site_billing_recipient(v_org, '38040000-0000-4000-8000-000000000030')
      is distinct from '{"recipient": {"id": "38040000-0000-4000-8000-000000000021", "name": "Hausverwaltung Lindenhof GmbH"}}'::jsonb
    or public.get_site_billing_recipient(v_org, '38040000-0000-4000-8000-000000000032') -> 'recipient' ->> 'id'
      is distinct from '38040000-0000-4000-8000-000000000020'
    or public.get_site_billing_recipient(v_org, '38040000-0000-4000-8000-000000000033')
      is distinct from '{"recipient": null}'::jsonb
    or public.get_site_billing_recipient(v_org, '38040000-0000-4000-8000-000000000031')
      is distinct from '{"recipient": null}'::jsonb then
    raise exception 'the Objekt''s recorded Rechnungsempfänger read wrong';
  end if;
  if has_function_privilege('authenticated', 'public.get_site_billing_recipient(uuid,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.get_site_billing_recipient(uuid,uuid)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.get_site_billing_recipient(uuid,uuid)', 'EXECUTE') then
    raise exception 'the Objekt''s Rechnungsempfänger read is open to a browser role or closed to the server';
  end if;
end;
$$;
select pg_temp.expect_refusal('another organization''s Objekt read for its Rechnungsempfänger',
  $sql$select public.get_site_billing_recipient('38040000-0000-4000-8000-000000000010', '38040000-0000-4000-8000-000000000039')$sql$,
  'site_not_found');

set local role service_role;

-- Create: the next number, the Auftraggeber as recipient at an Objekt with another payer, 30 days without a profile, the actor responsible.
select public.create_offer('38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
  '38040000-0000-4000-8000-000000000101', '  Heizungstausch  ', '38040000-0000-4000-8000-000000000020',
  '38040000-0000-4000-8000-000000000030', '38040000-0000-4000-8000-000000000040', 'job',
  '38040000-0000-4000-8000-000000000050');
create temp table ids on commit drop as
select id as first_offer from public.offers
where organization_id = '38040000-0000-4000-8000-000000000010';
grant select on ids to service_role, authenticated;

do $$
declare
  v_offer public.offers;
  v_year text := to_char(timezone('Europe/Berlin', now()), 'YYYY');
begin
  select * into v_offer from public.offers where id = (select first_offer from ids);
  if v_offer.offer_number is distinct from 'ANG-' || v_year || '-001'
    or v_offer.title is distinct from 'Heizungstausch'
    or v_offer.status is distinct from 'entwurf'
    or v_offer.recipient_client_id is distinct from '38040000-0000-4000-8000-000000000020'::uuid
    or v_offer.recipient_is_default is distinct from true
    or v_offer.valid_until is distinct from (now() at time zone 'Europe/Berlin')::date + 30
    or v_offer.owner_user_id is distinct from '38040000-0000-4000-8000-000000000002'::uuid
    or v_offer.job_id is distinct from '38040000-0000-4000-8000-000000000050'::uuid
    or v_offer.version is distinct from 1 then
    raise exception 'the created offer is %', to_jsonb(v_offer);
  end if;
  if (select count(*) from public.offer_events where organization_id = '38040000-0000-4000-8000-000000000010'
      and offer_id = v_offer.id and event_type = 'created' and status = 'entwurf') is distinct from 1::bigint then
    raise exception 'the create wrote no created event';
  end if;
end;
$$;

-- A retried create under the same key returns the first offer and writes nothing.
do $$
begin
  if public.create_offer('38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
      '38040000-0000-4000-8000-000000000101', 'Heizungstausch', '38040000-0000-4000-8000-000000000020',
      null, null, null, null) is distinct from (select first_offer from ids)
    or (select count(*) from public.offers where organization_id = '38040000-0000-4000-8000-000000000010') is distinct from 1::bigint
    or (select count(*) from public.offer_events where organization_id = '38040000-0000-4000-8000-000000000010') is distinct from 1::bigint then
    raise exception 'a retried create wrote a second offer';
  end if;
end;
$$;

-- Without an Objekt the customer receives the invoice; the company profile sets validity and texts.
reset role;
insert into public.company_document_profiles (organization_id, offer_validity_days, offer_opening_text, offer_closing_text)
values ('38040000-0000-4000-8000-000000000010', 14, 'Vielen Dank für deine Anfrage.', 'Wir freuen uns auf den Auftrag.');
set local role service_role;
do $$
declare
  v_offer_id uuid;
  v_offer public.offers;
begin
  v_offer_id := public.create_offer(
    '38040000-0000-4000-8000-000000000001', '38040000-0000-4000-8000-000000000010',
    '38040000-0000-4000-8000-000000000102', 'Wartung Therme', '38040000-0000-4000-8000-000000000020',
    null, null, null, null);
  select * into v_offer from public.offers where id = v_offer_id;
  if v_offer.offer_number is distinct from 'ANG-' || to_char(timezone('Europe/Berlin', now()), 'YYYY') || '-002'
    or v_offer.recipient_client_id is distinct from '38040000-0000-4000-8000-000000000020'::uuid
    or v_offer.valid_until is distinct from (now() at time zone 'Europe/Berlin')::date + 14
    or v_offer.opening_text is distinct from 'Vielen Dank für deine Anfrage.'
    or v_offer.closing_text is distinct from 'Wir freuen uns auf den Auftrag.' then
    raise exception 'the second offer is %', to_jsonb(v_offer);
  end if;
end;
$$;

-- Refusals write nothing: another organization's customer, Objekt, contact or
-- work, another customer's Objekt or work, an archived customer, and an
-- actor without the office role in the organization.
select pg_temp.expect_refusal(label, format(
  'select public.create_offer(%L, %L, gen_random_uuid(), ''Titel'', %L, %L, %L, %L, %L)',
  actor, org, client, site, contact, work_kind, work_id), refusal)
from (values
  ('foreign customer', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   '38040000-0000-4000-8000-000000000029', null, null, null, null, 'client_not_found'),
  ('foreign Objekt', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   '38040000-0000-4000-8000-000000000020', '38040000-0000-4000-8000-000000000039', null, null, null, 'site_not_found'),
  ('another customer''s Objekt', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   '38040000-0000-4000-8000-000000000021', '38040000-0000-4000-8000-000000000030', null, null, null, 'site_not_found'),
  ('foreign contact', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   '38040000-0000-4000-8000-000000000020', null, '38040000-0000-4000-8000-000000000049', null, null, 'contact_not_found'),
  ('another customer''s contact', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   '38040000-0000-4000-8000-000000000020', null, '38040000-0000-4000-8000-000000000041', null, null, 'contact_not_found'),
  ('foreign job', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   '38040000-0000-4000-8000-000000000020', null, null, 'job', '38040000-0000-4000-8000-000000000059', 'work_not_found'),
  ('another customer''s job', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   '38040000-0000-4000-8000-000000000020', null, null, 'job', '38040000-0000-4000-8000-000000000051', 'work_not_found'),
  ('archived customer', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   '38040000-0000-4000-8000-000000000022', null, null, null, null, 'client_archived'),
  ('employee', '38040000-0000-4000-8000-000000000003', '38040000-0000-4000-8000-000000000010',
   '38040000-0000-4000-8000-000000000020', null, null, null, null, 'not_authorized'),
  ('outsider', '38040000-0000-4000-8000-000000000004', '38040000-0000-4000-8000-000000000010',
   '38040000-0000-4000-8000-000000000020', null, null, null, null, 'not_authorized'),
  ('Büro in the foreign organization', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000011',
   '38040000-0000-4000-8000-000000000029', null, null, null, null, 'not_authorized')
) as refused(label, actor, org, client, site, contact, work_kind, work_id, refusal);

do $$
begin
  if (select count(*) from public.offers where organization_id in (
      '38040000-0000-4000-8000-000000000010', '38040000-0000-4000-8000-000000000011')) is distinct from 2::bigint
    or (select count(*) from public.offer_events where organization_id in (
      '38040000-0000-4000-8000-000000000010', '38040000-0000-4000-8000-000000000011')) is distinct from 2::bigint then
    raise exception 'a refused create wrote rows';
  end if;
end;
$$;

-- Another organization's offer, and a sent one as a later release writes it.
reset role;
insert into public.offers (id, organization_id, offer_number, title, status, client_id, recipient_client_id, valid_until)
values
('38040000-0000-4000-8000-000000000060', '38040000-0000-4000-8000-000000000011', 'ANG-2037-001',
 'Fremdes Angebot', 'entwurf', '38040000-0000-4000-8000-000000000029', '38040000-0000-4000-8000-000000000029', '2037-12-31'),
('38040000-0000-4000-8000-000000000061', '38040000-0000-4000-8000-000000000010', 'ANG-2037-001',
 'Gesendetes Angebot', 'gesendet', '38040000-0000-4000-8000-000000000021', '38040000-0000-4000-8000-000000000021', '2037-12-31');

-- The header changes (migration 20261230110000_change_the_header_of_a_draft_offer.sql).
-- A savepoint keeps the offers as created for the reads below.
savepoint offer_header;
set local role service_role;
create function pg_temp.save_header(
  p_actor uuid, p_offer uuid, p_version integer, p_key uuid, p_title text, p_site uuid, p_contact uuid,
  p_recipient uuid, p_owner uuid
) returns integer language sql as $$
  select (public.update_offer(p_actor, '38040000-0000-4000-8000-000000000010', p_offer, p_version, p_key,
    p_title, p_site, p_contact, p_recipient, '2037-06-30', 'Hallo', 'Viele Grüße', p_owner) ->> 'version')::integer;
$$;
create function pg_temp.header_events() returns bigint language sql as $$
  select count(*) from public.offer_events
  where organization_id = '38040000-0000-4000-8000-000000000010' and event_type = 'changed';
$$;

savepoint offer_owner;
reset role;
insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at)
select organization_id, id, 'suspended', now() from public.employee_records
where organization_id = '38040000-0000-4000-8000-000000000010' and user_id = '38040000-0000-4000-8000-000000000002';
set local role service_role;
do $$
declare
  v_org constant uuid := '38040000-0000-4000-8000-000000000010';
  v_admin constant uuid := '38040000-0000-4000-8000-000000000001';
  v_office constant uuid := '38040000-0000-4000-8000-000000000002';
  v_id uuid := (select first_offer from ids);
begin
  perform pg_temp.save_header(v_admin, v_id, 1, gen_random_uuid(), 'Heizung prüfen', null, null, null, v_office);
  if not exists (select 1 from public.offers where organization_id = v_org and id = v_id
      and title = 'Heizung prüfen' and owner_user_id = v_office and version = 2) then
    raise exception 'an unrelated edit lost the suspended offer owner or the new title';
  end if;
  perform pg_temp.save_header(v_admin, v_id, 2, gen_random_uuid(), 'Heizung prüfen', null, null, null, v_admin);
  if not exists (select 1 from public.offers where organization_id = v_org and id = v_id
      and owner_user_id = v_admin and version = 3) then
    raise exception 'the offer did not move to the active admin';
  end if;
  perform pg_temp.expect_refusal('reassigning an offer to a suspended member', format(
    'select pg_temp.save_header(%L,%L,3,gen_random_uuid(),%L,null,null,null,%L)',
    v_admin, v_id, 'Heizung prüfen', v_office), 'owner_not_found');
end;
$$;
rollback to savepoint offer_owner;

-- A save writes the header and its history row with each changed field in
-- one call: the default recipient stays the customer at the Garage, as it was
-- at the Haus with its Hausverwaltung, so the recipient is no changed field.
do $$
declare
  v_offer public.offers;
  v_event public.offer_events;
begin
  if pg_temp.save_header('38040000-0000-4000-8000-000000000002', (select first_offer from ids), 1,
      '38040000-0000-4000-8000-000000000201', '  Heizungstausch Altbau  ', '38040000-0000-4000-8000-000000000031',
      '38040000-0000-4000-8000-000000000040', null, '38040000-0000-4000-8000-000000000001') is distinct from 2 then
    raise exception 'the first save did not answer version 2';
  end if;
  select * into v_offer from public.offers where id = (select first_offer from ids);
  if v_offer.title is distinct from 'Heizungstausch Altbau'
    or v_offer.site_id is distinct from '38040000-0000-4000-8000-000000000031'::uuid
    or v_offer.recipient_client_id is distinct from '38040000-0000-4000-8000-000000000020'::uuid
    or v_offer.recipient_is_default is distinct from true
    or v_offer.valid_until is distinct from '2037-06-30'::date
    or v_offer.opening_text is distinct from 'Hallo' or v_offer.closing_text is distinct from 'Viele Grüße'
    or v_offer.owner_user_id is distinct from '38040000-0000-4000-8000-000000000001'::uuid
    or v_offer.client_id is distinct from '38040000-0000-4000-8000-000000000020'::uuid
    or v_offer.job_id is distinct from '38040000-0000-4000-8000-000000000050'::uuid
    or v_offer.updated_by is distinct from '38040000-0000-4000-8000-000000000002'::uuid
    or v_offer.version is distinct from 2 then
    raise exception 'the saved header is %', to_jsonb(v_offer);
  end if;
  select * into v_event from public.offer_events
  where attempt_key = '38040000-0000-4000-8000-000000000201';
  if v_event.event_type is distinct from 'changed' or v_event.version is distinct from 2
    or v_event.status is distinct from 'entwurf'
    or v_event.offer_id is distinct from v_offer.id
    or v_event.actor_id is distinct from '38040000-0000-4000-8000-000000000002'::uuid
    or v_event.payload -> 'title' is distinct from '{"old": "Heizungstausch", "new": "Heizungstausch Altbau"}'::jsonb
    or v_event.payload ? 'recipient_client_id'
    or v_event.payload ? 'recipient_is_default' or v_event.payload ? 'contact_id' then
    raise exception 'the history row of the save is %', to_jsonb(v_event);
  end if;
end;
$$;

-- A retried save under the same key answers its version and writes nothing.
do $$
begin
  if pg_temp.save_header('38040000-0000-4000-8000-000000000002', (select first_offer from ids), 1,
      '38040000-0000-4000-8000-000000000201', 'Heizungstausch Altbau', '38040000-0000-4000-8000-000000000031',
      '38040000-0000-4000-8000-000000000040', null, '38040000-0000-4000-8000-000000000001') is distinct from 2
    or pg_temp.header_events() is distinct from 1::bigint
    or (select version from public.offers where id = (select first_offer from ids)) is distinct from 2 then
    raise exception 'a retried save wrote again';
  end if;
end;
$$;

-- A save from a form filled at an older version is refused and changes nothing.
select pg_temp.expect_refusal('a stale save', format(
  'select pg_temp.save_header(''38040000-0000-4000-8000-000000000002'', %L, 1, gen_random_uuid(), ''Überholt'', null, null, null, ''38040000-0000-4000-8000-000000000002'')',
  (select first_offer from ids)), 'offer_changed');
do $$
begin
  if pg_temp.header_events() is distinct from 1::bigint
    or (select title from public.offers where id = (select first_offer from ids)) is distinct from 'Heizungstausch Altbau' then
    raise exception 'a stale save wrote';
  end if;
end;
$$;

-- A named recipient stays named; a save that changes nothing writes nothing.
do $$
declare
  v_offer public.offers;
begin
  perform pg_temp.save_header('38040000-0000-4000-8000-000000000002', (select first_offer from ids), 2,
    gen_random_uuid(), 'Heizungstausch Altbau', null, null, '38040000-0000-4000-8000-000000000021',
    '38040000-0000-4000-8000-000000000002');
  select * into v_offer from public.offers where id = (select first_offer from ids);
  if v_offer.recipient_client_id is distinct from '38040000-0000-4000-8000-000000000021'::uuid
    or v_offer.recipient_is_default is distinct from false or v_offer.site_id is not null
    or v_offer.contact_id is not null or v_offer.version is distinct from 3 then
    raise exception 'the named recipient saved as %', to_jsonb(v_offer);
  end if;
  if (select payload -> 'contact_id' from public.offer_events
      where offer_id = v_offer.id and event_type = 'changed' and version = 3)
    is distinct from '{"old": "38040000-0000-4000-8000-000000000040", "new": null}'::jsonb then
    raise exception 'the history of the cleared contact is missing';
  end if;
  if pg_temp.save_header('38040000-0000-4000-8000-000000000002', (select first_offer from ids), 3,
      gen_random_uuid(), 'Heizungstausch Altbau', null, null, '38040000-0000-4000-8000-000000000021',
      '38040000-0000-4000-8000-000000000002') is distinct from 3
    or pg_temp.header_events() is distinct from 2::bigint then
    raise exception 'a save without a change wrote';
  end if;
end;
$$;

-- Refusals write nothing: another organization's offer, Objekt, contact or
-- recipient, another customer's contact, an archived recipient, a sent offer,
-- a responsible person outside the office, an actor without the office role
-- in the organization, and a missing title.
select pg_temp.expect_refusal(label, format(
  'select public.update_offer(%L, %L, %L, %s, gen_random_uuid(), %L, %L, %L, %L, ''2037-06-30'', '''', '''', %L)',
  actor, org, offer, version, title, site, contact, recipient, owner), refusal)
from (select first_offer as draft from ids) mine,
  lateral (values
  ('foreign offer', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   '38040000-0000-4000-8000-000000000060'::uuid, 1, 'Titel', null, null, null, '38040000-0000-4000-8000-000000000002', 'offer_not_found'),
  ('sent offer', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   '38040000-0000-4000-8000-000000000061'::uuid, 1, 'Titel', null, null, null, '38040000-0000-4000-8000-000000000002', 'offer_not_editable'),
  ('foreign Objekt', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   mine.draft, 3, 'Titel', '38040000-0000-4000-8000-000000000039', null, null, '38040000-0000-4000-8000-000000000002', 'site_not_found'),
  ('foreign contact', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   mine.draft, 3, 'Titel', null, '38040000-0000-4000-8000-000000000049', null, '38040000-0000-4000-8000-000000000002', 'contact_not_found'),
  ('another customer''s contact', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   mine.draft, 3, 'Titel', null, '38040000-0000-4000-8000-000000000041', null, '38040000-0000-4000-8000-000000000002', 'contact_not_found'),
  ('foreign recipient', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   mine.draft, 3, 'Titel', null, null, '38040000-0000-4000-8000-000000000029', '38040000-0000-4000-8000-000000000002', 'recipient_not_found'),
  ('archived recipient', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   mine.draft, 3, 'Titel', null, null, '38040000-0000-4000-8000-000000000022', '38040000-0000-4000-8000-000000000002', 'recipient_archived'),
  ('employee responsible', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   mine.draft, 3, 'Titel', null, null, null, '38040000-0000-4000-8000-000000000003', 'owner_not_found'),
  ('outsider responsible', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   mine.draft, 3, 'Titel', null, null, null, '38040000-0000-4000-8000-000000000004', 'owner_not_found'),
  ('employee', '38040000-0000-4000-8000-000000000003', '38040000-0000-4000-8000-000000000010',
   mine.draft, 3, 'Titel', null, null, null, '38040000-0000-4000-8000-000000000002', 'not_authorized'),
  ('outsider', '38040000-0000-4000-8000-000000000004', '38040000-0000-4000-8000-000000000010',
   mine.draft, 3, 'Titel', null, null, null, '38040000-0000-4000-8000-000000000002', 'not_authorized'),
  ('Büro in the foreign organization', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000011',
   '38040000-0000-4000-8000-000000000060'::uuid, 1, 'Titel', null, null, null, '38040000-0000-4000-8000-000000000002', 'not_authorized'),
  ('blank title', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   mine.draft, 3, '   ', null, null, null, '38040000-0000-4000-8000-000000000002', 'invalid_input')
) as refused(label, actor, org, offer, version, title, site, contact, recipient, owner, refusal);
do $$
begin
  if pg_temp.header_events() is distinct from 2::bigint
    or (select version from public.offers where id = (select first_offer from ids)) is distinct from 3
    or (select title from public.offers where id = '38040000-0000-4000-8000-000000000060') is distinct from 'Fremdes Angebot' then
    raise exception 'a refused save wrote';
  end if;
end;
$$;

-- A kept recipient that was archived and a kept responsible person who left
-- the office do not stop an unrelated change.
reset role;
update public.clients set archived_at = now() where id = '38040000-0000-4000-8000-000000000021';
update public.organization_members set role = 'employee'
where organization_id = '38040000-0000-4000-8000-000000000010' and user_id = '38040000-0000-4000-8000-000000000002';
set local role service_role;
do $$
begin
  if pg_temp.save_header('38040000-0000-4000-8000-000000000001', (select first_offer from ids), 3,
      gen_random_uuid(), 'Heizungstausch Neubau', null, null, '38040000-0000-4000-8000-000000000021',
      '38040000-0000-4000-8000-000000000002') is distinct from 4 then
    raise exception 'a kept archived recipient or former office member stopped the save';
  end if;
end;
$$;
rollback to savepoint offer_header;

-- An offer whose recorded default recipient is its Objekt's Hausverwaltung,
-- as the rule before 20271001180000 wrote it, keeps it through a save that
-- sends no recipient with the same Einsatzort, as the previous build's form
-- does; a changed Einsatzort derives the default again: the customer.
savepoint offer_legacy_recipient;
update public.offers set recipient_client_id = '38040000-0000-4000-8000-000000000021'
where organization_id = '38040000-0000-4000-8000-000000000010' and id = (select first_offer from ids);
set local role service_role;
do $$
declare
  v_offer public.offers;
begin
  perform public.update_offer('38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
    (select first_offer from ids), 1, gen_random_uuid(), 'Heizungstausch Altbau',
    '38040000-0000-4000-8000-000000000030', '38040000-0000-4000-8000-000000000040', null, '2037-06-30', '', '',
    '38040000-0000-4000-8000-000000000002');
  select * into v_offer from public.offers where id = (select first_offer from ids);
  if v_offer.title is distinct from 'Heizungstausch Altbau' or v_offer.version is distinct from 2
    or v_offer.recipient_client_id is distinct from '38040000-0000-4000-8000-000000000021'::uuid
    or v_offer.recipient_is_default is distinct from true then
    raise exception 'a save without a recipient replaced the recorded default recipient of an offer: %', to_jsonb(v_offer);
  end if;
  perform public.update_offer('38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
    (select first_offer from ids), 2, gen_random_uuid(), 'Heizungstausch Altbau',
    '38040000-0000-4000-8000-000000000031', '38040000-0000-4000-8000-000000000040', null, '2037-06-30', '', '',
    '38040000-0000-4000-8000-000000000002');
  select * into v_offer from public.offers where id = (select first_offer from ids);
  if v_offer.recipient_client_id is distinct from '38040000-0000-4000-8000-000000000020'::uuid
    or v_offer.recipient_is_default is distinct from true then
    raise exception 'a changed Einsatzort kept the old Objekt''s Hausverwaltung as the default: %', to_jsonb(v_offer);
  end if;
end;
$$;
reset role;
rollback to savepoint offer_legacy_recipient;

-- Titel and Positionen (migration 20270201090000_write_titel_and_positionen_into_an_offer.sql).
savepoint offer_content;

-- Grants: the content and its save are server-only; no signed-in role reads a line.
do $$
declare
  v_role text;
  v_table text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    foreach v_table in array array['public.offer_sections', 'public.offer_positions'] loop
      if has_table_privilege(v_role, v_table, 'SELECT') or has_table_privilege(v_role, v_table, 'INSERT')
        or has_table_privilege(v_role, v_table, 'UPDATE') or has_table_privilege(v_role, v_table, 'DELETE') then
        raise exception '% holds a privilege on %', v_role, v_table;
      end if;
    end loop;
    if has_function_privilege(v_role, 'public.save_offer_content(uuid,uuid,uuid,integer,uuid,jsonb,jsonb)', 'EXECUTE') then
      raise exception '% can execute save_offer_content', v_role;
    end if;
  end loop;
  if has_table_privilege('service_role', 'public.offer_positions', 'UPDATE')
    or has_table_privilege('service_role', 'public.offer_positions', 'DELETE')
    or has_table_privilege('service_role', 'public.offer_sections', 'UPDATE') then
    raise exception 'service_role can change offer positions outside the save';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.offer_sections'::regclass)
    or not (select relrowsecurity from pg_class where oid = 'public.offer_positions'::regclass) then
    raise exception 'an offer content table runs without RLS';
  end if;
end;
$$;

set local role service_role;
create function pg_temp.save_content(
  p_actor uuid, p_offer uuid, p_version integer, p_key uuid, p_sections jsonb, p_totals jsonb
) returns integer language sql as $$
  select (public.save_offer_content(p_actor, '38040000-0000-4000-8000-000000000010', p_offer, p_version, p_key,
    p_sections, p_totals) ->> 'contentVersion')::integer;
$$;
create function pg_temp.content_events() returns bigint language sql as $$
  select count(*) from public.offer_events
  where organization_id = '38040000-0000-4000-8000-000000000010' and event_type = 'content_changed';
$$;
-- Two Titel with the amounts lib/offers/amounts.test.ts computes for them.
create function pg_temp.installation() returns jsonb language sql as $$
  select '[
    {"title": " Heizung ", "netCents": 432379, "positions": [
      {"kind": "free", "name": "Gas-Brennwerttherme", "description": "", "quantity": "1", "unit": "piece",
       "unitLabel": "Stk", "unitPriceCents": 425000, "priceQuantity": 1, "taxRateBasisPoints": 1900, "amountCents": 425000},
      {"kind": "free", "name": "Kupferrohr 15 mm", "description": "", "quantity": "2.125", "unit": "meter",
       "unitLabel": "m", "unitPriceCents": 1249, "priceQuantity": 1, "taxRateBasisPoints": 1900, "amountCents": 2654},
      {"kind": "free", "name": "Rohrschellen", "description": "", "quantity": "250", "unit": "piece",
       "unitLabel": "Stk", "unitPriceCents": 1890, "priceQuantity": 100, "taxRateBasisPoints": 1900, "amountCents": 4725},
      {"kind": "text", "name": "Hinweis", "description": "Die Altanlage bleibt in Betrieb."}]},
    {"title": "Nachlass und Zubehör", "netCents": -12005, "positions": [
      {"kind": "free", "name": "Nachlass", "description": "", "quantity": "-1", "unit": "flat_rate",
       "unitLabel": "psch", "unitPriceCents": 15000, "priceQuantity": 1, "taxRateBasisPoints": 1900, "amountCents": -15000},
      {"kind": "free", "name": "Wartungsheft", "description": "", "quantity": "1", "unit": "piece",
       "unitLabel": "Stk", "unitPriceCents": 2995, "priceQuantity": 1, "taxRateBasisPoints": 700, "amountCents": 2995}]}
  ]'::jsonb;
$$;

-- A save stores the Titel and Positionen in order with their amounts and the
-- totals, and writes its history row, in one call; the header version stays.
do $$
declare
  v_offer public.offers;
  v_event public.offer_events;
begin
  if pg_temp.save_content('38040000-0000-4000-8000-000000000002', (select first_offer from ids), 1,
      '38040000-0000-4000-8000-000000000301', pg_temp.installation(),
      '{"netCents": 420374, "taxCents": 79512, "grossCents": 499886}') is distinct from 2 then
    raise exception 'the first content save did not answer content version 2';
  end if;
  select * into v_offer from public.offers where id = (select first_offer from ids);
  if v_offer.net_cents is distinct from 420374::bigint or v_offer.tax_cents is distinct from 79512::bigint
    or v_offer.gross_cents is distinct from 499886::bigint or v_offer.content_version is distinct from 2
    or v_offer.version is distinct from 1
    or v_offer.updated_by is distinct from '38040000-0000-4000-8000-000000000002'::uuid then
    raise exception 'the offer after the content save is %', to_jsonb(v_offer);
  end if;
  if (select array_agg(section.title || ':' || section.position || ':' || section.net_cents order by section.position)
      from public.offer_sections section where section.offer_id = v_offer.id)
    is distinct from array['Heizung:1:432379', 'Nachlass und Zubehör:2:-12005'] then
    raise exception 'the stored Titel are wrong';
  end if;
  if (select array_agg(line.position || ':' || line.kind || ':' || coalesce(line.quantity::text, '-') || ':'
        || coalesce(line.unit_label, '-') || ':' || coalesce(line.amount_cents::text, '-')
        order by section.position, line.position)
      from public.offer_positions line join public.offer_sections section on section.id = line.section_id
      where line.offer_id = v_offer.id)
    is distinct from array['1:free:1.000:Stk:425000', '2:free:2.125:m:2654', '3:free:250.000:Stk:4725',
      '4:text:-:-:-', '1:free:-1.000:psch:-15000', '2:free:1.000:Stk:2995'] then
    raise exception 'the stored Positionen are wrong';
  end if;
  select * into v_event from public.offer_events where attempt_key = '38040000-0000-4000-8000-000000000301';
  if v_event.event_type is distinct from 'content_changed' or v_event.offer_id is distinct from v_offer.id
    or v_event.actor_id is distinct from '38040000-0000-4000-8000-000000000002'::uuid
    or v_event.payload is distinct from '{"contentVersion": 2, "sectionCount": 2, "positionCount": 6,
      "grossCentsBefore": 0, "grossCents": 499886}'::jsonb then
    raise exception 'the history row of the content save is %', to_jsonb(v_event);
  end if;
  if (public.get_offer('38040000-0000-4000-8000-000000000010', v_offer.id) -> 'sections' -> 0 -> 'positions' -> 1)
      is distinct from '{"kind": "free", "name": "Kupferrohr 15 mm", "description": "", "quantity": "2.125",
        "unit": "meter", "unitPriceCents": 1249, "priceQuantity": 1, "taxRateBasisPoints": 1900,
        "source": null}'::jsonb
    or (public.get_offer('38040000-0000-4000-8000-000000000010', v_offer.id) ->> 'contentVersion') is distinct from '2' then
    raise exception 'the offer reads its content as %', public.get_offer('38040000-0000-4000-8000-000000000010', v_offer.id);
  end if;
end;
$$;

-- A retried save under the same key answers its content version and writes nothing.
do $$
begin
  if pg_temp.save_content('38040000-0000-4000-8000-000000000002', (select first_offer from ids), 1,
      '38040000-0000-4000-8000-000000000301', '[]', '{"netCents": 0, "taxCents": 0, "grossCents": 0}') is distinct from 2
    or pg_temp.content_events() is distinct from 1::bigint
    or (select count(*) from public.offer_sections where offer_id = (select first_offer from ids)) is distinct from 2::bigint then
    raise exception 'a retried content save wrote again';
  end if;
end;
$$;

-- A header change keeps the content version, and the content keeps the header version.
do $$
begin
  if (public.update_offer('38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
      (select first_offer from ids), 1, gen_random_uuid(), 'Heizungstausch Altbau', null, null, null, '2037-06-30',
      '', '', '38040000-0000-4000-8000-000000000002') ->> 'version') is distinct from '2'
    or (select content_version from public.offers where id = (select first_offer from ids)) is distinct from 2 then
    raise exception 'a header change moved the content version';
  end if;
end;
$$;

-- Refusals write nothing: a stale content version, another organization's
-- offer, a sent offer, an actor without the office role in the organization,
-- sums that do not add up, a fourth decimal, and a text line with an amount.
select pg_temp.expect_refusal(label, format(
  'select public.save_offer_content(%L, %L, %L, %s, gen_random_uuid(), %L, %L)',
  actor, org, offer, version, sections, totals), refusal)
from (select first_offer as draft, pg_temp.installation() as content,
    '{"netCents": 420374, "taxCents": 79512, "grossCents": 499886}'::jsonb as totals_ok from ids) mine,
  lateral (values
  ('stale content version', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   mine.draft, 1, mine.content, mine.totals_ok, 'offer_changed'),
  ('foreign offer', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   '38040000-0000-4000-8000-000000000060'::uuid, 1, mine.content, mine.totals_ok, 'offer_not_found'),
  ('sent offer', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   '38040000-0000-4000-8000-000000000061'::uuid, 1, mine.content, mine.totals_ok, 'offer_not_editable'),
  ('employee', '38040000-0000-4000-8000-000000000003', '38040000-0000-4000-8000-000000000010',
   mine.draft, 2, mine.content, mine.totals_ok, 'not_authorized'),
  ('outsider', '38040000-0000-4000-8000-000000000004', '38040000-0000-4000-8000-000000000010',
   mine.draft, 2, mine.content, mine.totals_ok, 'not_authorized'),
  ('Büro in the foreign organization', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000011',
   '38040000-0000-4000-8000-000000000060'::uuid, 1, mine.content, mine.totals_ok, 'not_authorized'),
  ('a net total that does not add up', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   mine.draft, 2, mine.content, '{"netCents": 420375, "taxCents": 79512, "grossCents": 499887}'::jsonb, 'invalid_input'),
  ('a Titel subtotal that does not add up', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   mine.draft, 2, jsonb_set(mine.content, '{1,netCents}', '-12004'), mine.totals_ok, 'invalid_input'),
  ('a fourth decimal', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   mine.draft, 2, jsonb_set(mine.content, '{0,positions,1,quantity}', '"2.1254"'), mine.totals_ok, 'invalid_input'),
  ('a text line with an amount', '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
   mine.draft, 2, jsonb_set(mine.content, '{0,positions,3,amountCents}', '0'), mine.totals_ok, '23514')
) as refused(label, actor, org, offer, version, sections, totals, refusal);
do $$
begin
  if pg_temp.content_events() is distinct from 1::bigint
    or (select content_version from public.offers where id = (select first_offer from ids)) is distinct from 2
    or (select count(*) from public.offer_positions where offer_id = (select first_offer from ids)) is distinct from 6::bigint
    or exists (select 1 from public.offer_sections where organization_id = '38040000-0000-4000-8000-000000000011') then
    raise exception 'a refused content save wrote';
  end if;
end;
$$;

-- A later save renumbers by the new order and removes what it no longer names.
do $$
begin
  perform pg_temp.save_content('38040000-0000-4000-8000-000000000001', (select first_offer from ids), 2,
    gen_random_uuid(), '[{"title": "Wartung", "netCents": 2995, "positions": [
      {"kind": "text", "name": "Vorbemerkung", "description": ""},
      {"kind": "free", "name": "Wartungsheft", "description": "", "quantity": "1", "unit": "piece",
       "unitLabel": "Stk", "unitPriceCents": 2995, "priceQuantity": 1, "taxRateBasisPoints": 700, "amountCents": 2995}]}]',
    '{"netCents": 2995, "taxCents": 210, "grossCents": 3205}');
  if (select array_agg(line.position || ':' || line.name order by line.position)
      from public.offer_positions line where line.offer_id = (select first_offer from ids))
      is distinct from array['1:Vorbemerkung', '2:Wartungsheft']
    or (select count(*) from public.offer_sections where offer_id = (select first_offer from ids)) is distinct from 1::bigint
    or (select gross_cents from public.offers where id = (select first_offer from ids)) is distinct from 3205::bigint then
    raise exception 'the second content save did not replace the content';
  end if;
end;
$$;
reset role;

-- A signed-in session reads no line of the content: neither the office,
-- which hears of a change through offers, nor a field worker.
create function pg_temp.content_read_by(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform pg_temp.expect_refusal('Titel read', 'select count(*) from public.offer_sections', '42501');
  perform pg_temp.expect_refusal('Positionen read', 'select count(*) from public.offer_positions', '42501');
  execute 'reset role';
end;
$$;
select pg_temp.content_read_by('38040000-0000-4000-8000-000000000002');
select pg_temp.content_read_by('38040000-0000-4000-8000-000000000003');
rollback to savepoint offer_content;

-- A Position taken from an article, with its hidden purchase cost
-- (migration 20270301090000_take_offer_positions_from_articles.sql).
savepoint offer_articles;

-- 70: an article, 71: an archived one without a number, 79: another organization's.
insert into public.inventory_items (id, organization_id, name, item_type, unit, internal_sku, is_active) values
('38040000-0000-4000-8000-000000000070', '38040000-0000-4000-8000-000000000010', 'Kupferrohr 15 mm',
 'material', 'meter', 'KR-15', true),
('38040000-0000-4000-8000-000000000071', '38040000-0000-4000-8000-000000000010', 'Altes Ventil',
 'material', 'piece', null, false),
('38040000-0000-4000-8000-000000000079', '38040000-0000-4000-8000-000000000011', 'Fremdes Rohr',
 'material', 'meter', null, true);
-- 80: a Leistung, 81: an archived one, 89: another organization's (20270501090000).
insert into public.leistungen (id, organization_id, leistung_number, name, kind, unit, tax_rate_basis_points,
  archived_at) values
('38040000-0000-4000-8000-000000000080', '38040000-0000-4000-8000-000000000010', 'L-7', 'Monteurstunde',
 'arbeit', 'hour', 1900, null),
('38040000-0000-4000-8000-000000000081', '38040000-0000-4000-8000-000000000010', 'L-8', 'Alte Pauschale',
 'pauschale', 'piece', 1900, now()),
('38040000-0000-4000-8000-000000000089', '38040000-0000-4000-8000-000000000011', 'L-1', 'Fremde Stunde',
 'arbeit', 'hour', 1900, null);

-- The source and the cost carry no grant for a signed-in role: not the table, not one column.
do $$
declare
  v_role text;
  v_column text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    foreach v_column in array array['item_id', 'leistung_id', 'purchase_cost_cents', 'purchase_price_quantity'] loop
      if has_column_privilege(v_role, 'public.offer_positions', v_column, 'SELECT')
        or has_column_privilege(v_role, 'public.offer_positions', v_column, 'INSERT')
        or has_column_privilege(v_role, 'public.offer_positions', v_column, 'UPDATE') then
        raise exception '% holds a privilege on offer_positions.%', v_role, v_column;
      end if;
    end loop;
  end loop;
end;
$$;

set local role service_role;
create function pg_temp.article_line(p_item text, p_cost jsonb) returns jsonb language sql as $$
  select jsonb_build_object('kind', 'free', 'name', 'Kupferrohr 15 mm', 'description', '', 'quantity', '2.125',
    'unit', 'meter', 'unitLabel', 'm', 'unitPriceCents', 1249, 'priceQuantity', 1, 'taxRateBasisPoints', 1900,
    'amountCents', 2654, 'source', jsonb_build_object('kind', 'article', 'id', p_item), 'purchaseCost', p_cost);
$$;
create function pg_temp.with_lines(p_lines jsonb) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('title', 'Material',
    'netCents', (select coalesce(sum((line ->> 'amountCents')::bigint), 0) from jsonb_array_elements(p_lines) line),
    'positions', p_lines));
$$;

-- A save stores the article and its cost per price quantity beside the
-- Position; a Position typed by hand and one without a cost keep none.
do $$
declare
  v_offer uuid := (select first_offer from ids);
  v_read jsonb;
begin
  perform public.save_offer_content('38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010',
    v_offer, 1, gen_random_uuid(), pg_temp.with_lines(jsonb_build_array(
      pg_temp.article_line('38040000-0000-4000-8000-000000000070', '{"amountCents": 812, "priceQuantity": 10}'),
      pg_temp.article_line('38040000-0000-4000-8000-000000000071', 'null'),
      pg_temp.article_line('38040000-0000-4000-8000-000000000070', 'null') - 'source' - 'purchaseCost')),
    '{"netCents": 7962, "taxCents": 1513, "grossCents": 9475}');
  if (select array_agg(coalesce(line.item_id::text, '-') || ':' || coalesce(line.purchase_cost_cents::text, '-')
        || ':' || coalesce(line.purchase_price_quantity::text, '-') order by line.position)
      from public.offer_positions line where line.offer_id = v_offer)
    is distinct from array['38040000-0000-4000-8000-000000000070:812:10', '38040000-0000-4000-8000-000000000071:-:-',
      '-:-:-'] then
    raise exception 'the stored articles and costs are wrong';
  end if;
  v_read := public.get_offer('38040000-0000-4000-8000-000000000010', v_offer) -> 'sections' -> 0 -> 'positions';
  if v_read -> 0 -> 'source' is distinct from '{"kind": "article", "id": "38040000-0000-4000-8000-000000000070",
      "number": "KR-15", "name": "Kupferrohr 15 mm", "archived": false}'::jsonb
    or v_read -> 1 -> 'source' is distinct from '{"kind": "article", "id": "38040000-0000-4000-8000-000000000071",
      "number": null, "name": "Altes Ventil", "archived": true}'::jsonb
    or v_read -> 2 -> 'source' is distinct from 'null'::jsonb then
    raise exception 'the offer reads its articles as %', v_read;
  end if;
  if v_read::text like '%812%' or v_read::text ilike '%purchase%' then
    raise exception 'the offer read answers the purchase cost: %', v_read;
  end if;
end;
$$;

-- Refusals write nothing: another organization's article, an unknown one, a
-- source that is no article id, an article id named as a Leistung, a cost per
-- a price quantity a price never has, and a text line with an article.
select pg_temp.expect_refusal(label, format(
  'select public.save_offer_content(%L, %L, %L, 2, gen_random_uuid(), %L, %L)',
  '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010', (select first_offer from ids),
  pg_temp.with_lines(jsonb_build_array(line)), '{"netCents": 2654, "taxCents": 504, "grossCents": 3158}'), refusal)
from (values
  ('a foreign article', pg_temp.article_line('38040000-0000-4000-8000-000000000079', 'null'), 'article_not_found'),
  ('an unknown article', pg_temp.article_line('38040000-0000-4000-8000-000000000078', 'null'), 'article_not_found'),
  ('a source that is no id', pg_temp.article_line('KR-15', 'null'), 'invalid_input'),
  ('an article named as a Leistung', jsonb_set(pg_temp.article_line('38040000-0000-4000-8000-000000000070', 'null'),
    '{source,kind}', '"leistung"'), 'leistung_not_found'),
  ('a source of another kind', jsonb_set(pg_temp.article_line('38040000-0000-4000-8000-000000000070', 'null'),
    '{source,kind}', '"paket"'), 'invalid_input'),
  ('a cost that is no number', pg_temp.article_line('38040000-0000-4000-8000-000000000070',
    '{"amountCents": "812", "priceQuantity": 10}'), 'invalid_input'),
  ('a cost per 3', pg_temp.article_line('38040000-0000-4000-8000-000000000070',
    '{"amountCents": 812, "priceQuantity": 3}'), '23514')
) as refused(label, line, refusal);
select pg_temp.expect_refusal('a text line with an article', format(
  'select public.save_offer_content(%L, %L, %L, 2, gen_random_uuid(), %L, %L)',
  '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010', (select first_offer from ids),
  '[{"title": "Material", "netCents": 0, "positions": [{"kind": "text", "name": "Hinweis", "description": "",
    "source": {"kind": "article", "id": "38040000-0000-4000-8000-000000000070"}}]}]',
  '{"netCents": 0, "taxCents": 0, "grossCents": 0}'), '23514');
do $$
begin
  if (select content_version from public.offers where id = (select first_offer from ids)) is distinct from 2
    or (select count(*) from public.offer_positions where offer_id = (select first_offer from ids)) is distinct from 3::bigint then
    raise exception 'a refused article save wrote';
  end if;
end;
$$;
reset role;

-- A stored cost holds both its amount and its price quantity, and any amount an article price may have.
select pg_temp.expect_refusal('a cost without its price quantity',
  'update public.offer_positions set purchase_price_quantity = null where purchase_cost_cents = 812', '23514');
select pg_temp.expect_refusal('a price quantity without its cost',
  'update public.offer_positions set purchase_cost_cents = null where purchase_cost_cents = 812', '23514');
do $$
begin
  update public.offer_positions set purchase_cost_cents = 250000000 where purchase_cost_cents = 812;
  if not found then
    raise exception 'a cost above one million euros was not stored';
  end if;
end;
$$;

-- An article a Position names is archived, never deleted.
select pg_temp.expect_refusal('deleting a named article',
  'delete from public.inventory_items where id = ''38040000-0000-4000-8000-000000000070''', '23503');

-- A Position taken from a Leistung, and a cost on any priced Position
-- (migration 20270501090000_calculate_offers_with_leistungen_and_costs.sql).
set local role service_role;
create function pg_temp.leistung_line(p_leistung text, p_cost jsonb) returns jsonb language sql as $$
  select jsonb_build_object('kind', 'free', 'name', 'Monteurstunde', 'description', '', 'quantity', '2.5',
    'unit', 'hour', 'unitLabel', 'Std', 'unitPriceCents', 7250, 'priceQuantity', 1, 'taxRateBasisPoints', 1900,
    'amountCents', 18125, 'source', jsonb_build_object('kind', 'leistung', 'id', p_leistung), 'purchaseCost', p_cost);
$$;

-- A save stores the Leistung and the cost beside each Position, a cost typed
-- for a Position without a source too. get_offer names each Leistung and no
-- cost; get_offer_with_costs adds the costs of the same content in order.
do $$
declare
  v_org constant uuid := '38040000-0000-4000-8000-000000000010';
  v_offer uuid := (select first_offer from ids);
  v_read jsonb;
begin
  perform public.save_offer_content('38040000-0000-4000-8000-000000000002', v_org, v_offer, 2, gen_random_uuid(),
    pg_temp.with_lines(jsonb_build_array(
      pg_temp.leistung_line('38040000-0000-4000-8000-000000000080', '{"amountCents": 4180, "priceQuantity": 1}'),
      pg_temp.leistung_line('38040000-0000-4000-8000-000000000081', 'null'),
      pg_temp.article_line('38040000-0000-4000-8000-000000000070', '{"amountCents": 0, "priceQuantity": 100}')
        - 'source')),
    '{"netCents": 38904, "taxCents": 7392, "grossCents": 46296}');
  if (select array_agg(coalesce(line.leistung_id::text, '-') || ':' || coalesce(line.item_id::text, '-') || ':'
        || coalesce(line.purchase_cost_cents::text, '-') || ':' || coalesce(line.purchase_price_quantity::text, '-')
        order by line.position)
      from public.offer_positions line where line.offer_id = v_offer)
    is distinct from array['38040000-0000-4000-8000-000000000080:-:4180:1', '38040000-0000-4000-8000-000000000081:-:-:-',
      '-:-:0:100'] then
    raise exception 'the stored Leistungen and costs are wrong';
  end if;
  v_read := public.get_offer(v_org, v_offer);
  if v_read -> 'sections' -> 0 -> 'positions' -> 0 -> 'source' is distinct from '{"kind": "leistung",
      "id": "38040000-0000-4000-8000-000000000080", "number": "L-7", "name": "Monteurstunde", "archived": false}'::jsonb
    or v_read -> 'sections' -> 0 -> 'positions' -> 1 -> 'source' ->> 'archived' is distinct from 'true'
    or v_read -> 'sections' -> 0 -> 'positions' -> 2 -> 'source' is distinct from 'null'::jsonb then
    raise exception 'the offer reads its Leistungen as %', v_read;
  end if;
  if jsonb_path_exists(v_read, '$.sections[*].positions[*] ? (exists(@.cost) || exists(@.purchaseCost))') then
    raise exception 'the offer read answers a cost: %', v_read;
  end if;
  if public.get_offer_with_costs(v_org, v_offer) is distinct from jsonb_build_object('offer', v_read,
      'costs', '[[{"amountCents": 4180, "priceQuantity": 1}, null, {"amountCents": 0, "priceQuantity": 100}]]'::jsonb,
      -- Saved without a price source (client_price_conditions.sql proves the sources).
      'priceSources', '[[null, null, null]]'::jsonb,
      -- Saved without a Paket (offer_packages.sql proves them).
      'packageSources', '[[null, null, null]]'::jsonb)
  then
    raise exception 'the offer with costs reads %', public.get_offer_with_costs(v_org, v_offer);
  end if;
  if public.get_offer_with_costs('38040000-0000-4000-8000-000000000011', v_offer) is not null then
    raise exception 'another organization read the costs of an offer';
  end if;
end;
$$;

-- Refusals write nothing: another organization's Leistung, an unknown one, a
-- Leistung id named as an article, and a cost on a text line.
select pg_temp.expect_refusal(label, format(
  'select public.save_offer_content(%L, %L, %L, 3, gen_random_uuid(), %L, %L)',
  '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010', (select first_offer from ids),
  pg_temp.with_lines(jsonb_build_array(line)), '{"netCents": 18125, "taxCents": 3444, "grossCents": 21569}'), refusal)
from (values
  ('a foreign Leistung', pg_temp.leistung_line('38040000-0000-4000-8000-000000000089', 'null'), 'leistung_not_found'),
  ('an unknown Leistung', pg_temp.leistung_line('38040000-0000-4000-8000-000000000088', 'null'), 'leistung_not_found'),
  ('a Leistung named as an article', jsonb_set(pg_temp.leistung_line('38040000-0000-4000-8000-000000000080', 'null'),
    '{source,kind}', '"article"'), 'article_not_found')
) as refused(label, line, refusal);
select pg_temp.expect_refusal('a text line with a cost', format(
  'select public.save_offer_content(%L, %L, %L, 3, gen_random_uuid(), %L, %L)',
  '38040000-0000-4000-8000-000000000002', '38040000-0000-4000-8000-000000000010', (select first_offer from ids),
  '[{"title": "Material", "netCents": 0, "positions": [{"kind": "text", "name": "Hinweis", "description": "",
    "purchaseCost": {"amountCents": 100, "priceQuantity": 1}}]}]',
  '{"netCents": 0, "taxCents": 0, "grossCents": 0}'), '23514');
do $$
begin
  if (select content_version from public.offers where id = (select first_offer from ids)) is distinct from 3
    or (select count(*) from public.offer_positions where offer_id = (select first_offer from ids)) is distinct from 3::bigint then
    raise exception 'a refused Leistung save wrote';
  end if;
end;
$$;
reset role;

-- A Position names an article or a Leistung, never both, and only a Leistung of its own organization.
select pg_temp.expect_refusal('a Position with an article and a Leistung',
  'update public.offer_positions set item_id = ''38040000-0000-4000-8000-000000000070'' where leistung_id is not null',
  '23514');
select pg_temp.expect_refusal('a Position with another organization''s Leistung',
  'update public.offer_positions set leistung_id = ''38040000-0000-4000-8000-000000000089'' where leistung_id is not null',
  '23503');

-- No signed-in session reads a cost on an offer: neither the office, whose
-- server reads it after the manager check, nor a field worker.
create function pg_temp.cost_read_by(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform pg_temp.expect_refusal('cost read',
    'select purchase_cost_cents, purchase_price_quantity, leistung_id from public.offer_positions', '42501');
  perform pg_temp.expect_refusal('offer with costs read', format('select public.get_offer_with_costs(%L, %L)',
    '38040000-0000-4000-8000-000000000010', (select first_offer from ids)), '42501');
  execute 'reset role';
end;
$$;
select pg_temp.cost_read_by('38040000-0000-4000-8000-000000000002');
select pg_temp.cost_read_by('38040000-0000-4000-8000-000000000003');
rollback to savepoint offer_articles;

-- The history is append-only, also for a privileged role.
select pg_temp.expect_refusal('rewriting an offer event',
  $sql$update public.offer_events set payload = '{}' where organization_id = '38040000-0000-4000-8000-000000000010'$sql$,
  'event_ledger_history_immutable');
select pg_temp.expect_refusal('deleting an offer event',
  $sql$delete from public.offer_events where organization_id = '38040000-0000-4000-8000-000000000010'$sql$,
  'event_ledger_history_immutable');

-- An offer recorded under the earlier default, with the Objekt's
-- Hausverwaltung as its default recipient, keeps that recipient: the reads
-- below name it.
update public.offers set recipient_client_id = '38040000-0000-4000-8000-000000000021'
where organization_id = '38040000-0000-4000-8000-000000000010' and id = (select first_offer from ids);

-- The list finds by number, title and customer, filters by status and customer, and pages.
set local role service_role;
do $$
declare
  v_org constant uuid := '38040000-0000-4000-8000-000000000010';
  v_page jsonb;
begin
  v_page := public.list_offer_page(v_org, null, '', null, 1, 2);
  if (v_page ->> 'total')::integer is distinct from 3 or jsonb_array_length(v_page -> 'rows') is distinct from 2 then
    raise exception 'the first page is %', v_page;
  end if;
  v_page := public.list_offer_page(v_org, null, 'lindenhof', null, 1, 50);
  if (v_page ->> 'total')::integer is distinct from 1 then
    raise exception 'the customer search found %', v_page;
  end if;
  v_page := public.list_offer_page(v_org, 'entwurf', '-002', null, 1, 50);
  if (v_page ->> 'total')::integer is distinct from 1 or (v_page -> 'rows' -> 0 ->> 'title') is distinct from 'Wartung Therme' then
    raise exception 'the number search in Entwurf found %', v_page;
  end if;
  v_page := public.list_offer_page(v_org, null, '', '38040000-0000-4000-8000-000000000020', 1, 50);
  if (v_page ->> 'total')::integer is distinct from 2
    or not (v_page -> 'rows') @> '[{"title": "Heizungstausch", "recipientName": "Hausverwaltung Lindenhof GmbH"}]'
    or not (v_page -> 'rows') @> '[{"title": "Wartung Therme", "recipientName": null}]' then
    raise exception 'the customer''s offers are %', v_page;
  end if;
  if public.get_offer(v_org, '38040000-0000-4000-8000-000000000060') is not null
    or (public.list_offer_page('38040000-0000-4000-8000-000000000011', null, '', null, 1, 50) ->> 'total')::integer is distinct from 1 then
    raise exception 'an organization read another organization''s offer';
  end if;
  if (public.get_offer(v_org, (select first_offer from ids)) -> 'recipient' ->> 'id')
      is distinct from '38040000-0000-4000-8000-000000000021' then
    raise exception 'an offer recorded under the earlier default lost its recipient: %',
      public.get_offer(v_org, (select first_offer from ids));
  end if;
  if (public.get_offer(v_org, (select first_offer from ids)) -> 'work' ->> 'number') is distinct from 'B-80'
    or (public.get_offer(v_org, (select first_offer from ids)) -> 'owner' ->> 'firstName') is distinct from 'Max' then
    raise exception 'the offer reads %', public.get_offer(v_org, (select first_offer from ids));
  end if;
end;
$$;
reset role;

-- A signed-in session: the office reads its organization's offers to hear of
-- a change; an employee and another organization read none, and nobody reads the history.
create function pg_temp.offers_seen_by(p_user uuid) returns bigint language plpgsql as $$
declare
  v_count bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_count from public.offers where organization_id = '38040000-0000-4000-8000-000000000010';
  perform pg_temp.expect_refusal('history read', 'select count(*) from public.offer_events', '42501');
  execute 'reset role';
  return v_count;
end;
$$;
do $$
begin
  if pg_temp.offers_seen_by('38040000-0000-4000-8000-000000000002') is distinct from 3::bigint
    or pg_temp.offers_seen_by('38040000-0000-4000-8000-000000000003') is distinct from 0::bigint
    or pg_temp.offers_seen_by('38040000-0000-4000-8000-000000000004') is distinct from 0::bigint then
    raise exception 'an offer read crossed a role or an organization';
  end if;
end;
$$;

-- A customer an offer names stays: as Auftraggeber and as Rechnungsempfänger.
do $$
begin
  if (app_private.client_links('38040000-0000-4000-8000-000000000010', '38040000-0000-4000-8000-000000000021') ->> 'offers')
      is distinct from '2'
    or (app_private.client_links('38040000-0000-4000-8000-000000000010', '38040000-0000-4000-8000-000000000020') ->> 'offers')
      is distinct from '2' then
    raise exception 'an offer does not keep its customers from deletion';
  end if;
end;
$$;

-- The number grows past 999 and starts again each year.
insert into public.offers (organization_id, offer_number, title, client_id, recipient_client_id, valid_until)
values ('38040000-0000-4000-8000-000000000010', 'ANG-' || to_char(timezone('Europe/Berlin', now()), 'YYYY') || '-999',
  'Viele Angebote', '38040000-0000-4000-8000-000000000020', '38040000-0000-4000-8000-000000000020', '2037-12-31');
do $$
begin
  if app_private.next_offer_number('38040000-0000-4000-8000-000000000010')
      is distinct from 'ANG-' || to_char(timezone('Europe/Berlin', now()), 'YYYY') || '-1000' then
    raise exception 'the number after 999 is wrong';
  end if;
end;
$$;

-- Deleting an organization removes its offers with their history.
delete from public.organizations where id = '38040000-0000-4000-8000-000000000010';
do $$
begin
  if exists (select 1 from public.offers where organization_id = '38040000-0000-4000-8000-000000000010')
    or exists (select 1 from public.offer_events where organization_id = '38040000-0000-4000-8000-000000000010') then
    raise exception 'organization cascade left offer rows';
  end if;
end;
$$;

rollback;
