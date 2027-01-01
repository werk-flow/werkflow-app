-- A Schlussrechnung's Skonto für Anzahlung: per VAT rate the whole work's net times one percentage, each
-- rounded half away from zero, copied when it takes its number and never changed; a changed amount, base,
-- rate or percentage, an allowance the office removed and totals that ignore it are refused at issue; the
-- office removes and takes it back only on its own Schlussrechnung draft; a field worker and another
-- organization do nothing; a Stornorechnung reads the allowances of the invoice it cancels; the issue with
-- allowances takes the next number of the Schlussrechnung kind's series, and its Storno stays in that series
-- (migrations 20271204110005_deduct_the_skonto_for_anzahlung_in_a_schlussrechnung.sql and
-- 20271204110001_issue_each_invoice_kind_from_its_number_series.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('38300000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'skonto-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('38300000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'skonto-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('38300000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'skonto-employee@example.test', '', now(), '{}',
 '{"first_name":"Lena","last_name":"Monteurin"}', now(), now()),
('38300000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'skonto-outsider@example.test', '', now(), '{}',
 '{"first_name":"Otto","last_name":"Fremd"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('38300000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Skonto', '38300000-0000-4000-8000-000000000001', 'SKOSQLA'),
('38300000-0000-4000-8000-000000000011', 'Fremde Haustechnik Skonto', '38300000-0000-4000-8000-000000000004', 'SKOSQLB');
insert into public.organization_members (organization_id, user_id, role) values
('38300000-0000-4000-8000-000000000010', '38300000-0000-4000-8000-000000000002', 'buero'),
('38300000-0000-4000-8000-000000000010', '38300000-0000-4000-8000-000000000003', 'employee');
insert into public.clients (id, organization_id, name, client_type, address) values
('38300000-0000-4000-8000-000000000020', '38300000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin');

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
grant execute on function pg_temp.expect_refusal(text, text, text) to service_role;

-- Grants: the new functions and the table stay server-only, and no row changes once written.
do $$
declare
  v_role text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    if has_function_privilege(v_role,
        'public.issue_final_invoice_with_allowances(uuid,uuid,uuid,integer,uuid,jsonb,text,date,jsonb,jsonb,jsonb,boolean,jsonb,uuid,text,text,bigint,text)',
        'EXECUTE')
      or has_function_privilege(v_role,
        'public.issue_final_invoice_with_work_skonto(uuid,uuid,uuid,integer,uuid,jsonb,text,date,jsonb,jsonb,jsonb,boolean,jsonb,uuid,text,text,bigint,text)',
        'EXECUTE')

      or has_function_privilege(v_role,
        'public.set_invoice_prepayment_skonto(uuid,uuid,uuid,uuid,boolean)', 'EXECUTE')
      or has_table_privilege(v_role, 'public.invoice_allowances', 'SELECT')
      or has_table_privilege(v_role, 'public.invoice_allowances', 'INSERT') then
      raise exception '% reaches the Skonto für Anzahlung', v_role;
    end if;
  end loop;
  if has_table_privilege('service_role', 'public.invoice_allowances', 'UPDATE')
    or has_table_privilege('service_role', 'public.invoice_allowances', 'DELETE') then
    raise exception 'the server may change a frozen allowance';
  end if;
end;
$$;

create temp table ids (name text primary key, id uuid) on commit drop;
grant select, insert on ids to service_role;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select id from ids where name = p_name $$;
grant execute on function pg_temp.id(text) to service_role;

-- The job's order agreed 2 % Skonto from 10 % Anzahlung and 5 % from 50 %.
create function pg_temp.tiers() returns jsonb language sql as $$
  select '[{"prepaymentShareBasisPoints": 1000, "skontoBasisPoints": 200},
    {"prepaymentShareBasisPoints": 5000, "skontoBasisPoints": 500}]'::jsonb
$$;
grant execute on function pg_temp.tiers() to service_role;

set local role service_role;

-- The job comes from an accepted offer with those tiers, through the offer's functions.
do $$
declare
  v_actor constant uuid := '38300000-0000-4000-8000-000000000002';
  v_org constant uuid := '38300000-0000-4000-8000-000000000010';
  v_offer uuid := public.create_offer(v_actor, v_org, gen_random_uuid(), 'Heizung Neubau',
    '38300000-0000-4000-8000-000000000020', null, null, null, null);
  v_document uuid := gen_random_uuid();
  v_version integer := 1;
begin
  perform public.update_offer(v_actor, v_org, v_offer, 1, gen_random_uuid(), 'Heizung Neubau', null, null, null,
    (now() at time zone 'Europe/Berlin')::date + 30, '', '', v_actor, pg_temp.tiers());
  perform public.save_offer_content(v_actor, v_org, v_offer, 1, gen_random_uuid(),
    '[{"title": "Heizung", "netCents": 100000, "positions": [{"kind": "free", "name": "Heizung",
      "description": "", "quantity": "1", "unit": "piece", "unitLabel": "Stk.", "unitPriceCents": 100000,
      "priceQuantity": 1, "taxRateBasisPoints": 1900, "amountCents": 100000,
      "positionType": {"kind": "normal"}}]}]'::jsonb,
    '{"netCents": 100000, "taxCents": 19000, "grossCents": 119000, "positionTypes": true}');
  select version into v_version from public.offers where id = v_offer;
  perform public.send_offer(v_actor, v_org, v_offer, v_version,
    (select content_version from public.offers where id = v_offer), gen_random_uuid(), 'post',
    (now() at time zone 'Europe/Berlin')::date, 'Hausverwaltung Lindenhof GmbH', 'Hofweg 1, 10117 Berlin',
    '{"positionTypes": true, "adjustments": true, "skontoTiers": true}', v_document,
    v_org || '/' || v_document || '/Angebot.pdf', 'Angebot.pdf', 2048, repeat('c', 64));
  select version into v_version from public.offers where id = v_offer;
  perform public.accept_offer(v_actor, v_org, v_offer, v_version, gen_random_uuid(), 1, 'Erika Musterfrau',
    (now() at time zone 'Europe/Berlin')::date, 'unterschrift', '', '{}',
    '{"netCents": 100000, "taxCents": 19000, "grossCents": 119000}');
  select version into v_version from public.offers where id = v_offer;
  insert into ids values ('job', (public.convert_offer_to_work(v_actor, v_org, v_offer, v_version,
    gen_random_uuid(), 'job', 'Heizung Neubau') ->> 'workId')::uuid);
