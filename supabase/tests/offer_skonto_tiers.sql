-- „Skonto für Anzahlung“ on an offer's terms: the header save writes them, the
-- sent revision freezes them, and the accepted revision's are the work's
-- Skonto terms (migration 20271001140000_agree_skonto_for_anzahlung_on_offer_terms.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('67600000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'skonto-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('67600000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'skonto-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('67600000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'skonto-employee@example.test', '', now(), '{}',
 '{"first_name":"Lena","last_name":"Monteurin"}', now(), now()),
('67600000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'skonto-outsider@example.test', '', now(), '{}',
 '{"first_name":"Otto","last_name":"Fremd"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('67600000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Skonto', '67600000-0000-4000-8000-000000000001', 'OFFSKON'),
('67600000-0000-4000-8000-000000000011', 'Fremde Haustechnik Skonto', '67600000-0000-4000-8000-000000000004', 'OFFSKONO');
insert into public.organization_members (organization_id, user_id, role) values
('67600000-0000-4000-8000-000000000010', '67600000-0000-4000-8000-000000000002', 'buero'),
('67600000-0000-4000-8000-000000000010', '67600000-0000-4000-8000-000000000003', 'employee');

insert into public.clients (id, organization_id, name, client_type, address) values
('67600000-0000-4000-8000-000000000020', '67600000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin');
insert into public.client_sites (id, organization_id, client_id, name, street, postal_code, city) values
('67600000-0000-4000-8000-000000000030', '67600000-0000-4000-8000-000000000010',
 '67600000-0000-4000-8000-000000000020', 'Haus Lindenhof', 'Hofweg 1', '10117', 'Berlin');
-- A job of the organization without an order.
insert into public.jobs (id, organization_id, title, job_number, client_id, site_id, status, created_by) values
('67600000-0000-4000-8000-000000000050', '67600000-0000-4000-8000-000000000010', 'Wartung', 'B-50',
 '67600000-0000-4000-8000-000000000020', '67600000-0000-4000-8000-000000000030', 'nicht_bearbeitet',
 '67600000-0000-4000-8000-000000000001');
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by) values
('67600000-0000-4000-8000-000000000010', '67600000-0000-4000-8000-000000000050',
 '67600000-0000-4000-8000-000000000003', '67600000-0000-4000-8000-000000000001');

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

create temporary table ids (name text primary key, id uuid not null);
grant select, insert on ids to service_role, authenticated;
create function pg_temp.id(p_name text) returns uuid language sql as $$
  select id from ids where name = p_name;
$$;
grant execute on function pg_temp.id(text) to service_role, authenticated;

-- 20 % Anzahlung gives 2 % Skonto, 50 % gives 5 %; B is a later draft's.
create function pg_temp.tiers_a() returns jsonb language sql as $$
  select '[{"prepaymentShareBasisPoints": 2000, "skontoBasisPoints": 200},
    {"prepaymentShareBasisPoints": 5000, "skontoBasisPoints": 500}]'::jsonb;
$$;
create function pg_temp.tiers_b() returns jsonb language sql as $$
  select '[{"prepaymentShareBasisPoints": 3000, "skontoBasisPoints": 250}]'::jsonb;
$$;
grant execute on function pg_temp.tiers_a(), pg_temp.tiers_b() to service_role, authenticated;

create function pg_temp.version(p_offer uuid) returns integer language sql as $$
  select version from public.offers where id = p_offer;
$$;
grant execute on function pg_temp.version(uuid) to service_role;

-- The header save as p_actor (Büro by default) with p_tiers, at the offer's current version.
create function pg_temp.header(p_offer uuid, p_tiers jsonb,
  p_actor uuid default '67600000-0000-4000-8000-000000000002',
  p_organization uuid default '67600000-0000-4000-8000-000000000010') returns jsonb language sql as $$
  select public.update_offer(p_actor, p_organization, p_offer, pg_temp.version(p_offer), gen_random_uuid(),
    'Heizung Hofweg 1', '67600000-0000-4000-8000-000000000030', null, null,
    (now() at time zone 'Europe/Berlin')::date + 30, '', '', '67600000-0000-4000-8000-000000000002', p_tiers);
$$;
grant execute on function pg_temp.header(uuid, jsonb, uuid, uuid) to service_role;

-- The previous release's header save, which names no tiers.
create function pg_temp.older_header(p_offer uuid) returns jsonb language sql as $$
  select public.update_offer('67600000-0000-4000-8000-000000000002', '67600000-0000-4000-8000-000000000010',
    p_offer, pg_temp.version(p_offer), gen_random_uuid(), 'Heizung Hofweg 1 alt',
    '67600000-0000-4000-8000-000000000030', null, null, (now() at time zone 'Europe/Berlin')::date + 30, '', '',
    '67600000-0000-4000-8000-000000000002');
$$;
grant execute on function pg_temp.older_header(uuid) to service_role;

-- One priced Position of 1.000,00 € net at 19 %.
create function pg_temp.fill(p_offer uuid) returns void language sql as $$
  select public.save_offer_content('67600000-0000-4000-8000-000000000002',
    '67600000-0000-4000-8000-000000000010', p_offer,
    (select content_version from public.offers where id = p_offer), gen_random_uuid(),
    '[{"title": "Montage", "netCents": 100000, "positions": [{"kind": "free", "name": "Montagepauschale",
      "description": "", "quantity": "1", "unit": "piece", "unitLabel": "Stk.", "unitPriceCents": 100000,
      "priceQuantity": 1, "taxRateBasisPoints": 1900, "amountCents": 100000,
      "positionType": {"kind": "normal"}}]}]'::jsonb,
    '{"netCents": 100000, "taxCents": 19000, "grossCents": 119000, "positionTypes": true}');
