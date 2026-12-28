-- The months and one handover to the accountant (werk-flow/werkflow-planning#1337): which months are open, that a
-- preview names each cause once and counts what the closed batch then holds, that a close refuses a month its page did
-- not show, and what a replacement changes. What a batch copies and what stops it is in accounting_exports.sql, two
-- sessions at once in accounting_exports_concurrency.sql.
begin;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('13372000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'months-' || n || '@example.test', '', now(), '{}',
  '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()
from generate_series(1, 4) n;
insert into public.organizations (id, name, admin_id, unique_code)
select ('13372000-0000-4000-8000-0000000000' || n)::uuid, name, ('13372000-0000-4000-8000-00000000000' || admin)::uuid, code
from (values (10, 'Heizung Nord', 1, 'MONASQLA'), (11, 'Heizung Süd', 4, 'MONASQLB'), (12, 'Heizung Ost', 1, 'MONASQLC'),
  (13, 'Heizung West', 1, 'MONASQLD')) organization (n, name, admin, code);
insert into public.organization_members (organization_id, user_id, role) values
  ('13372000-0000-4000-8000-000000000010', '13372000-0000-4000-8000-000000000002', 'buero'),
  ('13372000-0000-4000-8000-000000000010', '13372000-0000-4000-8000-000000000003', 'employee');
insert into public.clients (id, organization_id, name, client_type)
select ('13372000-0000-4000-8000-0000000000' || n)::uuid, ('13372000-0000-4000-8000-0000000000' || org)::uuid, name, 'gewerblich'
from (values (20, 10, 'Familie Cramer'), (21, 10, 'Bäckerei Möhring'),
  (22, 10, 'Wohnungsbaugenossenschaft Neuhausen und Umland am Łuk'), (23, 13, 'Praxis Dr. Vogt')) customer (n, org, name);
insert into public.inventory_suppliers (id, organization_id, name)
values ('13372000-0000-4000-8000-000000000030', '13372000-0000-4000-8000-000000000012', 'Rohrhandel Muster');

create function pg_temp.id(n integer) returns uuid language sql as $$
  select ('13372000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
-- An invoice as its issue leaves it, for customer 20 to 22, with one line per rate of `rates` (of 100 € each).
create function pg_temp.issue(n integer, client integer, day date, rates integer[], number text default null,
  kind text default 'rechnung', cancels integer default null) returns void language sql as $$
  insert into public.invoices (id, organization_id, kind, client_id, recipient_client_id, status, invoice_number, issue_date,
    issued_at, issue_snapshot, line_net_cents, tax_cents, gross_cents, cancels_invoice_id, cancellation_reason)
  select pg_temp.id(n), pg_temp.id(10), kind, c.id, c.id, 'ausgestellt', coalesce(number, 'RE-' || n), day, now(),
    jsonb_build_object('buyer', jsonb_build_object('name', c.name) || case client when 21 then '{"address":{"lines":["Marktplatz 3"],
      "postalCode":"10117","city":"Berlin","countryCode":"UK"}}'::jsonb else '{}' end),
    total.net, total.tax, total.net + total.tax, pg_temp.id(cancels), case when cancels is not null then 'Falscher Preis' end
  from public.clients c cross join (
    select case when cancels is null then 1 else -1 end * coalesce(sum(10000), 0) as net,
      case when cancels is null then 1 else -1 end * coalesce(sum(rate), 0) as tax from unnest(rates) rate
  ) total
  where c.id = pg_temp.id(client);
  insert into public.invoice_lines (organization_id, invoice_id, position, name, quantity, unit, unit_price_cents,
    tax_category, tax_rate_basis_points, net_cents)
  select pg_temp.id(10), pg_temp.id(n), position, 'Heizung', case when cancels is null then 1 else -1 end, 'flat_rate', 10000,
    'S', rate, case when cancels is null then 10000 else -10000 end
  from unnest(rates) with ordinality line (rate, position);
$$;
-- January: 101 with two VAT rates, 102 cancelled by 103, 104 an Anzahlungsrechnung with a country that is none, 105 for
-- a customer whose name DATEV does not take. February: two numbers with a full stop. No row may come from 108, issued
-- before the first day, 109 of 0 €, and 110 of the running month.
set local session_replication_role = replica;
select pg_temp.issue(101, 20, '2026-01-05', '{1900,700}'), pg_temp.issue(102, 20, '2026-01-06', '{1900}'),
  pg_temp.issue(103, 20, '2026-01-07', '{1900}', cancels => 102),
  pg_temp.issue(104, 21, '2026-01-08', '{1900}', kind => 'anzahlungsrechnung'), pg_temp.issue(105, 22, '2026-01-31', '{1900}'),
  pg_temp.issue(106, 20, '2026-02-01', '{1900}', 'RE.106'), pg_temp.issue(107, 20, '2026-02-02', '{1900}', 'RE.107'),
  pg_temp.issue(108, 20, '2025-12-31', '{1900}'), pg_temp.issue(109, 20, '2026-03-01', '{}'),
  pg_temp.issue(110, 20, (now() at time zone 'Europe/Berlin')::date, '{1900}');
set local session_replication_role = origin;

create function pg_temp.refused(label text, statement text, expected text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    if sqlerrm is distinct from expected then raise exception '% raised % instead of %', label, sqlerrm, expected; end if;
    return;
  end;
  raise exception '% succeeded', label;
end $$;
create function pg_temp.expect(label text, actual jsonb, expected jsonb) returns void language plpgsql as $$
begin
  if actual is distinct from expected then raise exception '%: expected %, not %', label, expected, actual; end if;
end $$;
create function pg_temp.map(expected integer, changed jsonb default '{}', deposit text default null, org integer default 10,
  actor integer default 1) returns integer language sql as $$
  select public.save_accounting_mapping(pg_temp.id(actor), pg_temp.id(org), expected, gen_random_uuid(),
    '{"chart":"SKR03","adviser_number":1001,"client_number":1,"account_length":4,"fiscal_year_start_month":1,
      "reversal_style":"general_reversal","customer_invoices_from":"2026-01-01"}'::jsonb || changed,
    '[{"purpose":"revenue","tax_category":"S","tax_rate_basis_points":1900,"account_number":"8400"},
      {"purpose":"revenue","tax_category":"S","tax_rate_basis_points":700,"account_number":"8300"},
      {"purpose":"expense","tax_category":"S","tax_rate_basis_points":1900,"account_number":"3400"}]'::jsonb
    || case when deposit is null then '[]' else jsonb_build_array(jsonb_build_object('purpose', 'deposit',
      'tax_category', 'S', 'tax_rate_basis_points', 1900, 'account_number', deposit)) end);
$$;
create function pg_temp.partner(client integer, expected integer, given jsonb) returns integer language sql as $$
  select public.save_accounting_partner_account(pg_temp.id(2), pg_temp.id(10), pg_temp.id(client), null, expected,
    gen_random_uuid(), '{"holder_kind":"company"}'::jsonb || given);
$$;
create function pg_temp.preview(month date, replaces uuid default null, org integer default 10) returns jsonb language sql as $$
  select public.preview_accounting_export(pg_temp.id(1), pg_temp.id(org), month,
    (month + interval '1 month - 1 day')::date, replaces);
$$;
-- The findings with the names of the partners and the numbers of the documents.
create function pg_temp.causes(month date, replaces uuid default null, org integer default 10) returns jsonb language sql as $$
  select coalesce(jsonb_agg(finding || jsonb_build_object(
    'partners', (select jsonb_agg(partner -> 'name' order by partner ->> 'name') from jsonb_array_elements(finding -> 'partners') partner),
    'documents', (select jsonb_agg(document -> 'document_number' order by place)
      from jsonb_array_elements(finding -> 'documents') with ordinality stated (document, place))) order by place), '[]')
  from jsonb_array_elements(pg_temp.preview(month, replaces, org) -> 'findings') with ordinality given (finding, place);
$$;
create function pg_temp.close(month date, shown text, replaces uuid default null, key uuid default gen_random_uuid(),
  org integer default 10) returns uuid language sql as $$
  select public.close_accounting_export(pg_temp.id(1), pg_temp.id(org), key, month,
    (month + interval '1 month - 1 day')::date, shown, replaces);
$$;
create function pg_temp.fingerprint(month date, replaces uuid default null, org integer default 10) returns text language sql as $$
  select pg_temp.preview(month, replaces, org) ->> 'fingerprint';
$$;
create function pg_temp.batch(batch uuid, org integer default 10) returns jsonb language sql as $$
  select public.get_accounting_export(pg_temp.id(1), pg_temp.id(org), batch);
$$;
create function pg_temp.months(before date default null, most integer default 24, org integer default 10) returns jsonb
language sql as $$ select public.list_accounting_months(pg_temp.id(1), pg_temp.id(org), before, most); $$;
-- The rows as [month, state, documents, sum, findings, number, replaced number].
create function pg_temp.short(answer jsonb) returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_array(entry -> 'month', entry -> 'state', entry -> 'document_count', entry -> 'sum_cents',
    entry -> 'finding_count', entry -> 'number', entry -> 'replaces_number') order by place), '[]')
  from jsonb_array_elements(answer -> 'rows') with ordinality given (entry, place);