end;
$$;

insert into ids
select name, public.create_invoice('38300000-0000-4000-8000-000000000002', '38300000-0000-4000-8000-000000000010',
  gen_random_uuid(), '38300000-0000-4000-8000-000000000020', 'job', pg_temp.id('job'), kind)
from (values ('anzahlung', 'anzahlungsrechnung'), ('abschlag', 'abschlagsrechnung'),
  ('final', 'schlussrechnung'), ('drafted', 'anzahlungsrechnung')) as cases(name, kind);
insert into ids values ('plain', public.create_invoice('38300000-0000-4000-8000-000000000002',
  '38300000-0000-4000-8000-000000000010', gen_random_uuid(), '38300000-0000-4000-8000-000000000020', null, null,
  'rechnung'));

-- The Schlussrechnung kind issues from its own series, the other kinds from „Standard“: the issue with
-- allowances takes its number there, under that series' lock, and its Storno stays in it.
insert into ids values ('final_series', (public.save_invoice_number_series('38300000-0000-4000-8000-000000000001',
  '38300000-0000-4000-8000-000000000010', null, null, '{"name": "Schlussrechnungen", "numberPrefix": "SR-",
  "numberWithYear": false, "numberMinDigits": 3, "nextNumber": 41, "numberYear": 2000, "active": true}') ->> 'id')::uuid);
insert into ids select 'standard_series', series_id from public.invoice_kind_series
where organization_id = '38300000-0000-4000-8000-000000000010' and kind = 'rechnung';
select public.set_invoice_kind_series('38300000-0000-4000-8000-000000000001', '38300000-0000-4000-8000-000000000010',
  jsonb_build_object('rechnung', pg_temp.id('standard_series'), 'anzahlungsrechnung', pg_temp.id('standard_series'),
    'abschlagsrechnung', pg_temp.id('standard_series'), 'schlussrechnung', pg_temp.id('final_series')));

create function pg_temp.line(p_net bigint, p_rate integer) returns jsonb language sql as $$
  select jsonb_build_object('name', 'Leistung', 'description', '', 'quantity', '1', 'unit', 'flat_rate',
    'unitPriceCents', p_net, 'priceQuantity', 1, 'taxCategory', 'S', 'taxRateBasisPoints', p_rate, 'netCents', p_net)
$$;
select public.save_invoice_draft('38300000-0000-4000-8000-000000000002', '38300000-0000-4000-8000-000000000010',
  pg_temp.id(name), 1, gen_random_uuid(),
  '{"serviceStart":"2037-11-02","serviceEnd":"2037-11-30","paymentDueDays":14,"discountDays":null,
    "discountBasisPoints":null,"orderReference":"","buyerReference":"","openingText":"","closingText":""}',
  lines, totals)
from (values
  ('anzahlung', jsonb_build_array(pg_temp.line(20000, 1900)),
    '{"lineNetCents":20000,"taxCents":3800,"grossCents":23800}'::jsonb),
  ('abschlag', jsonb_build_array(pg_temp.line(35000, 1900), pg_temp.line(5000, 700)),
    '{"lineNetCents":40000,"taxCents":7000,"grossCents":47000}'::jsonb),
  -- An Anzahlung still a draft: with it the share would reach the 50 % tier.
  ('drafted', jsonb_build_array(pg_temp.line(50000, 1900)),
    '{"lineNetCents":50000,"taxCents":9500,"grossCents":59500}'::jsonb),
  ('plain', jsonb_build_array(pg_temp.line(10000, 1900)),
    '{"lineNetCents":10000,"taxCents":1900,"grossCents":11900}'::jsonb),
  -- The whole work: 1.000,00 € at 19 % and 200,00 € at 7 %.
  ('final', jsonb_build_array(pg_temp.line(100000, 1900), pg_temp.line(20000, 700)),
    '{"lineNetCents":120000,"taxCents":20400,"grossCents":140400}'::jsonb)
) as cases(name, lines, totals);

create function pg_temp.snapshot() returns jsonb language sql as $$
  select '{"organizationName":"Haustechnik Sonnenberg","profile":{"companyName":"Haustechnik Sonnenberg GmbH"},
    "files":{"logo":null,"stationery_first":null,"stationery_following":null},
    "buyer":{"name":"Hausverwaltung Lindenhof GmbH","address":{"lines":["Hofweg 1"],"postalCode":"10117",
    "city":"Berlin","countryCode":"DE"}}}'::jsonb