$$;
grant execute on function pg_temp.fill(uuid) to service_role;

-- Sends the draft with p_snapshot as the rendering's.
create function pg_temp.send(p_offer uuid, p_snapshot jsonb) returns jsonb language plpgsql as $$
declare
  v_document uuid := gen_random_uuid();
begin
  return public.send_offer('67600000-0000-4000-8000-000000000002', '67600000-0000-4000-8000-000000000010',
    p_offer, pg_temp.version(p_offer), (select content_version from public.offers where id = p_offer),
    gen_random_uuid(), 'post', (now() at time zone 'Europe/Berlin')::date, 'Hausverwaltung Lindenhof GmbH',
    'Hofweg 1, 10117 Berlin', p_snapshot, v_document,
    '67600000-0000-4000-8000-000000000010/' || v_document || '/Angebot.pdf', 'Angebot ' || v_document || '.pdf',
    2048, repeat('c', 64));
end;
$$;
grant execute on function pg_temp.send(uuid, jsonb) to service_role;

create function pg_temp.revision_tiers(p_offer uuid, p_revision integer) returns jsonb language sql as $$
  select skonto_tiers from public.offer_revisions where offer_id = p_offer and revision = p_revision;
$$;
grant execute on function pg_temp.revision_tiers(uuid, integer) to service_role;

create function pg_temp.work_terms(p_kind text, p_work uuid,
  p_organization uuid default '67600000-0000-4000-8000-000000000010') returns jsonb language sql as $$
  select public.get_work_skonto_terms(p_organization, p_kind, p_work);
$$;
grant execute on function pg_temp.work_terms(text, uuid, uuid) to service_role;

set local role service_role;
insert into ids
select name, public.create_offer('67600000-0000-4000-8000-000000000002', '67600000-0000-4000-8000-000000000010',
  gen_random_uuid(), name, '67600000-0000-4000-8000-000000000020', '67600000-0000-4000-8000-000000000030', null,
  null, null)
from unnest(array['revised', 'accepted', 'decided', 'plain', 'older']) name;

-- A new offer holds no tiers.
do $$
begin
  if (select skonto_tiers from public.offers where id = pg_temp.id('plain')) is distinct from '[]'::jsonb
    or public.get_offer('67600000-0000-4000-8000-000000000010', pg_temp.id('plain')) -> 'skontoTiers'
      is distinct from '[]'::jsonb then
    raise exception 'a new offer holds the tiers %',
      (select skonto_tiers from public.offers where id = pg_temp.id('plain'));
  end if;
end;
$$;

-- Tiers of another shape never reach the offer: a share or Skonto of 0 or above 100 %, a share
-- out of order or twice, a fraction of a basis point, text, another key, a missing key, six tiers.
select pg_temp.expect_refusal(format('the tiers %s', bad.tiers),
  format('select pg_temp.header(%L, %L)', pg_temp.id('plain'), bad.tiers), 'invalid_input')