$$;
-- A transaction signals once per organization. Consume each signal so one source cannot cover another.
-- Only this fixture can remove a signal. The writes under test still run as service_role.
create function pg_temp.expect_signal(source text) returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.open_item_signals where organization_id = pg_temp.id(12);
  if not found then raise exception 'missing accounting signal after %', source; end if;
end $$;
revoke all on function pg_temp.expect_signal(text) from public;
grant execute on all functions in schema pg_temp to service_role;
set local role service_role;

-- What is open, and each cause once, however many documents it stops.
do $$
declare
  january constant date := '2026-01-01';
  numbers constant jsonb := '{"reason":"partner_account_missing","partners":["Bäckerei Möhring","Familie Cramer",
    "Wohnungsbaugenossenschaft Neuhausen und Umland am Łuk"],"documents":["RE-101","RE-102","RE-103","RE-104","RE-105"]}';
  deposit constant jsonb := '{"reason":"account_missing","purpose":"deposit","tax_category":"S","tax_rate_basis_points":1900,
    "partners":["Bäckerei Möhring"],"documents":["RE-104"]}';
  country constant jsonb := '{"reason":"partner_address_not_allowed","fields":[{"field":"country_code","value":"UK"}],
    "partners":["Bäckerei Möhring"],"documents":["RE-104"]}';
  long_name constant jsonb := '{"reason":"partner_name_not_allowed","value":"Wohnungsbaugenossenschaft Neuhausen und Umland am Łuk",
    "length":53,"max_length":50,"characters":["Ł"],"partners":["Wohnungsbaugenossenschaft Neuhausen und Umland am Łuk"],
    "documents":["RE-105"]}';
  supplier_side constant jsonb := '{"reason":"partner_account_outside_range","first_number":"10000","last_number":"69999",
    "partners":["Wohnungsbaugenossenschaft Neuhausen und Umland am Łuk"],"documents":["RE-105"]}';