$$;
-- The number the issue of p_name, or the Storno of an issued p_name, would take now.
create function pg_temp.next_number(p_name text) returns text language sql as $$
  select public.get_invoice_next_number('38300000-0000-4000-8000-000000000010', pg_temp.id(p_name))
    ->> 'nextInvoiceNumber'
$$;
do $$
declare
  v_name text;
begin
  foreach v_name in array array['anzahlung', 'abschlag'] loop
    perform public.issue_invoice('38300000-0000-4000-8000-000000000002', '38300000-0000-4000-8000-000000000010',
      pg_temp.id(v_name), 2, gen_random_uuid(), pg_temp.snapshot(), pg_temp.next_number(v_name),
      (now() at time zone 'Europe/Berlin')::date);
  end loop;
end;
$$;

create function pg_temp.deductions() returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('invoiceId', pg_temp.id('anzahlung'), 'taxCategory', 'S', 'taxRateBasisPoints', 1900,
      'netCents', 20000, 'taxCents', 3800),
    jsonb_build_object('invoiceId', pg_temp.id('abschlag'), 'taxCategory', 'S', 'taxRateBasisPoints', 1900,
      'netCents', 35000, 'taxCents', 6650),
    jsonb_build_object('invoiceId', pg_temp.id('abschlag'), 'taxCategory', 'S', 'taxRateBasisPoints', 700,
      'netCents', 5000, 'taxCents', 350))
$$;
create function pg_temp.allowance(p_rate integer, p_percent integer, p_basis bigint, p_amount bigint) returns jsonb
language sql as $$
  select jsonb_build_object('taxCategory', 'S', 'taxRateBasisPoints', p_rate, 'percentBasisPoints', p_percent,
    'basisCents', p_basis, 'amountCents', p_amount, 'reasonCode', '95', 'reason', 'Skonto für Anzahlung')
$$;
-- 2 % of 1.000,00 € and of 200,00 €; 19 % of 980,00 € and 7 % of 196,00 €, less the instalments' VAT.
create function pg_temp.skonto() returns jsonb language sql as $$
  select jsonb_build_array(pg_temp.allowance(1900, 200, 100000, 2000), pg_temp.allowance(700, 200, 20000, 400))
$$;
create function pg_temp.left_over() returns jsonb language sql as $$
  select '{"lineNetCents":57600,"taxCents":9192,"grossCents":66792}'::jsonb
$$;
create function pg_temp.issue_final(
  p_allowances jsonb, p_totals jsonb, p_version integer,
  p_actor uuid default '38300000-0000-4000-8000-000000000002',
  p_organization uuid default '38300000-0000-4000-8000-000000000010',
  p_removed boolean default false,
  p_tiers jsonb default pg_temp.tiers(),
  p_attempt_key uuid default gen_random_uuid(),
  p_expected_number text default pg_temp.next_number('final')
) returns jsonb language sql as $$
  select public.issue_final_invoice_with_allowances(p_actor, p_organization, pg_temp.id('final'), p_version, p_attempt_key,
    pg_temp.snapshot(), p_expected_number, (now() at time zone 'Europe/Berlin')::date, pg_temp.deductions(),
    p_totals, p_allowances, p_removed, p_tiers)
$$;
create function pg_temp.set_skonto(
  p_name text, p_removed boolean,
  p_actor uuid default '38300000-0000-4000-8000-000000000002',
  p_organization uuid default '38300000-0000-4000-8000-000000000010',
  p_attempt_key uuid default gen_random_uuid()
) returns void language sql as $$
  select public.set_invoice_prepayment_skonto(p_actor, p_organization, pg_temp.id(p_name), p_attempt_key,
    p_removed)