from (values
  ('[{"prepaymentShareBasisPoints": 0, "skontoBasisPoints": 200}]'),
  ('[{"prepaymentShareBasisPoints": 2000, "skontoBasisPoints": 0}]'),
  ('[{"prepaymentShareBasisPoints": 10001, "skontoBasisPoints": 200}]'),
  ('[{"prepaymentShareBasisPoints": 2000, "skontoBasisPoints": 10001}]'),
  ('[{"prepaymentShareBasisPoints": -2000, "skontoBasisPoints": 200}]'),
  ('[{"prepaymentShareBasisPoints": 5000, "skontoBasisPoints": 500}, {"prepaymentShareBasisPoints": 2000, "skontoBasisPoints": 200}]'),
  ('[{"prepaymentShareBasisPoints": 2000, "skontoBasisPoints": 200}, {"prepaymentShareBasisPoints": 2000, "skontoBasisPoints": 300}]'),
  ('[{"prepaymentShareBasisPoints": 2000.5, "skontoBasisPoints": 200}]'),
  ('[{"prepaymentShareBasisPoints": "2000", "skontoBasisPoints": 200}]'),
  ('[{"prepaymentShareBasisPoints": 2000, "skontoBasisPoints": 200, "chosen": true}]'),
  ('[{"prepaymentShareBasisPoints": 2000}]'),
  ('[[2000, 200]]'),
  ('{"prepaymentShareBasisPoints": 2000, "skontoBasisPoints": 200}'),
  ('[{"prepaymentShareBasisPoints": 1000, "skontoBasisPoints": 100}, {"prepaymentShareBasisPoints": 2000, "skontoBasisPoints": 200},
    {"prepaymentShareBasisPoints": 3000, "skontoBasisPoints": 300}, {"prepaymentShareBasisPoints": 4000, "skontoBasisPoints": 400},
    {"prepaymentShareBasisPoints": 5000, "skontoBasisPoints": 500}, {"prepaymentShareBasisPoints": 6000, "skontoBasisPoints": 600}]')
) bad (tiers);

-- The header save writes the tiers with the header, a version and its history entry; five tiers
-- with 100 % at either end are kept; a save of the same tiers writes nothing.
do $$
declare
  v_answer jsonb := pg_temp.header(pg_temp.id('revised'), pg_temp.tiers_a());
  v_event public.offer_events;
  v_five jsonb := '[{"prepaymentShareBasisPoints": 1, "skontoBasisPoints": 10000},
    {"prepaymentShareBasisPoints": 2000, "skontoBasisPoints": 1}, {"prepaymentShareBasisPoints": 3000, "skontoBasisPoints": 300},
    {"prepaymentShareBasisPoints": 4000, "skontoBasisPoints": 400}, {"prepaymentShareBasisPoints": 10000, "skontoBasisPoints": 500}]';
begin
  select * into v_event from public.offer_events
  where offer_id = pg_temp.id('revised') and event_type = 'changed' order by version desc limit 1;
  if (select skonto_tiers from public.offers where id = pg_temp.id('revised')) is distinct from pg_temp.tiers_a()
    or v_answer ->> 'version' is distinct from '2'
    or v_event.payload -> 'skonto_tiers' is distinct from jsonb_build_object('old', '[]'::jsonb, 'new', pg_temp.tiers_a())
    or v_event.actor_id is distinct from '67600000-0000-4000-8000-000000000002' then
    raise exception 'the header save answered % and wrote the history %', v_answer, to_jsonb(v_event);
  end if;
  v_answer := pg_temp.header(pg_temp.id('revised'), pg_temp.tiers_a());
  if v_answer ->> 'version' is distinct from '2'
    or (select count(*) from public.offer_events where offer_id = pg_temp.id('revised') and event_type = 'changed') <> 1 then
    raise exception 'a save of the same tiers answered % and wrote again', v_answer;
  end if;
  perform pg_temp.header(pg_temp.id('plain'), v_five);
  if (select skonto_tiers from public.offers where id = pg_temp.id('plain')) is distinct from v_five then
    raise exception 'five tiers from 0,01 to 100 %% were not kept';
  end if;
  perform pg_temp.header(pg_temp.id('plain'), '[]');
  if (select skonto_tiers from public.offers where id = pg_temp.id('plain')) is distinct from '[]'::jsonb then
    raise exception 'removing every tier kept %', (select skonto_tiers from public.offers where id = pg_temp.id('plain'));
  end if;
end;
$$;

-- The previous release's save, which shows no tiers, is refused for an offer holding them and
-- keeps saving the header of one without.
select pg_temp.expect_refusal('the older header save of an offer with tiers',
  format('select pg_temp.older_header(%L)', pg_temp.id('revised')), 'offer_not_editable');
do $$
declare
  v_answer jsonb := pg_temp.older_header(pg_temp.id('older'));
begin
  if v_answer ->> 'version' is distinct from '2'
    or (select title from public.offers where id = pg_temp.id('older')) is distinct from 'Heizung Hofweg 1 alt'
    or (select skonto_tiers from public.offers where id = pg_temp.id('older')) is distinct from '[]'::jsonb then
    raise exception 'the older header save of an offer without tiers answered %', v_answer;
  end if;