begin
  perform pg_temp.expect('no mapping: no month', pg_temp.months(), '{"rows":[],"next_before":null}');
  perform pg_temp.refused('a preview without a mapping', $q$select pg_temp.preview('2026-01-01')$q$, 'accounting_mapping_missing');
  perform pg_temp.map(0, '{"customer_invoices_from":"2099-01-01"}');
  perform pg_temp.expect('the first day is still to come', pg_temp.months(), '{"rows":[],"next_before":null}');
  perform pg_temp.map(1);
  perform pg_temp.expect('two ended months are open', pg_temp.short(pg_temp.months()),
    '[["2026-02-01","open",2,23800,3,null,null],["2026-01-01","open",5,46400,2,null,null]]');
  perform pg_temp.expect('January: all missing numbers are one cause', pg_temp.causes(january), jsonb_build_array(numbers, deposit));
  perform pg_temp.expect('February: one cause per character, and January comes first', pg_temp.causes('2026-02-01'),
    '[{"reason":"partner_account_missing","partners":["Familie Cramer"],"documents":["RE.106","RE.107"]},
      {"reason":"document_number_not_allowed","max_length":36,"is_too_long":false,"characters":["."],
        "partners":["Familie Cramer"],"documents":["RE.106","RE.107"]},
      {"reason":"earlier_period","month":"2026-01-01","partners":["Bäckerei Möhring","Familie Cramer",
        "Wohnungsbaugenossenschaft Neuhausen und Umland am Łuk"],"documents":["RE-101","RE-102","RE-103","RE-104","RE-105"]}]');
  perform pg_temp.expect('February counts its own documents alone', pg_temp.preview('2026-02-01') -> 'document_count', '2');

  -- DATEV would read a customer on 70005 as a supplier. Saving does not refuse it, the month does.
  perform pg_temp.partner(20, 0, '{"account_number":"10001"}');
  perform pg_temp.partner(21, 0, '{"account_number":"10002"}');
  perform pg_temp.partner(22, 0, '{"account_number":"70005"}');
  perform pg_temp.map(2, '{}', '1718');
  perform pg_temp.expect('a range, a name and a country', pg_temp.causes(january), jsonb_build_array(supplier_side, long_name, country));
  perform pg_temp.partner(21, 1, '{"account_number":"10002","street":"Marktplatz 3","address_addition":"","postal_code":"10117",
    "city":"Berlin","country_code":"DE"}');
  perform pg_temp.partner(22, 1, '{"account_number":"70005","name":"WBG Neuhausen"}');
  perform pg_temp.expect('a customer on a supplier''s number', pg_temp.causes(january), jsonb_build_array(supplier_side));
  perform pg_temp.refused('closing it', $q$select pg_temp.close('2026-01-01', pg_temp.fingerprint('2026-01-01'))$q$,
    'accounting_export_blocked');
  perform pg_temp.partner(22, 2, '{"account_number":"1000500","name":"WBG Neuhausen"}');
  perform pg_temp.expect('a wrong length has its own reason', pg_temp.causes(january), jsonb_build_array(supplier_side
    - array['first_number', 'last_number'] || '{"reason":"partner_account_not_allowed","required_length":5}'));
  perform pg_temp.partner(22, 3, '{"account_number":"10003","name":"WBG Neuhausen"}');
  perform pg_temp.expect('nothing is left', pg_temp.causes(january), '[]');