$$;

-- A changed allowance is refused at issue, each at the guard.
select pg_temp.expect_refusal(label, format('select pg_temp.issue_final(%L, %L, 2)', allowances, totals), refusal)
from (values
  ('an amount a cent above the rule', jsonb_build_array(pg_temp.allowance(1900, 200, 100000, 2001),
    pg_temp.allowance(700, 200, 20000, 400)), '{"lineNetCents":57599,"taxCents":9192,"grossCents":66791}'::jsonb,
    'invoice_skonto_moved'),
  ('a base that is not the rate''s whole work', jsonb_build_array(pg_temp.allowance(1900, 200, 80000, 1600),
    pg_temp.allowance(700, 200, 20000, 400)), '{"lineNetCents":58000,"taxCents":9268,"grossCents":67268}',
    'invoice_skonto_moved'),
  ('a rate left out', jsonb_build_array(pg_temp.allowance(1900, 200, 100000, 2000)),
    '{"lineNetCents":58000,"taxCents":9220,"grossCents":67220}', 'invoice_skonto_moved'),
  ('two percentages', jsonb_build_array(pg_temp.allowance(1900, 200, 100000, 2000),
    pg_temp.allowance(700, 500, 20000, 1000)), '{"lineNetCents":57000,"taxCents":9150,"grossCents":66150}',
    'invoice_skonto_moved'),
  ('a rate the work does not bill', pg_temp.skonto() || jsonb_build_array(jsonb_build_object('taxCategory', 'Z',
    'taxRateBasisPoints', 0, 'percentBasisPoints', 200, 'basisCents', 1000, 'amountCents', 20, 'reasonCode', '95',
    'reason', 'Skonto für Anzahlung')), '{"lineNetCents":57580,"taxCents":9192,"grossCents":66772}',
    'invoice_skonto_moved'),
  ('VAT computed before the Skonto', pg_temp.skonto(),
    '{"lineNetCents":57600,"taxCents":9600,"grossCents":67200}', 'invoice_deductions_moved'),
  ('totals that ignore the Skonto', pg_temp.skonto(),
    '{"lineNetCents":60000,"taxCents":9600,"grossCents":69600}', 'invoice_deductions_moved'),
  ('another reason', jsonb_build_array(pg_temp.allowance(1900, 200, 100000, 2000) || '{"reason":"Rabatt"}',
    pg_temp.allowance(700, 200, 20000, 400)), pg_temp.left_over(), '23514')
) as cases(label, allowances, totals, refusal);
select pg_temp.expect_refusal('a field worker''s issue', format('select pg_temp.issue_final(%L, %L, 2, %L)',
  pg_temp.skonto(), pg_temp.left_over(), '38300000-0000-4000-8000-000000000003'), 'not_authorized');
select pg_temp.expect_refusal('another organization''s issue', format('select pg_temp.issue_final(%L, %L, 2, %L, %L)',
  pg_temp.skonto(), pg_temp.left_over(), '38300000-0000-4000-8000-000000000004',
  '38300000-0000-4000-8000-000000000011'), 'invoice_not_found');

-- The office removes the Skonto only from its own Schlussrechnung draft.
select pg_temp.expect_refusal(label, statement, refusal)
from (values
  ('a field worker removes it', format('select pg_temp.set_skonto(%L, true, %L)', 'final',
    '38300000-0000-4000-8000-000000000003'), 'not_authorized'),
  ('another organization removes it', format('select pg_temp.set_skonto(%L, true, %L, %L)', 'final',
    '38300000-0000-4000-8000-000000000004', '38300000-0000-4000-8000-000000000011'), 'invoice_not_found'),
  ('a plain Rechnung', format('select pg_temp.set_skonto(%L, true)', 'plain'), 'invalid_input'),
  ('an issued Anzahlung', format('select pg_temp.set_skonto(%L, true)', 'anzahlung'), 'invoice_not_draft')
) as cases(label, statement, refusal);

-- Removed, it is refused at issue; taken back, it issues with the totals after it. Either change leaves the
-- draft's version, so an editor's save of the lines still applies, and writes its history entry.
do $$
declare
  v_attempt_key uuid := gen_random_uuid();
begin
  perform pg_temp.set_skonto('final', true, p_attempt_key => v_attempt_key);
  perform pg_temp.set_skonto('final', true, p_attempt_key => v_attempt_key);
  if (select (prepayment_skonto_removed, version) from public.invoices where id = pg_temp.id('final'))
      is distinct from (true, 2)
    or (select count(*) from public.invoice_events where invoice_id = pg_temp.id('final') and version = 2
      and event_type = 'saved' and payload = '{"prepaymentSkontoRemoved": true}'
      and actor_id = '38300000-0000-4000-8000-000000000002') <> 1 then
    raise exception 'removing and replaying the Skonto did not keep the version with one history entry';
  end if;