end;
$$;

-- Only Admin and Büro of the offer's organization save the tiers.
select pg_temp.expect_refusal('an employee''s header save',
  format('select pg_temp.header(%L, pg_temp.tiers_b(), ''67600000-0000-4000-8000-000000000003'')',
    pg_temp.id('revised')), 'not_authorized');
select pg_temp.expect_refusal('another organization''s header save',
  format('select pg_temp.header(%L, pg_temp.tiers_b(), ''67600000-0000-4000-8000-000000000004'',
    ''67600000-0000-4000-8000-000000000011'')', pg_temp.id('revised')), 'offer_not_found');

-- The tiers freeze with the sent revision: an older rendering, which printed none, is refused;
-- the revision keeps the tiers it was sent with when the next revision's draft changes them.
select pg_temp.fill(pg_temp.id(name)) from ids;
select pg_temp.expect_refusal('an older rendering of an offer with tiers',
  format('select pg_temp.send(%L, ''{"positionTypes": true, "adjustments": true}'')', pg_temp.id('revised')),
  'offer_not_editable');
select pg_temp.send(pg_temp.id('revised'), '{"positionTypes": true, "adjustments": true, "skontoTiers": true}');
select pg_temp.send(pg_temp.id('older'), '{"positionTypes": true, "adjustments": true}');
select public.start_offer_revision('67600000-0000-4000-8000-000000000002', '67600000-0000-4000-8000-000000000010',
  pg_temp.id('revised'), pg_temp.version(pg_temp.id('revised')), gen_random_uuid());
do $$
begin
  if (select skonto_tiers from public.offers where id = pg_temp.id('revised')) is distinct from pg_temp.tiers_a() then
    raise exception 'the next revision''s draft did not start with the sent tiers';
  end if;
end;
$$;
select pg_temp.header(pg_temp.id('revised'), pg_temp.tiers_b());
select pg_temp.send(pg_temp.id('revised'), '{"positionTypes": true, "adjustments": true, "skontoTiers": true}');
do $$
begin
  if pg_temp.revision_tiers(pg_temp.id('revised'), 1) is distinct from pg_temp.tiers_a()
    or pg_temp.revision_tiers(pg_temp.id('revised'), 2) is distinct from pg_temp.tiers_b()
    or pg_temp.revision_tiers(pg_temp.id('older'), 1) is distinct from '[]'::jsonb then
    raise exception 'the revisions froze the tiers %, % and %', pg_temp.revision_tiers(pg_temp.id('revised'), 1),
      pg_temp.revision_tiers(pg_temp.id('revised'), 2), pg_temp.revision_tiers(pg_temp.id('older'), 1);
  end if;
end;
$$;
-- The server role holds no update grant on a revision, and the guard refuses its owner too.
select pg_temp.expect_refusal('the server role changes a revision''s tiers',
  format('update public.offer_revisions set skonto_tiers = ''[]'' where offer_id = %L', pg_temp.id('revised')),
  '42501');
reset role;
select pg_temp.expect_refusal('a revision''s tiers change',
  format('update public.offer_revisions set skonto_tiers = ''[]'' where offer_id = %L', pg_temp.id('revised')),
  'event_ledger_history_immutable');
-- The check holds for every writer of a draft.
select pg_temp.expect_refusal('an owner''s write of tiers out of order',
  format('update public.offers set skonto_tiers = %L where id = %L',
    '[{"prepaymentShareBasisPoints": 5000, "skontoBasisPoints": 500}, {"prepaymentShareBasisPoints": 2000, "skontoBasisPoints": 200}]',
    pg_temp.id('plain')), '23514');
set local role service_role;

-- An Annahme of revision 1 while revision 2's draft holds other tiers restores revision 1's tiers
-- with its other terms: the accepted offer never shows tiers it was not sent with.
select pg_temp.header(pg_temp.id('decided'), pg_temp.tiers_a());
select pg_temp.send(pg_temp.id('decided'), '{"positionTypes": true, "adjustments": true, "skontoTiers": true}');
select public.start_offer_revision('67600000-0000-4000-8000-000000000002', '67600000-0000-4000-8000-000000000010',
  pg_temp.id('decided'), pg_temp.version(pg_temp.id('decided')), gen_random_uuid());
select pg_temp.header(pg_temp.id('decided'), pg_temp.tiers_b());
select public.accept_offer('67600000-0000-4000-8000-000000000002', '67600000-0000-4000-8000-000000000010',
  pg_temp.id('decided'), pg_temp.version(pg_temp.id('decided')), gen_random_uuid(), 1, 'Erika Musterfrau',
  (now() at time zone 'Europe/Berlin')::date, 'unterschrift', '', '{}',
  '{"netCents": 100000, "taxCents": 19000, "grossCents": 119000}');
do $$
begin
  if (select status from public.offers where id = pg_temp.id('decided')) is distinct from 'angenommen'
    or (select skonto_tiers from public.offers where id = pg_temp.id('decided')) is distinct from pg_temp.tiers_a() then
    raise exception 'the Annahme of revision 1 left the draft''s tiers %',
      (select skonto_tiers from public.offers where id = pg_temp.id('decided'));
  end if;
end;
$$;

-- The work's Skonto terms are the accepted revision's. A job without an order has none; another
-- organization's work, or a job read as a project, is no work of the organization.
select pg_temp.header(pg_temp.id('accepted'), pg_temp.tiers_a());
select pg_temp.send(pg_temp.id('accepted'), '{"positionTypes": true, "adjustments": true, "skontoTiers": true}');
select public.accept_offer('67600000-0000-4000-8000-000000000002', '67600000-0000-4000-8000-000000000010',
  pg_temp.id('accepted'), pg_temp.version(pg_temp.id('accepted')), gen_random_uuid(), 1, 'Erika Musterfrau',
  (now() at time zone 'Europe/Berlin')::date, 'unterschrift', '', '{}',
  '{"netCents": 100000, "taxCents": 19000, "grossCents": 119000}');
insert into ids
select 'job', (public.convert_offer_to_work('67600000-0000-4000-8000-000000000002',
  '67600000-0000-4000-8000-000000000010', pg_temp.id('accepted'), pg_temp.version(pg_temp.id('accepted')),
  gen_random_uuid(), 'job', 'Heizung Hofweg 1') ->> 'workId')::uuid;
do $$
declare
  v_terms jsonb := pg_temp.work_terms('job', pg_temp.id('job'));
begin
  if v_terms is distinct from jsonb_build_object('orders',
      jsonb_build_array(jsonb_build_object('tiers', pg_temp.tiers_a(), 'chosenTier', null)),
      'chargingBasis', null) then
    raise exception 'the work''s Skonto terms are %', v_terms;
  end if;
  if pg_temp.work_terms('job', '67600000-0000-4000-8000-000000000050') is distinct from '{"orders": [], "chargingBasis": null}'::jsonb
    or pg_temp.work_terms('job', pg_temp.id('job'), '67600000-0000-4000-8000-000000000011') is not null
    or pg_temp.work_terms('project', pg_temp.id('job')) is not null then
    raise exception 'work without an order or outside the organization reads terms';
  end if;
end;
$$;
-- A later change of the offer's tiers leaves the work's terms as accepted.
reset role;
update public.offers set skonto_tiers = pg_temp.tiers_b() where id = pg_temp.id('accepted');
set local role service_role;
do $$
begin
  if pg_temp.work_terms('job', pg_temp.id('job')) #> '{orders,0,tiers}' is distinct from pg_temp.tiers_a() then
    raise exception 'a changed offer changed the work''s terms to %', pg_temp.work_terms('job', pg_temp.id('job'));
  end if;
end;
$$;
reset role;

-- A field worker reads no tiers: no offer row, no revision, no work's terms. Another
-- organization's admin reads no offer of this one.
select set_config('request.jwt.claims',
  json_build_object('sub', '67600000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.offers where organization_id = '67600000-0000-4000-8000-000000000010') then
    raise exception 'the employee reads the organization''s offers';
  end if;
end;
$$;
select pg_temp.expect_refusal('the employee''s revision read', 'select skonto_tiers from public.offer_revisions', '42501');
select pg_temp.expect_refusal('the employee''s work terms read',
  'select public.get_work_skonto_terms(''67600000-0000-4000-8000-000000000010'', ''job'',
    ''67600000-0000-4000-8000-000000000050'')', '42501');
select pg_temp.expect_refusal('the employee''s header save',
  format('select public.update_offer(''67600000-0000-4000-8000-000000000003'',
    ''67600000-0000-4000-8000-000000000010'', %L, 1, gen_random_uuid(), ''T'', null, null, null,
    current_date, '''', '''', ''67600000-0000-4000-8000-000000000003'', ''[]''::jsonb)', pg_temp.id('plain')),
  '42501');
reset role;
select set_config('request.jwt.claims',
  json_build_object('sub', '67600000-0000-4000-8000-000000000004', 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.offers where organization_id = '67600000-0000-4000-8000-000000000010') then
    raise exception 'another organization''s admin reads the organization''s offers';
  end if;
end;
$$;
reset role;

rollback;