end $$;
-- A country that was saved before saving checked it.
reset role;
update public.accounting_partner_accounts set country_code = 'AB' where client_id = pg_temp.id(21);
set local role service_role;
do $$
begin
  perform pg_temp.expect('a wrong country stored earlier', pg_temp.causes('2026-01-01'), '[{"reason":"partner_address_not_allowed",
    "fields":[{"field":"country_code","value":"AB"}],"partners":["Bäckerei Möhring"],"documents":["RE-104"]}]');
  perform pg_temp.refused('closing it', $q$select pg_temp.close('2026-01-01', pg_temp.fingerprint('2026-01-01'))$q$,
    'accounting_export_blocked');
  perform pg_temp.partner(21, 2, '{"account_number":"10002","street":"Marktplatz 3","address_addition":"","postal_code":"10117",
    "city":"Berlin","country_code":"DE"}');
end $$;

-- The preview counts what the batch then holds, and a close takes only what its page showed.
do $$
declare
  key constant uuid := gen_random_uuid();
  shown constant jsonb := pg_temp.preview('2026-01-01');
  changed record;
  batch uuid;
  closed jsonb;
begin
  perform pg_temp.expect('the totals before closing', shown -> 'totals', '{"customer_invoice":{"documents":5,"bookings":6,
    "debit_cents":58300,"credit_cents":11900,"open_change_cents":46400}}');
  perform pg_temp.expect('no comparison without a replaced batch', shown -> 'changes', 'null');
  perform pg_temp.expect('a document with two rates', shown #> '{documents,0}', jsonb_build_object('kind', 'customer_invoice',
    'source_id', pg_temp.id(101), 'is_reversal', false, 'invoice_id', pg_temp.id(101), 'document_number', 'RE-101',
    'document_date', '2026-01-05', 'invoice_kind', 'rechnung', 'sum_cents', 22600, 'partner', jsonb_build_object(
      'client_id', pg_temp.id(20), 'supplier_id', null, 'name', 'Familie Cramer', 'account_number', '10001'),
    'bookings', '[{"purpose":"revenue","tax_category":"S","tax_rate_basis_points":700,"contra_account_number":"8300",
        "tax_key":null,"side":"debit","amount_cents":10700,"problems":[]},
      {"purpose":"revenue","tax_category":"S","tax_rate_basis_points":1900,"contra_account_number":"8400","tax_key":null,
        "side":"debit","amount_cents":11900,"problems":[]}]'::jsonb));
  perform pg_temp.expect('an unchanged month keeps its fingerprint', to_jsonb(pg_temp.fingerprint('2026-01-01')),
    shown -> 'fingerprint');
  perform pg_temp.refused('no fingerprint', $q$select pg_temp.close('2026-01-01', null)$q$, 'accounting_export_changed');
  -- None of these moves the number of documents or the sum. Each refusal takes its change back.
  for changed in select * from (values
      ('another customer number', $q$pg_temp.partner(20, 1, '{"account_number":"10009"}')$q$),
      ('another customer name', $q$pg_temp.partner(22, 4, '{"account_number":"10003","name":"WBG Neuhausen eG"}')$q$),
      ('another account', $q$pg_temp.map(3, '{}', '1719')$q$),
      ('another setting of the file', $q$pg_temp.map(3, '{"adviser_number":1002}', '1718')$q$)) given (label, statement) loop
    perform pg_temp.refused(changed.label, format('select %s, pg_temp.close(%L, %L)', changed.statement, '2026-01-01',
      shown ->> 'fingerprint'), 'accounting_export_changed');
  end loop;
  if exists (select 1 from public.accounting_exports where organization_id = pg_temp.id(10)) then
    raise exception 'a refused close left a batch';
  end if;
  batch := pg_temp.close('2026-01-01', shown ->> 'fingerprint', key => key);
  closed := pg_temp.batch(batch);
  perform pg_temp.expect('the totals after closing', closed -> 'totals', shown -> 'totals');
  perform pg_temp.expect('the bookings after closing', (
    select jsonb_agg(jsonb_build_array(item -> 'document_number', item -> 'contra_account_number', item -> 'side', item -> 'amount_cents')
      order by place) from jsonb_array_elements(closed -> 'items') with ordinality given (item, place)), (
    select jsonb_agg(jsonb_build_array(document -> 'document_number', booking -> 'contra_account_number', booking -> 'side',
      booking -> 'amount_cents') order by given.place, stated.place)
    from jsonb_array_elements(shown -> 'documents') with ordinality given (document, place)
    cross join jsonb_array_elements(document -> 'bookings') with ordinality stated (booking, place)));
  perform pg_temp.expect('who closed it', closed #> '{events,0,actor_name}', '"Erika Musterfrau"');
  perform pg_temp.expect('a repeated close answers the first batch', to_jsonb(pg_temp.close('2026-01-01',
    shown ->> 'fingerprint', key => key)), to_jsonb(batch));
  perform pg_temp.refused('the key with another fingerprint', format($q$select pg_temp.close('2026-01-01', '', key => %L)$q$, key),
    'attempt_changed');
  perform pg_temp.refused('the month again', $q$select pg_temp.close('2026-01-01', pg_temp.fingerprint('2026-01-01'))$q$,
    'accounting_export_empty');
  perform pg_temp.expect('nothing is left to close', pg_temp.preview('2026-01-01') -> 'document_count', '0');
  perform pg_temp.expect('January is closed and no longer stops February', pg_temp.short(pg_temp.months()),
    '[["2026-02-01","open",2,23800,1,null,null],["2026-01-01","draft",5,46400,null,1,null]]');
end $$;

-- A late invoice opens its month once more. A rejected batch says whether its correction would change anything.
reset role;
set local session_replication_role = replica;
select pg_temp.issue(111, 20, '2026-01-20', '{1900}');
set local session_replication_role = origin;
set local role service_role;
do $$
declare
  first constant uuid := (select id from public.accounting_exports where organization_id = pg_temp.id(10));
  deposit constant jsonb := jsonb_build_object('source_id', pg_temp.id(104), 'is_reversal', false, 'document_number', 'RE-104',
    'bookings', '[{"purpose":"deposit","tax_category":"S","tax_rate_basis_points":1900,
      "before":{"document_number":"RE-104","document_date":"2026-01-08","account_number":"10002","contra_account_number":"1718","tax_key":null,"side":"debit","amount_cents":11900},
      "after":{"document_number":"RE-104","document_date":"2026-01-08","account_number":"10002","contra_account_number":"1719","tax_key":null,"side":"debit","amount_cents":11900}}]'::jsonb);