end;
$$;
-- Prepared while it stood, issued after its removal; and with it, even when the caller says it is removed.
select pg_temp.expect_refusal(label, format('select pg_temp.issue_final(%L, %L, 2, %L, %L, %L)', allowances,
  totals, '38300000-0000-4000-8000-000000000002', '38300000-0000-4000-8000-000000000010', removed),
  'invoice_skonto_moved')
from (values
  ('a Skonto prepared before its removal', pg_temp.skonto(), pg_temp.left_over(), false),
  ('a removed Skonto issued', pg_temp.skonto(), pg_temp.left_over(), true)
) as cases(label, allowances, totals, removed);
select pg_temp.set_skonto('final', false);
-- Only the 20000 net Anzahlung counts: 16.67 % reaches the 10 % threshold and earns 2 %.
-- Counting the 40000 net Abschlag too would reach 50 % and wrongly earn 5 %.
select pg_temp.expect_refusal(label, format('select pg_temp.issue_final(%L, %L, 2)', allowances, totals),
  'invoice_skonto_moved')
from (values
  ('the 50 % tier''s Skonto', jsonb_build_array(pg_temp.allowance(1900, 500, 100000, 5000),
    pg_temp.allowance(700, 500, 20000, 1000)), '{"lineNetCents":54000,"taxCents":8580,"grossCents":62580}'::jsonb),
  ('no Skonto where a tier is reached', '[]'::jsonb, '{"lineNetCents":60000,"taxCents":9600,"grossCents":69600}')
) as cases(label, allowances, totals);
-- A draft Anzahlung named among the deductions earns no tier: the copy never takes it.
select pg_temp.expect_refusal('the 50 % tier through a draft Anzahlung', format(
  'select public.issue_final_invoice_with_allowances(%L, %L, %L, 2, gen_random_uuid(), pg_temp.snapshot(), pg_temp.next_number(''final''),
    (now() at time zone ''Europe/Berlin'')::date, pg_temp.deductions() || %L::jsonb, %L, %L, false, pg_temp.tiers())',
  '38300000-0000-4000-8000-000000000002', '38300000-0000-4000-8000-000000000010', pg_temp.id('final'),
  jsonb_build_array(jsonb_build_object('invoiceId', pg_temp.id('drafted'), 'taxCategory', 'S',
    'taxRateBasisPoints', 1900, 'netCents', 50000, 'taxCents', 9500)),
  -- 5 % off: 19 % of 950,00 € and 7 % of 190,00 €, less the instalments' VAT; the guard alone would take it.
  '{"lineNetCents":54000,"taxCents":8580,"grossCents":62580}',
  jsonb_build_array(pg_temp.allowance(1900, 500, 100000, 5000), pg_temp.allowance(700, 500, 20000, 1000))),
  'invoice_skonto_moved');
-- Prepared from tiers the work no longer has, as when an order was converted into it meanwhile: refused.
select pg_temp.expect_refusal(label, format('select pg_temp.issue_final(%L, %L, 2, %L, %L, false, %L)',
  pg_temp.skonto(), pg_temp.left_over(), '38300000-0000-4000-8000-000000000002',
  '38300000-0000-4000-8000-000000000010', tiers), 'invoice_skonto_moved')
from (values
  ('tiers the work no longer has', '[]'),
  ('a conflict the work does not have', null)
) as cases(label, tiers);
-- Prepared while it was removed, issued after another session took it back: refused, not issued without it.
select pg_temp.expect_refusal('an issue prepared without the Skonto it has again', format(
  'select pg_temp.issue_final(%L, %L, 2, %L, %L, true)', '[]',
  '{"lineNetCents":60000,"taxCents":9600,"grossCents":69600}', '38300000-0000-4000-8000-000000000002',
  '38300000-0000-4000-8000-000000000010'), 'invoice_skonto_moved');
-- Numbered from the series a plain Rechnung takes, as the settings' legacy fields answer it: refused.
select pg_temp.expect_refusal('a Schlussrechnung numbered from the Rechnung''s series', format(
  'select pg_temp.issue_final(%L, %L, 2, p_expected_number => %L)', pg_temp.skonto(), pg_temp.left_over(),
  pg_temp.next_number('plain')), 'invoice_number_moved');

do $$
declare
  v_attempt_key uuid := gen_random_uuid();
  v_expected_number text := pg_temp.next_number('final');
  v_answer jsonb := pg_temp.issue_final(pg_temp.skonto(), pg_temp.left_over(), 2,
    p_attempt_key => v_attempt_key, p_expected_number => v_expected_number);
begin
  if pg_temp.issue_final(pg_temp.skonto(), pg_temp.left_over(), 2,
      p_attempt_key => v_attempt_key, p_expected_number => v_expected_number) is distinct from v_answer then
    raise exception 'replaying the Schlussrechnung issue did not return the first result';
  end if;
  perform pg_temp.expect_refusal('an issue retry with changed allowances', format(
    'select pg_temp.issue_final(%L, %L, 2, p_attempt_key => %L, p_expected_number => %L)',
    '[]', pg_temp.left_over(), v_attempt_key, v_expected_number), 'attempt_changed');
  if (select issue_snapshot -> 'originalFiledAtIssue' from public.invoices
      where id = pg_temp.id('final')) is distinct from 'false'::jsonb then
    raise exception 'the first issue did not freeze that the original was pending';
  end if;
  if (select (status, line_net_cents, tax_cents, gross_cents)::text from public.invoices
      where id = pg_temp.id('final')) is distinct from '(ausgestellt,57600,9192,66792)' then
    raise exception 'the Schlussrechnung was issued as % (answer %)',
      (select to_jsonb(invoice) from public.invoices invoice where invoice.id = pg_temp.id('final')), v_answer;
  end if;
  if (select (invoice_number, series_id) from public.invoices where id = pg_temp.id('final'))
      is distinct from ('SR-041'::text, pg_temp.id('final_series'))
    or (select next_number from public.invoice_number_series where id = pg_temp.id('final_series')) is distinct from 42
    or exists (select 1 from public.invoices where id in (pg_temp.id('anzahlung'), pg_temp.id('abschlag'))
      and series_id is distinct from pg_temp.id('standard_series'))
  then
    raise exception 'the Schlussrechnung did not take the next number of its kind''s series: %',
      (select to_jsonb(invoice) from public.invoices invoice where invoice.id = pg_temp.id('final'));
  end if;
end;
$$;
select pg_temp.expect_refusal('a Skonto removal retry with a changed removal flag', format(
  'select pg_temp.set_skonto(%L, false, p_attempt_key => %L)', 'final',
  (select attempt_key from public.invoice_events where invoice_id = pg_temp.id('final') and event_type = 'saved'
    and payload = '{"prepaymentSkontoRemoved": true}')), 'attempt_changed');
set constraints invoice_allowance_issued immediate;
set constraints invoice_deduction_issued immediate;

-- Frozen: never changed or deleted, none added; the reader answers them, the Stornorechnung's those it cancels.
select pg_temp.expect_refusal(label, statement, refusal)
from (values
  ('a frozen allowance changed', format('update public.invoice_allowances set amount_cents = 1 where invoice_id = %L',
    pg_temp.id('final')), '42501'),
  ('a frozen allowance deleted', format('delete from public.invoice_allowances where invoice_id = %L',
    pg_temp.id('final')), '42501'),
  ('an allowance added to an issued Schlussrechnung', format('insert into public.invoice_allowances
    (organization_id, invoice_id, tax_category, tax_rate_basis_points, percent_basis_points, basis_cents,
    amount_cents, reason_code, reason) values (%L, %L, ''Z'', 0, 200, 1000, 20, ''95'', ''Skonto für Anzahlung'')',
    '38300000-0000-4000-8000-000000000010', pg_temp.id('final')), 'invoice_issued'),
  ('an allowance on a plain draft', format('insert into public.invoice_allowances
    (organization_id, invoice_id, tax_category, tax_rate_basis_points, percent_basis_points, basis_cents,
    amount_cents, reason_code, reason) values (%L, %L, ''S'', 1900, 200, 10000, 200, ''95'', ''Skonto für Anzahlung'')',
    '38300000-0000-4000-8000-000000000010', pg_temp.id('plain')), 'invoice_issued')
) as cases(label, statement, refusal);
reset role;
-- Even a role that may write the table: the trigger keeps every row.
select pg_temp.expect_refusal(label, format(statement, pg_temp.id('final')), 'invoice_issued')
from (values
  ('a frozen allowance changed by the owner', 'update public.invoice_allowances set amount_cents = 1 where invoice_id = %L'),
  ('a frozen allowance deleted by the owner', 'delete from public.invoice_allowances where invoice_id = %L')
) as cases(label, statement);
set local role service_role;

do $$
declare
  v_storno uuid;
  v_expected jsonb := '[{"basisCents": 100000, "amountCents": 2000, "percentBasisPoints": 200, "taxRateBasisPoints": 1900},
    {"basisCents": 20000, "amountCents": 400, "percentBasisPoints": 200, "taxRateBasisPoints": 700}]';