begin
  perform public.record_accounting_export_state(pg_temp.id(2), pg_temp.id(10), first, gen_random_uuid(), 'rejected', 'Konto falsch');
  perform pg_temp.expect('the late invoice beside the rejected batch', pg_temp.short(pg_temp.months()),
    '[["2026-02-01","open",2,23800,2,null,null],["2026-01-01","open",1,11900,0,null,null],["2026-01-01","rejected",5,46400,null,1,null]]');
  perform pg_temp.expect('since when it is rejected', pg_temp.months() #> '{rows,2,state_at}', (
    select to_jsonb(event.created_at) from public.accounting_export_events event
    where event.export_id = first and event.state = 'rejected' and event.organization_id = pg_temp.id(10)));
  perform pg_temp.expect('nothing changed since', pg_temp.preview('2026-01-01', first) -> 'changes',
    '{"is_changed":false,"unchanged_count":5,"documents":[],"partners":[],"settings":{}}');
  perform pg_temp.map(3, '{}', '1719');
  perform pg_temp.expect('another account', pg_temp.preview('2026-01-01', first) -> 'changes', jsonb_build_object('is_changed', true,
    'unchanged_count', 4, 'documents', jsonb_build_array(deposit), 'partners', '[]'::jsonb, 'settings', '{}'::jsonb));
  perform pg_temp.map(4, '{"adviser_number":1002}', '1718');
  perform pg_temp.expect('only a setting of the file', pg_temp.preview('2026-01-01', first) -> 'changes', '{"is_changed":true,
    "unchanged_count":5,"documents":[],"partners":[],"settings":{"adviser_number":{"before":1001,"after":1002}}}');
  perform pg_temp.map(5, '{}', '1718');
  perform pg_temp.partner(22, 4, '{"account_number":"10003","name":"WBG Neuhausen eG"}');
  perform pg_temp.expect('only a name', (select jsonb_build_array(shown #> '{changes,is_changed}', shown #> '{changes,documents}',
      shown #> '{changes,partners,0,before,0,name}', shown #> '{changes,partners,0,after,0,name}')
    from pg_temp.preview('2026-01-01', first) shown), '[true,[],"WBG Neuhausen","WBG Neuhausen eG"]');
  perform pg_temp.partner(20, 1, '{"account_number":"10011"}');
  perform pg_temp.expect('another customer number', (select jsonb_agg(jsonb_build_array(document -> 'document_number',
      document #> '{bookings,0,before,account_number}', document #> '{bookings,0,after,account_number}') order by document ->> 'document_number')
    from jsonb_array_elements(pg_temp.preview('2026-01-01', first) #> '{changes,documents}') document),
    '[["RE-101","10001","10011"],["RE-102","10001","10011"],["RE-103","10001","10011"]]');
end $$;
reset role;
set local session_replication_role = replica;
select pg_temp.issue(112, 22, '2026-01-25', '{1900}', cancels => 105);
set local session_replication_role = origin;
set local role service_role;
do $$
declare
  first constant uuid := (select id from public.accounting_exports where organization_id = pg_temp.id(10));
  shown constant jsonb := pg_temp.preview('2026-01-01', first);
  second uuid;
  saved constant jsonb := pg_temp.batch(first);
begin
  perform pg_temp.refused('a replacement with a different end date', format(
    $q$select public.close_accounting_export(%L,%L,gen_random_uuid(),'2026-01-01','2026-01-30',%L,%L)$q$,
    pg_temp.id(1), pg_temp.id(10), shown ->> 'fingerprint', first), 'invalid_input');
  perform pg_temp.refused('a replacement by an employee', format(
    $q$select public.close_accounting_export(%L,%L,gen_random_uuid(),'2026-01-01','2026-01-31',%L,%L)$q$,
    pg_temp.id(3), pg_temp.id(10), shown ->> 'fingerprint', first), 'not_authorized');
  perform pg_temp.expect('a Storno that came later', (select document #> '{bookings,0,before}'
    from jsonb_array_elements(shown #> '{changes,documents}') document where document ->> 'document_number' = 'RE-112'), 'null');
  perform pg_temp.refused('a correction with the fingerprint of the open month', format(
    $q$select pg_temp.close('2026-01-01', pg_temp.fingerprint('2026-01-01'), %L)$q$, first), 'accounting_export_changed');
  perform pg_temp.expect('a refused correction moves no fact',
    (select to_jsonb(count(*)) from public.accounting_export_facts where organization_id = pg_temp.id(10) and export_id = first), '5');
  second := pg_temp.close('2026-01-01', shown ->> 'fingerprint', first);
  if (pg_temp.batch(first) - array['state','events']) is distinct from (saved - array['state','events'])
      or not (pg_temp.batch(first) -> 'events' @> (saved -> 'events')) then
    raise exception 'a correction must preserve the original file and every earlier event';
  end if;
  perform pg_temp.expect('the totals of the correction', pg_temp.batch(second) -> 'totals', shown -> 'totals');
  perform pg_temp.expect('the correction and what it replaced', pg_temp.short(pg_temp.months()),
    '[["2026-02-01","open",2,23800,2,null,null],["2026-01-01","open",1,11900,0,null,null],["2026-01-01","draft",6,34500,null,2,1],
      ["2026-01-01","replaced",5,46400,null,1,null]]');

  -- A page holds whole months, and the pages together hold every row.
  perform pg_temp.expect('the first page', pg_temp.months(most => 1) - 'rows', '{"next_before":"2026-02-01"}');
  perform pg_temp.expect('its rows', pg_temp.short(pg_temp.months(most => 1)), '[["2026-02-01","open",2,23800,2,null,null]]');
  perform pg_temp.expect('the last page', pg_temp.months('2026-02-01', 1) - 'rows', '{"next_before":null}');
  perform pg_temp.expect('its rows, where nothing is counted', pg_temp.short(pg_temp.months('2026-02-01', 1)),
    '[["2026-01-01","open",1,11900,null,null,null],["2026-01-01","draft",6,34500,null,2,1],["2026-01-01","replaced",5,46400,null,1,null]]');
  perform pg_temp.refused('a page inside a month', $q$select pg_temp.months('2026-02-02')$q$, 'invalid_input');
  perform pg_temp.refused('a page of no size', 'select pg_temp.months(most => 0)', 'invalid_input');
end $$;

-- A supplier on a customer's number is stopped the same way.
reset role;
set local session_replication_role = replica;
insert into public.supplier_invoices (id, organization_id, original_document_id, content_hash, state, version, created_by)
values (pg_temp.id(201), pg_temp.id(12), gen_random_uuid(), repeat('a', 64), 'approved', 2, pg_temp.id(1));
insert into public.supplier_invoice_revisions (id, organization_id, supplier_invoice_id, version, value_source, kind,
  supplier_id, invoice_number, issue_date, gross_cents, created_by)
values (pg_temp.id(202), pg_temp.id(12), pg_temp.id(201), 1, 'typed', 'invoice', pg_temp.id(30), 'R-1', '2026-02-03', 11900, pg_temp.id(1));
insert into public.supplier_invoice_taxes (organization_id, revision_id, tax_category, tax_rate_basis_points, net_cents, tax_cents)
values (pg_temp.id(12), pg_temp.id(202), 'S', 1900, 10000, 1900);
insert into public.supplier_invoice_events (organization_id, supplier_invoice_id, event_type, state, version, actor_id, attempt_key)
values (pg_temp.id(12), pg_temp.id(201), 'approved', 'approved', 2, pg_temp.id(1), gen_random_uuid());
set local session_replication_role = origin;
set constraints public.signal_open_item_change immediate;
set local role service_role;
do $$
declare
  give constant text := $q$select public.save_accounting_partner_account(%L, %L, null, %L, %s, gen_random_uuid(), %L)$q$;
begin
  perform pg_temp.map(0, '{"customer_invoices_from":null,"supplier_invoices_from":"2026-01-01"}', org => 12);
  perform pg_temp.expect_signal('mapping');
  execute format(give, pg_temp.id(1), pg_temp.id(12), pg_temp.id(30), 0, '{"account_number":"10050","holder_kind":"company"}');
  perform pg_temp.expect_signal('partner insert');
  perform pg_temp.expect('a supplier on a customer''s number', pg_temp.causes('2026-02-01', org => 12),
    '[{"reason":"partner_account_outside_range","first_number":"70000","last_number":"99999","partners":["Rohrhandel Muster"],
      "documents":["R-1"]}]');
  perform pg_temp.refused('closing it', $q$select pg_temp.close('2026-02-01', pg_temp.fingerprint('2026-02-01', org => 12),
    org => 12)$q$, 'accounting_export_blocked');
  execute format(give, pg_temp.id(1), pg_temp.id(12), pg_temp.id(30), 1, '{"account_number":"70050","holder_kind":"company"}');
  perform pg_temp.expect_signal('partner update');
  perform pg_temp.close('2026-02-01', pg_temp.fingerprint('2026-02-01', org => 12), org => 12);
  perform pg_temp.expect_signal('handover');
  perform pg_temp.expect('on its own side it closes', pg_temp.short(pg_temp.months(org => 12)),
    '[["2026-02-01","draft",1,11900,null,1,null]]');
end $$;

-- Only Admin and Büro of the organization, and only its own batches.
do $$
declare
  actor integer;
  call text;
begin
  perform pg_temp.expect('Büro sees the same months as Admin',
    public.list_accounting_months(pg_temp.id(2), pg_temp.id(10)), pg_temp.months());
  perform pg_temp.refused('an Admin cannot list a foreign organization',
    format('select public.list_accounting_months(%L, %L)', pg_temp.id(1), pg_temp.id(11)), 'not_authorized');
  foreach actor in array array[3, 4] loop
    foreach call in array array['public.list_accounting_months(%L, %L)', 'public.preview_accounting_export(%L, %L, ''2026-01-01'', ''2026-01-31'')',
      'public.close_accounting_export(%L, %L, gen_random_uuid(), ''2026-01-01'', ''2026-01-31'', '''')'] loop
      perform pg_temp.refused(format('%s by actor %s', call, actor), format('select ' || call, pg_temp.id(actor),
        pg_temp.id(10)), 'not_authorized');
    end loop;
  end loop;
  perform pg_temp.map(0, org => 11, actor => 4);
  perform pg_temp.expect('another organization sees none of it', public.list_accounting_months(pg_temp.id(4), pg_temp.id(11)),
    '{"rows":[],"next_before":null}');
  perform pg_temp.refused('a comparison with a foreign batch', format($q$select public.preview_accounting_export(%L, %L,
    '2026-01-01', '2026-01-31', %L)$q$, pg_temp.id(4), pg_temp.id(11), (select id from public.accounting_exports
      where organization_id = pg_temp.id(10) and number = 2)), 'accounting_export_not_found');
  if exists (select 1 from pg_proc cross join unnest(array['anon', 'authenticated']) client
      where pronamespace in ('app_private'::regnamespace, 'public'::regnamespace)
        and proname in ('preview_accounting_export', 'list_accounting_months', 'accounting_months',
        'accounting_export_preview', 'accounting_export_fingerprint', 'datev_text_fault', 'datev_address_faults')
        and has_function_privilege(client, oid, 'EXECUTE')) then
    raise exception 'a browser role reaches the months';
  end if;
end $$;
reset role;

-- One page of the list after years of handovers: the invoices and what stands in a batch are read once per run, and the
-- lines and bookings only of the months on the page. Counted with the transaction's own row counters.
set local session_replication_role = replica;
-- Twenty invoices a month, each month closed into one batch.
create function pg_temp.hand_over(first integer, last integer) returns void language sql as $$
  insert into public.accounting_exports (id, organization_id, number, period_from, period_to, fiscal_year_start, covered_kinds,
    mapping_id, created_by, attempt_key)
  select md5('batch' || m)::uuid, pg_temp.id(13), 1000 + m, day, (day + interval '1 month - 1 day')::date,
    date_trunc('year', day)::date, '{customer_invoice}', (select id from public.accounting_mapping_versions
      where organization_id = pg_temp.id(13)), pg_temp.id(1), gen_random_uuid()
  from generate_series(first, last) m cross join lateral (select (date '2025-01-01' - m * interval '1 month')::date as day) month;
  insert into public.accounting_export_events (organization_id, export_id, state, actor_id)
  select pg_temp.id(13), md5('batch' || m)::uuid, 'draft', pg_temp.id(1) from generate_series(first, last) m;
  insert into public.invoices (id, organization_id, client_id, recipient_client_id, status, invoice_number, issue_date,
    issued_at, issue_snapshot, line_net_cents, tax_cents, gross_cents)
  select md5('old' || m || '-' || n)::uuid, pg_temp.id(13), pg_temp.id(23), pg_temp.id(23), 'ausgestellt', 'M-' || m || '-' || n,
    (date '2025-01-01' - m * interval '1 month')::date, now(), '{}', 10000, 1900, 11900
  from generate_series(first, last) m, generate_series(1, 20) n;
  insert into public.invoice_lines (organization_id, invoice_id, position, name, quantity, unit, unit_price_cents,
    tax_category, tax_rate_basis_points, net_cents)
  select pg_temp.id(13), md5('old' || m || '-' || n)::uuid, 1, 'Rohr', 1, 'piece', 10000, 'S', 1900, 10000
  from generate_series(first, last) m, generate_series(1, 20) n;
  insert into public.accounting_export_facts (organization_id, source_id, is_reversal, export_id, invoice_id)
  select pg_temp.id(13), md5('old' || m || '-' || n)::uuid, false, md5('batch' || m)::uuid, md5('old' || m || '-' || n)::uuid
  from generate_series(first, last) m, generate_series(1, 20) n;
  insert into public.accounting_export_items (organization_id, export_id, position, kind, source_id, is_reversal, document_number,
    document_date, purpose, tax_category, tax_rate_basis_points, account_number, contra_account_number, side, amount_cents)
  select pg_temp.id(13), md5('batch' || m)::uuid, n, 'customer_invoice', md5('old' || m || '-' || n)::uuid, false, 'M-' || m || '-' || n,
    (date '2025-01-01' - m * interval '1 month')::date, 'revenue', 'S', 1900, '10001', '8400', 'debit', 11900
  from generate_series(first, last) m, generate_series(1, 20) n;
$$;
-- The rows that one page of three months returns from the given tables and their indexes.
create function pg_temp.cost(relations text[]) returns bigint language plpgsql as $$
declare
  reads constant text := $q$select sum(pg_stat_get_xact_tuples_returned(read.oid)) from unnest($1) relation
    cross join lateral (select ('public.' || relation)::regclass::oid as oid
      union all select i.indexrelid from pg_index i where i.indrelid = ('public.' || relation)::regclass) read$q$;
  earlier bigint;
  later bigint;
begin
  execute reads into earlier using relations;
  perform pg_temp.expect('the newest three months', pg_temp.short(pg_temp.months(most => 3, org => 13)),
    '[["2025-01-01","open",1,11900,1,null,null],["2024-12-01","draft",20,238000,null,1001,null],
      ["2024-11-01","draft",20,238000,null,1002,null]]');
  execute reads into later using relations;
  return later - earlier;
end $$;
do $$
declare
  history constant text[] := array['invoices', 'accounting_export_facts', 'accounting_exports', 'accounting_export_events'];
  details constant text[] := array['invoice_lines', 'accounting_export_items'];
  few bigint;
  many bigint;
  few_details bigint;
  many_details bigint;
begin
  perform set_config('enable_seqscan', 'off', true);
  perform pg_temp.map(0, '{"customer_invoices_from":"2015-01-01"}', org => 13);
  insert into public.invoices (id, organization_id, client_id, recipient_client_id, status, invoice_number, issue_date,
    issued_at, issue_snapshot, line_net_cents, tax_cents, gross_cents)
  values (md5('open')::uuid, pg_temp.id(13), pg_temp.id(23), pg_temp.id(23), 'ausgestellt', 'M-0', '2025-01-02', now(), '{}', 10000,
    1900, 11900);
  insert into public.invoice_lines (organization_id, invoice_id, position, name, quantity, unit, unit_price_cents,
    tax_category, tax_rate_basis_points, net_cents)
  values (pg_temp.id(13), md5('open')::uuid, 1, 'Rohr', 1, 'piece', 10000, 'S', 1900, 10000);
  -- Statistics from before the rows are the worst case: the planner does not know the rows. The lock of analyze keeps
  -- autovacuum out until the rollback, so every run plans the same.
  analyze public.invoices, public.invoice_lines, public.accounting_exports, public.accounting_export_facts,
    public.accounting_export_items, public.accounting_export_events;
  perform pg_temp.hand_over(1, 12);
  few := pg_temp.cost(history);
  few_details := pg_temp.cost(details);
  perform pg_temp.hand_over(13, 60);
  many := pg_temp.cost(history);
  many_details := pg_temp.cost(details);
  if coalesce(least(few, few_details), 0) < 20 then raise exception 'the counters must see the page: % and %', few, few_details; end if;
  if many_details is distinct from few_details then
    raise exception 'months outside the page must cost no line and no booking: % after %', many_details, few_details;
  end if;
  -- Two runs, one of them for the open month, and 960 invoices more.
  if many - few > 960 * 12 then
    raise exception 'an invoice that was handed over must cost a few rows, not its whole history: % after %', many, few;
  end if;
  raise notice 'one page after 12 and after 60 months: % and % rows of history, % of the page', few, many, many_details;
end $$;
rollback;