begin
  if public.get_invoice_with_billing_positions('38300000-0000-4000-8000-000000000010', pg_temp.id('final'))
      -> 'allowances' is distinct from v_expected then
    raise exception 'the issued Schlussrechnung reads %', public.get_invoice_with_billing_positions(
      '38300000-0000-4000-8000-000000000010', pg_temp.id('final')) -> 'allowances';
  end if;
  if public.get_invoice_with_billing_positions('38300000-0000-4000-8000-000000000011', pg_temp.id('final'))
      is not null then
    raise exception 'another organization read the Schlussrechnung''s Skonto';
  end if;
  perform public.cancel_invoice('38300000-0000-4000-8000-000000000002', '38300000-0000-4000-8000-000000000010',
    pg_temp.id('final'), gen_random_uuid(), 'Falscher Rechnungsempfänger', true, pg_temp.next_number('final'),
    (now() at time zone 'Europe/Berlin')::date);
  select id into v_storno from public.invoices where cancels_invoice_id = pg_temp.id('final');
  -- Its correction is the whole work again: the Skonto comes off at the next issue.
  if (select (line_net_cents, tax_cents, gross_cents)::text from public.invoices
      where corrects_invoice_id = pg_temp.id('final')) is distinct from '(120000,20400,140400)' then
    raise exception 'the correction draft of a Schlussrechnung with Skonto stores %',
      (select to_jsonb(invoice) from public.invoices invoice where corrects_invoice_id = pg_temp.id('final'));
  end if;
  if (select (invoice_number, series_id) from public.invoices where id = v_storno)
      is distinct from ('SR-042'::text, pg_temp.id('final_series')) then
    raise exception 'the Stornorechnung left the Schlussrechnung''s series';
  end if;
  if public.get_invoice_with_billing_positions('38300000-0000-4000-8000-000000000010', v_storno) -> 'allowances'
      is distinct from v_expected
    or exists (select 1 from public.invoice_allowances where invoice_id = v_storno) then
    raise exception 'the Stornorechnung does not read the cancelled Skonto';
  end if;
end;
$$;
reset role;

-- A job billed on an Abrechnungsgrundlage deducts its reached tier. A newer version published after
-- the read refuses the prepared issue before it can take a number or freeze an allowance.
insert into public.jobs (id, organization_id, client_id, title, job_number, status, created_by)
values ('38300000-0000-4000-8000-000000000051', '38300000-0000-4000-8000-000000000010',
  '38300000-0000-4000-8000-000000000020', 'Heizung tauschen', 'S-51', 'nicht_bearbeitet',
  '38300000-0000-4000-8000-000000000001');

set constraints invoice_allowance_issued, invoice_deduction_issued deferred;
set local role service_role;
do $$
declare
  v_actor constant uuid := '38300000-0000-4000-8000-000000000002';
  v_org constant uuid := '38300000-0000-4000-8000-000000000010';
  v_job constant uuid := '38300000-0000-4000-8000-000000000051';
  v_client constant uuid := '38300000-0000-4000-8000-000000000020';
  v_today constant date := (clock_timestamp() at time zone 'Europe/Berlin')::date;
  v_initial_tiers constant jsonb := pg_temp.tiers();
  v_new_tiers constant jsonb := '[{"prepaymentShareBasisPoints":1000,"skontoBasisPoints":300},
    {"prepaymentShareBasisPoints":5000,"skontoBasisPoints":500}]';
  v_deposit uuid;
  v_final uuid;
  v_deductions jsonb;
  v_read_tiers jsonb;
  v_next_number text;
  v_attempt uuid := gen_random_uuid();
  v_header constant jsonb := '{"serviceStart":"2037-11-02","serviceEnd":"2037-11-30","paymentDueDays":14,
    "discountDays":null,"discountBasisPoints":null,"orderReference":"","buyerReference":"","openingText":"",
    "closingText":""}';
begin
  perform public.record_work_charging_basis(v_actor, v_org, 'job', v_job, 0, gen_random_uuid(), 'festpreis',
    'Erika Musterfrau', v_today, 'telefon', '', 100000, 'Heizung tauschen', null, null, v_initial_tiers);
  v_deposit := public.create_invoice(v_actor, v_org, gen_random_uuid(), v_client, 'job', v_job, 'anzahlungsrechnung');
  v_final := public.create_invoice(v_actor, v_org, gen_random_uuid(), v_client, 'job', v_job, 'schlussrechnung');
  perform public.save_invoice_draft(v_actor, v_org, v_deposit, 1, gen_random_uuid(), v_header,
    jsonb_build_array(pg_temp.line(20000, 1900)), '{"lineNetCents":20000,"taxCents":3800,"grossCents":23800}');
  perform public.issue_invoice(v_actor, v_org, v_deposit, 2, gen_random_uuid(), pg_temp.snapshot(),
    public.get_invoice_next_number(v_org, v_deposit) ->> 'nextInvoiceNumber', v_today);
  perform public.save_invoice_draft(v_actor, v_org, v_final, 1, gen_random_uuid(), v_header,
    jsonb_build_array(pg_temp.line(100000, 1900)), '{"lineNetCents":100000,"taxCents":19000,"grossCents":119000}');
  v_deductions := jsonb_build_array(jsonb_build_object('invoiceId', v_deposit, 'taxCategory', 'S',
    'taxRateBasisPoints', 1900, 'netCents', 20000, 'taxCents', 3800));
  v_read_tiers := public.get_work_skonto_terms(v_org, 'job', v_job) #> '{chargingBasis,tiers}';
  v_next_number := public.get_invoice_next_number(v_org, v_final) ->> 'nextInvoiceNumber';
  if v_read_tiers is distinct from v_initial_tiers then
    raise exception 'the draft did not read the initial charging-basis tiers';
  end if;

  -- A previous build can still issue with its order-only request. Ask for the wrong number so
  -- the old contract reaches the number check without issuing the fixture's only final draft.
  perform pg_temp.expect_refusal('the previous build reaches the number check with no offer tiers', format(
    'select public.issue_final_invoice_with_allowances(%L,%L,%L,2,%L,%L,%L,%L,%L,%L,%L,false,%L)',
    v_actor, v_org, v_final, v_attempt, pg_temp.snapshot(), 'WRONG-001', v_today, v_deductions,
    '{"lineNetCents":80000,"taxCents":15200,"grossCents":95200}', '[]', '[]'), 'invoice_number_moved');

  -- The new entry point refuses a field worker and another organization; the issue below proves the
  -- draft stayed unissued.
  perform pg_temp.expect_refusal(label, format(
    'select public.issue_final_invoice_with_work_skonto(%L,%L,%L,2,%L,%L,%L,%L,%L,%L,%L,false,%L)',
    actor, organization, v_final, gen_random_uuid(), pg_temp.snapshot(), v_next_number, v_today, v_deductions,
    '{"lineNetCents":78000,"taxCents":14820,"grossCents":92820}',
    jsonb_build_array(pg_temp.allowance(1900, 200, 100000, 2000)), v_read_tiers), refusal)
  from (values
    ('a field worker''s issue with work Skonto', '38300000-0000-4000-8000-000000000003'::uuid, v_org,
      'not_authorized'),
    ('another organization''s issue with work Skonto', '38300000-0000-4000-8000-000000000004'::uuid,
      '38300000-0000-4000-8000-000000000011'::uuid, 'invoice_not_found')
  ) as cases(label, actor, organization, refusal);

  perform public.record_work_charging_basis(v_actor, v_org, 'job', v_job, 1, gen_random_uuid(), 'festpreis',
    'Erika Musterfrau', v_today, 'telefon', '', 100000, 'Heizung tauschen', null, 'Skonto geändert', v_new_tiers);
  perform pg_temp.expect_refusal('an issue prepared with superseded charging-basis tiers', format(
    'select public.issue_final_invoice_with_work_skonto(%L,%L,%L,2,%L,%L,%L,%L,%L,%L,%L,false,%L)',
    v_actor, v_org, v_final, v_attempt, pg_temp.snapshot(), v_next_number, v_today, v_deductions,
    '{"lineNetCents":78000,"taxCents":14820,"grossCents":92820}',
    jsonb_build_array(pg_temp.allowance(1900, 200, 100000, 2000)), v_read_tiers), 'invoice_skonto_moved');

  -- The same draft, number and attempt can issue with the refreshed 3 % tier. The 50 % tier is not reached.
  v_read_tiers := public.get_work_skonto_terms(v_org, 'job', v_job) #> '{chargingBasis,tiers}';
  perform public.issue_final_invoice_with_work_skonto(v_actor, v_org, v_final, 2, v_attempt,
    pg_temp.snapshot(), v_next_number, v_today, v_deductions,
    '{"lineNetCents":77000,"taxCents":14630,"grossCents":91630}',
    jsonb_build_array(pg_temp.allowance(1900, 300, 100000, 3000)), false, v_read_tiers);
  if (select (invoice.status, invoice.invoice_number, invoice.gross_cents) from public.invoices invoice
      where invoice.id = v_final and invoice.organization_id = v_org)
      is distinct from ('ausgestellt'::text, v_next_number, 91630::bigint)
    or (select allowance.amount_cents from public.invoice_allowances allowance
      where allowance.invoice_id = v_final and allowance.organization_id = v_org
        and allowance.percent_basis_points = 300) is distinct from 3000::bigint then
    raise exception 'the Schlussrechnung did not freeze the reached charging-basis tier';
  end if;
end;
$$;
reset role;
set constraints invoice_allowance_issued, invoice_deduction_issued immediate;

-- Deleting the organization removes its frozen allowances with its invoices.
delete from public.organizations where id = '38300000-0000-4000-8000-000000000010';
do $$
begin
  if exists (select 1 from public.invoice_allowances
      where organization_id = '38300000-0000-4000-8000-000000000010') then
    raise exception 'an organization''s deletion left its allowances';
  end if;
end;
$$;

rollback;
