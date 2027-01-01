-- The page for accounts and account numbers (werk-flow/werkflow-planning#1337): what its readers answer, which number
-- is the next free one, and that several numbers are saved completely or not at all. Two offices at once are in
-- accounting_accounts_concurrency.sql, the batches in accounting_exports.sql.
begin;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('13370000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'accounts-' || n || '@example.test', '', now(), '{}',
  '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()
from generate_series(1, 4) n;
insert into public.organizations (id, name, admin_id, unique_code) values
  ('13370000-0000-4000-8000-000000000010', 'Heizung Nord', '13370000-0000-4000-8000-000000000001', 'KONTSQLA'),
  ('13370000-0000-4000-8000-000000000011', 'Heizung Süd', '13370000-0000-4000-8000-000000000004', 'KONTSQLB');
insert into public.organization_members (organization_id, user_id, role) values
  ('13370000-0000-4000-8000-000000000010', '13370000-0000-4000-8000-000000000002', 'buero'),
  ('13370000-0000-4000-8000-000000000010', '13370000-0000-4000-8000-000000000003', 'employee');
insert into public.clients (id, organization_id, name, client_type)
select ('13370000-0000-4000-8000-0000000000' || n)::uuid, '13370000-0000-4000-8000-000000000010', name, kind
from (values (20, 'Yachtclub Hafenblick', 'gewerblich'::public.client_type), (21, 'Gaststätte Alter Hafen', 'gewerblich'),
  (22, 'Hafenkontor Neuhausen GmbH', 'gewerblich'), (23, 'Familie Cramer', 'privat'), (24, 'Erika Mustermann', 'privat'),
  (25, 'Bäckerei Möhring', 'gewerblich'), (28, 'Möhring', 'gewerblich')) customer (n, name, kind);
insert into public.clients (id, organization_id, name, client_type)
values ('13370000-0000-4000-8000-000000000029', '13370000-0000-4000-8000-000000000011', 'Hafenmeisterei Süd', 'gewerblich');
insert into public.inventory_suppliers (id, organization_id, name)
values ('13370000-0000-4000-8000-000000000030', '13370000-0000-4000-8000-000000000010', 'Rohrhandel Muster');

-- Issued invoices as the issue leaves them: 101 with two VAT rates and 102, an Anzahlungsrechnung, for customer 21,
-- 103 for 22. 104 is a draft of a kind and rate that nobody issued.
set local session_replication_role = replica;
insert into public.invoices (id, organization_id, kind, client_id, recipient_client_id, status, invoice_number, issue_date,
  issued_at, issue_snapshot, line_net_cents, tax_cents, gross_cents)
select ('13370000-0000-4000-8000-000000000' || n)::uuid, '13370000-0000-4000-8000-000000000010', kind,
  ('13370000-0000-4000-8000-0000000000' || client)::uuid, ('13370000-0000-4000-8000-0000000000' || client)::uuid,
  case when is_issued then 'ausgestellt' else 'entwurf' end, case when is_issued then 'RE-' || n end,
  case when is_issued then date '2037-01-10' end, case when is_issued then now() end,
  case when is_issued then '{"buyer":{"name":"Hafen GmbH"}}'::jsonb end, net, tax, net + tax
from (values (101, 'rechnung', 21, true, 20000, 2600), (102, 'anzahlungsrechnung', 21, true, 10000, 1900),
  (103, 'rechnung', 22, true, 10000, 1900), (104, 'abschlagsrechnung', 22, false, 10000, 0))
  invoice (n, kind, client, is_issued, net, tax);
insert into public.invoice_lines (organization_id, invoice_id, position, name, quantity, unit, unit_price_cents,
  tax_category, tax_rate_basis_points, net_cents)
select '13370000-0000-4000-8000-000000000010', ('13370000-0000-4000-8000-000000000' || n)::uuid, position, 'Heizung', 1,
  'flat_rate', 10000, category, rate, 10000
from (values (101, 1, 'S', 1900), (101, 2, 'S', 700), (102, 1, 'S', 1900), (103, 1, 'S', 1900), (104, 1, 'Z', 0))
  line (n, position, category, rate);
set local session_replication_role = origin;

create function pg_temp.id(n integer) returns uuid language sql as $$
  select ('13370000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
-- `detail` is compared only where it is given.
create function pg_temp.refused(label text, statement text, expected text, detail text default null)
returns void language plpgsql as $$
declare
  v_detail text;
begin
  begin
    execute statement;
  exception when others then
    get stacked diagnostics v_detail = pg_exception_detail;
    if sqlerrm is distinct from expected and sqlstate is distinct from expected
      or detail is not null and v_detail is distinct from detail then
      raise exception '% raised % (%), detail %, instead of % %', label, sqlerrm, sqlstate, v_detail, expected, detail;
    end if;
    return;
  end;
  raise exception '% succeeded', label;
end $$;
create function pg_temp.expect(label text, actual jsonb, expected jsonb) returns void language plpgsql as $$
begin
  if actual is distinct from expected then raise exception '%: expected %, not %', label, expected, actual; end if;
end $$;
create function pg_temp.mapping(actor integer default 2, org integer default 10) returns jsonb language sql as $$
  select public.get_accounting_mapping(pg_temp.id(actor), pg_temp.id(org));
$$;
create function pg_temp.map(expected integer, changed jsonb default '{}') returns integer language sql as $$
  select public.save_accounting_mapping(pg_temp.id(2), pg_temp.id(10), expected, gen_random_uuid(),
    '{"chart":"SKR03","adviser_number":1001,"client_number":1,"account_length":4,"fiscal_year_start_month":1,
      "reversal_style":"general_reversal","customer_invoices_from":"2037-01-01"}'::jsonb || changed,
    '[{"purpose":"revenue","tax_category":"S","tax_rate_basis_points":1900,"account_number":"8400"},
      {"purpose":"revenue","tax_category":"S","tax_rate_basis_points":700,"account_number":"8300","tax_key":"8"},
      {"purpose":"deposit","tax_category":"S","tax_rate_basis_points":1900,"account_number":"1718"}]');
$$;
create function pg_temp.search(term text, most integer default 20) returns jsonb language sql as $$
  select public.search_accounting_customers(pg_temp.id(2), pg_temp.id(10), term, most);
$$;
-- The answer as {name: proposed number}.
create function pg_temp.proposed(variadic clients integer[]) returns jsonb language sql as $$
  select jsonb_object_agg(customer ->> 'name', customer -> 'proposed_number')
  from jsonb_array_elements(public.propose_accounting_numbers(pg_temp.id(2), pg_temp.id(10),
    array(select pg_temp.id(n) from unnest(clients) with ordinality given (n, place) order by place))) customer;
$$;
-- One entry of a save. The others of a call are joined with ||.
create function pg_temp.number(client integer, version integer, number text) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('client_id', pg_temp.id(client), 'expected_version', version, 'account_number', number));
$$;
create function pg_temp.save(numbers jsonb, key uuid default gen_random_uuid(), actor integer default 2) returns jsonb
language sql as $$
  select public.save_accounting_numbers(pg_temp.id(actor), pg_temp.id(10), key, numbers);
$$;
create function pg_temp.save_one(client integer, expected integer, given jsonb) returns integer language sql as $$
  select public.save_accounting_partner_account(pg_temp.id(2), pg_temp.id(10), pg_temp.id(client), null, expected,
    gen_random_uuid(), given);
$$;
-- Every account of the organization, as {number: version}.
create function pg_temp.accounts() returns jsonb language sql as $$
  select jsonb_object_agg(account_number, version) from public.accounting_partner_accounts where organization_id = pg_temp.id(10);
$$;
-- Closes what the preview shows.
create function pg_temp.close(replaces uuid default null) returns uuid language sql as $$
  select public.close_accounting_export(pg_temp.id(2), pg_temp.id(10), gen_random_uuid(), '2037-01-01', '2037-01-31',
    public.preview_accounting_export(pg_temp.id(2), pg_temp.id(10), '2037-01-01', '2037-01-31', replaces) ->> 'fingerprint',
    replaces);
$$;
grant execute on all functions in schema pg_temp to service_role;
set local role service_role;

-- An organization that saved nothing yet is answered, and nothing is proposed to it.
do $$
begin
  perform pg_temp.expect('no mapping: every value is empty', pg_temp.mapping(), '{"version":0,"settings":null,"accounts":[],
    "saved_at":null,"saved_by_name":null,"number_range":null,"invoice_cases":[
      {"purpose":"deposit","tax_category":"S","tax_rate_basis_points":1900},
      {"purpose":"revenue","tax_category":"S","tax_rate_basis_points":1900},
      {"purpose":"revenue","tax_category":"S","tax_rate_basis_points":700}]}');
  perform pg_temp.expect('no invoice: no case', pg_temp.mapping(4, 11) -> 'invoice_cases', '[]');
  perform pg_temp.expect('no mapping: no proposal', pg_temp.proposed(23), '{"Familie Cramer":null}');
  perform pg_temp.expect('no number yet', pg_temp.search('cramer'), jsonb_build_object('total', 1, 'numbered_count', 0,
    'rows', jsonb_build_array(jsonb_build_object('client_id', pg_temp.id(23), 'name', 'Familie Cramer', 'account', null,
      'documents', 0))));
end $$;

-- The mapping comes back as it is saved, in its newest version.
do $$
declare
  answer jsonb;
  attempt constant uuid := gen_random_uuid();
begin
  perform pg_temp.map(0);
  perform pg_temp.map(1, '{"adviser_number":1002}');
  answer := pg_temp.mapping();
  if answer @> '{"version":2,"saved_by_name":"Erika Musterfrau","number_range":{"first":"10000","last":"69999"},
      "settings":{"chart":"SKR03","adviser_number":1002,"customer_payments_from":null}}' is not true
    or answer ->> 'saved_at' is null then
    raise exception 'the newest version with who saved it: %', answer;
  end if;
  perform public.save_accounting_mapping(pg_temp.id(2), pg_temp.id(10), 2, attempt, answer -> 'settings',
    answer -> 'accounts');
  if public.save_accounting_mapping(pg_temp.id(2), pg_temp.id(10), 2, attempt, answer -> 'settings',
      answer -> 'accounts') is distinct from 3 then
    raise exception 'retrying the same mapping must return the original version';
  end if;
  perform pg_temp.refused('a retry with changed accounts', format(
    'select public.save_accounting_mapping(%L, %L, 2, %L, %L, %L)', pg_temp.id(2), pg_temp.id(10),
    attempt, answer -> 'settings', '[]'), 'attempt_changed');
  perform pg_temp.expect('what was read can be saved again', pg_temp.mapping() - array['version', 'saved_at'],
    answer - array['version', 'saved_at']);
end $$;

-- The next free number: from the start of the range, after the highest one, one digit more than the accounts have.
do $$
begin
  perform pg_temp.expect('the first numbers', pg_temp.proposed(23, 25), '{"Familie Cramer":"10000","Bäckerei Möhring":"10001"}');
  perform pg_temp.expect('the given order decides', pg_temp.proposed(25, 23), '{"Familie Cramer":"10001","Bäckerei Möhring":"10000"}');
  perform pg_temp.save(pg_temp.number(21, 0, '10007'));
  perform public.save_accounting_partner_account(pg_temp.id(2), pg_temp.id(10), null, pg_temp.id(30), 0,
    gen_random_uuid(), '{"account_number":"70001","holder_kind":"company"}');
  perform pg_temp.expect('after the highest customer, not after a supplier, and none for who has one',
    pg_temp.proposed(23, 21, 25), '{"Familie Cramer":"10008","Gaststätte Alter Hafen":null,"Bäckerei Möhring":"10009"}');
  perform pg_temp.map(3, '{"account_length":6}');
  perform pg_temp.expect('longer accounts, longer numbers', pg_temp.proposed(23), '{"Familie Cramer":"1000000"}');
  perform pg_temp.map(4);
  -- A number at the end of the range, such as one for all small customers, leaves the gaps.
  perform pg_temp.save(pg_temp.number(20, 0, '69998'));
  perform pg_temp.expect('the last number, then the first gap', pg_temp.proposed(23, 25),
    '{"Familie Cramer":"69999","Bäckerei Möhring":"10000"}');
  perform pg_temp.save(pg_temp.number(20, 1, '10005'));
  perform pg_temp.expect('nobody asked', to_jsonb(public.propose_accounting_numbers(pg_temp.id(2), pg_temp.id(10), '{}')), '[]');
end $$;

-- Several numbers are saved completely or not at all, once per attempt key.
do $$
declare
  key constant uuid := gen_random_uuid();
  two constant jsonb := pg_temp.number(23, 0, '10008') || pg_temp.number(25, 0, '10009');
  answer jsonb;
  before jsonb := pg_temp.accounts();
begin
  perform pg_temp.refused('a customer''s number', format('select pg_temp.save(%L)', pg_temp.number(23, 0, '10008')
    || pg_temp.number(25, 0, '10007')), 'account_number_taken', '["10007"]');
  perform pg_temp.refused('a supplier''s number', format('select pg_temp.save(%L)', pg_temp.number(23, 0, '70001')),
    'account_number_taken', '["70001"]');
  perform pg_temp.refused('one number for two', format('select pg_temp.save(%L)', pg_temp.number(23, 0, '10008')
    || pg_temp.number(25, 0, '10008')), 'account_number_taken', '["10008"]');
  perform pg_temp.refused('every taken number', format('select pg_temp.save(%L)', pg_temp.number(23, 0, '10007')
    || pg_temp.number(25, 0, '10005')), 'account_number_taken', '["10005", "10007"]');
  perform pg_temp.refused('a wrong form', format('select pg_temp.save(%L)', pg_temp.number(23, 0, '10008')
    || pg_temp.number(25, 0, '12')), 'invalid_input');
  perform pg_temp.refused('no form at all', format('select pg_temp.save(%L)', pg_temp.number(23, 0, null)
    || pg_temp.number(25, 0, null)), 'invalid_input');
  perform pg_temp.refused('one customer twice', format('select pg_temp.save(%L)', pg_temp.number(23, 0, '10008')
    || pg_temp.number(23, 0, '10009')), 'invalid_input');
  perform pg_temp.refused('an unknown key', format('select pg_temp.save(%L)',
    jsonb_set(pg_temp.number(23, 0, '10008'), '{0,holder_kind}', '"person"')), 'invalid_input');
  perform pg_temp.refused('no numbers', $q$select pg_temp.save('[]')$q$, 'invalid_input');
  perform pg_temp.refused('not a list', $q$select pg_temp.save('{}')$q$, 'invalid_input');
  perform pg_temp.refused('nothing', 'select pg_temp.save(null)', 'invalid_input');
  perform pg_temp.refused('an older form', format('select pg_temp.save(%L)', pg_temp.number(23, 0, '10008')
    || pg_temp.number(21, 0, '10009')), 'stale_version');
  perform pg_temp.expect('a refused save leaves no number', pg_temp.accounts(), before);

  answer := pg_temp.save(two, key);
  perform pg_temp.expect('both are saved, in the given order', answer, jsonb_build_array(
    jsonb_build_object('client_id', pg_temp.id(23), 'account_number', '10008', 'version', 1),
    jsonb_build_object('client_id', pg_temp.id(25), 'account_number', '10009', 'version', 1)));
  perform pg_temp.save(pg_temp.number(25, 1, '10011'));
  before := pg_temp.accounts();
  perform pg_temp.expect('a repeated call answers the first result', pg_temp.save(two, key), answer);
  perform pg_temp.expect('and changes nothing', pg_temp.accounts(), before);
  perform pg_temp.refused('the key with other numbers', format('select pg_temp.save(%L, %L)', pg_temp.number(23, 1, '10012'), key),
    'attempt_changed');
  -- WerkFlow keeps one name, so it goes to DATEV whole, a private customer's too.
  perform pg_temp.expect('a private customer without a split name', pg_temp.search('cramer') #> '{rows,0,account}',
    '{"version":1,"account_number":"10008","holder_kind":"company","name":null,"first_name":null,"street":null,
      "address_addition":null,"postal_code":null,"city":null,"country_code":null,"vat_id":null}');
end $$;

-- The country of an address is one of the list, and a new number leaves the DATEV name and address as they are.
do $$
declare
  person constant jsonb := '{"account_number":"10020","holder_kind":"person","name":"Mustermann","first_name":"Erika",
    "street":"Hofweg 2","address_addition":"","postal_code":"1010","city":"Wien","country_code":"AT","vat_id":null}';
  code text;
begin
  if cardinality(app_private.country_codes()) is distinct from 249
    or (select count(distinct given) from unnest(app_private.country_codes()) given where given ~ '^[A-Z]{2}$') is distinct from 249::bigint then
    raise exception 'ISO 3166-1 has 249 countries';
  end if;
  foreach code in array array['AB', 'UK', 'EL', 'XK', 'at', 'Österreich', ''] loop
    perform pg_temp.refused('the country ' || code, format('select pg_temp.save_one(24, 0, %L)',
      person || jsonb_build_object('country_code', code)), 'invalid_country_code');
  end loop;
  perform pg_temp.save_one(24, 0, person);
  perform pg_temp.save(pg_temp.number(24, 1, '10021'));
  perform pg_temp.expect('only the number changed', pg_temp.search('mustermann') #> '{rows,0,account}',
    person || '{"account_number":"10021","version":2}');
end $$;
reset role;
-- A code that was stored before the check.
update public.accounting_partner_accounts set country_code = 'AB' where client_id = pg_temp.id(24);
set local role service_role;
do $$
begin
  perform pg_temp.save(pg_temp.number(24, 2, '10022'));
  perform pg_temp.expect('a wrong country stored earlier does not stop a new number',
    pg_temp.search('mustermann') #> '{rows,0,account,country_code}', '"AB"');
end $$;

-- What a batch holds on a number stays there, and is counted as long as the batch stands.
do $$
declare
  batch uuid;
  answer jsonb;
begin
  perform pg_temp.save(pg_temp.number(22, 0, '10031'));
  batch := pg_temp.close();
  answer := pg_temp.search('HAFEN ');
  perform pg_temp.expect('the search: by name, with and without a number, not another organization''s', (
    select jsonb_agg(jsonb_build_array(customer -> 'name', customer #> '{account,account_number}', customer -> 'documents')
      order by place) from jsonb_array_elements(answer -> 'rows') with ordinality given (customer, place)),
    '[["Gaststätte Alter Hafen","10007",2],["Hafenkontor Neuhausen GmbH","10031",1],["Yachtclub Hafenblick","10005",0]]');
  perform pg_temp.expect('how many have a number', answer - 'rows', '{"total":3,"numbered_count":6}');
  perform pg_temp.expect('a part of the matches', pg_temp.search('hafen', 1) #> '{rows}', jsonb_build_array(answer #> '{rows,0}'));
  perform pg_temp.expect('all matches are counted', pg_temp.search('hafen', 1) -> 'total', '3');
  perform pg_temp.expect('by number', pg_temp.search('10031') #> '{rows,0,name}', '"Hafenkontor Neuhausen GmbH"');
  perform pg_temp.expect('the exact name before a longer one', pg_temp.search('möhring', 1) #> '{rows,0,name}', '"Möhring"');
  perform pg_temp.expect('a blank search finds nobody', pg_temp.search('  '), '{"total":0,"numbered_count":6,"rows":[]}');
  perform pg_temp.refused('a page of no size', $q$select pg_temp.search('hafen', 0)$q$, 'invalid_input');

  perform pg_temp.save(pg_temp.number(22, 1, '10023'));
  perform pg_temp.expect('nothing was handed over on the new number', pg_temp.search('hafenkontor') #> '{rows,0,documents}', '0');
  perform pg_temp.expect('the batch keeps the old one', (select jsonb_agg(distinct i.account_number)
    from public.accounting_export_items i where i.export_id = batch and i.organization_id = pg_temp.id(10)), '["10007", "10031"]');
end $$;
reset role;
insert into public.clients (id, organization_id, name, client_type)
values (pg_temp.id(26), pg_temp.id(10), 'Schreinerei Holzmann', 'gewerblich');
set local role service_role;
do $$
declare
  batch constant uuid := (select id from public.accounting_exports where organization_id = pg_temp.id(10));
begin
  perform pg_temp.expect('a number the accountant knows is not free', pg_temp.proposed(26), '{"Schreinerei Holzmann":"10032"}');
  perform public.record_accounting_export_state(pg_temp.id(2), pg_temp.id(10), batch, gen_random_uuid(), 'handed_over');
  perform public.record_accounting_export_state(pg_temp.id(2), pg_temp.id(10), batch, gen_random_uuid(), 'rejected', 'Konto falsch');
  perform pg_temp.expect('a rejected batch leaves nothing behind', pg_temp.search('gaststätte') #> '{rows,0,documents}', '0');
  perform pg_temp.close(batch);
  perform pg_temp.expect('its replacement counts once', pg_temp.search('gaststätte') #> '{rows,0,documents}', '2');
  perform pg_temp.expect('on the new number', pg_temp.search('hafenkontor') #> '{rows,0,documents}', '1');
end $$;

-- Only Admin and Büro of the organization, and only its own customers.
do $$
declare
  actor integer;
  call text;
begin
  if exists (select 1 from unnest(array['public.get_accounting_mapping(uuid,uuid)'::regprocedure,
      'public.search_accounting_customers(uuid,uuid,text,integer)'::regprocedure,
      'public.save_accounting_numbers(uuid,uuid,uuid,jsonb)'::regprocedure,
      'public.save_accounting_partner_account(uuid,uuid,uuid,uuid,integer,uuid,jsonb)'::regprocedure,
      'public.save_accounting_mapping(uuid,uuid,integer,uuid,jsonb,jsonb)'::regprocedure]) fn
      where not has_function_privilege('service_role', fn, 'EXECUTE')
        or has_function_privilege('anon', fn, 'EXECUTE') or has_function_privilege('authenticated', fn, 'EXECUTE')) then
    raise exception 'only the service role may call the public accounting functions';
  end if;
  foreach actor in array array[3, 4] loop
    perform pg_temp.refused('read another office mapping', format('select public.get_accounting_mapping(%L, %L)',
      pg_temp.id(actor), pg_temp.id(10)), 'not_authorized');
    foreach call in array array['public.search_accounting_customers(%L, %L, ''hafen'')',
      format('public.save_accounting_partner_account(%%L, %%L, %L, null, 0, gen_random_uuid(), %L)',
        pg_temp.id(26), '{"account_number":"10050","holder_kind":"company"}'),
      'public.propose_accounting_numbers(%L, %L, ''{}'')',
      format('public.save_accounting_numbers(%%L, %%L, gen_random_uuid(), %L)', pg_temp.number(26, 0, '10050'))] loop
      perform pg_temp.refused(format('%s by actor %s', call, actor), format('select ' || call, pg_temp.id(actor),
        pg_temp.id(10)), 'not_authorized');
    end loop;
  end loop;
  perform pg_temp.refused('foreign customer with DATEV details', format('select pg_temp.save_one(29, 0, %L)',
    '{"account_number":"10051","holder_kind":"company"}'), 'invalid_input');
  perform pg_temp.refused('a proposal for a foreign customer', 'select pg_temp.proposed(26, 29)', 'invalid_input');
  perform pg_temp.refused('a proposal for one customer twice', 'select pg_temp.proposed(26, 26)', 'invalid_input');
  perform pg_temp.refused('a number for a foreign customer', format('select pg_temp.save(%L)', pg_temp.number(26, 0, '10050')
    || pg_temp.number(29, 0, '10051')), 'invalid_input');
  if exists (select 1 from public.accounting_partner_accounts where organization_id in (pg_temp.id(10), pg_temp.id(11))
      and account_number in ('10050', '10051')) then
    raise exception 'a refused save left a number';
  end if;
  if exists (select 1 from pg_proc cross join unnest(array['anon', 'authenticated']) client
      where pronamespace in ('app_private'::regnamespace, 'public'::regnamespace) and proname in ('country_codes', 'accounting_number_range',
        'accounting_customers', 'propose_accounting_numbers', 'lock_accounting') and has_function_privilege(client, oid, 'EXECUTE')) then
    raise exception 'a browser role reaches the accounts';
  end if;
end $$;

reset role;
insert into public.clients (id, organization_id, name, client_type, customer_number, address)
values (pg_temp.id(40), pg_temp.id(10), 'Nordwind GmbH', 'gewerblich', 'K-25', null),
       (pg_temp.id(41), pg_temp.id(10), 'Nordwind GmbH', 'gewerblich', null, 'Wiesenweg 12'),
       (pg_temp.id(42), pg_temp.id(10), 'Nordwind GmbH', 'gewerblich', null, 'Wiesenweg 12'),
       (pg_temp.id(62), pg_temp.id(10), 'Sonnenhof GmbH', 'gewerblich', null, null),
       (pg_temp.id(63), pg_temp.id(10), 'Sonnenhof  GmbH', 'gewerblich', null, null),
       (pg_temp.id(64), pg_temp.id(10), 'Seeblick GmbH', 'gewerblich', null, 'Kanalweg 12'),
       (pg_temp.id(65), pg_temp.id(10), 'Seeblick GmbH', 'gewerblich', null, 'Kanalweg  12'),
       (pg_temp.id(66), pg_temp.id(10), 'Westwind GmbH', 'gewerblich', 'K 25', 'Hafenweg 1'),
       (pg_temp.id(67), pg_temp.id(10), 'Westwind GmbH', 'gewerblich', 'K  25', 'Hafenweg 2'),
       (pg_temp.id(68), pg_temp.id(10), 'Westwind GmbH', 'gewerblich', 'K 26', 'Hafenweg 1');
insert into public.clients (id, organization_id, name, client_type, customer_number)
select pg_temp.id(n), pg_temp.id(10), 'Nordwind GmbH', 'gewerblich', 'K-' || n from generate_series(43, 61) n;
-- Give the transaction's later root touch a distinguishable stamp.
set local session_replication_role = replica;
update public.clients set updated_at = now() - interval '1 day' where id = pg_temp.id(28);
set local session_replication_role = origin;
set local role service_role;
do $$
begin
  perform pg_temp.expect('namesakes beyond the first page count', pg_temp.search('Nordwind', 1) #> '{rows,0,customer_number}', '"K-25"');
  perform pg_temp.expect('same address with no identifying number',
    pg_temp.search('Nordwind') #> '{rows,1,ambiguous}', 'true');
  perform pg_temp.expect('internal spaces in a name do not distinguish customers',
    pg_temp.search('Sonnenhof') #> '{rows,0,ambiguous}', 'true');
  perform pg_temp.expect('internal spaces in an address do not distinguish customers',
    pg_temp.search('Seeblick') #> '{rows,1,ambiguous}', 'true');
  perform pg_temp.expect('customer numbers differing only by spaces hide even distinct addresses',
    pg_temp.search('K 25') #> '{rows,0,ambiguous}', 'true');
  perform pg_temp.expect('a different customer number distinguishes namesakes at the same address',
    pg_temp.search('K 26') #> '{rows,0,ambiguous}', 'false');
  perform pg_temp.expect('a customer beyond the first 20 by exact CRM number',
    pg_temp.search('k-61') #> '{rows,0,client_id}', to_jsonb(pg_temp.id(61)));
  perform pg_temp.save(pg_temp.number(40, 0, '10042'));
  perform pg_temp.expect('the account search keeps the identifier even on a single hit',
    pg_temp.search('10042') #> '{rows,0,customer_number}', '"K-25"');
end $$;

-- The admin can use both writers and read the changed record, just like the office.
do $$
begin
  perform pg_temp.save(pg_temp.number(28, 0, '10040'), gen_random_uuid(), 1);
  if not exists (select 1 from public.clients where id = pg_temp.id(28) and updated_at >= now()) then
    raise exception 'the customer number must signal other office sessions';
  end if;
  perform public.save_accounting_partner_account(pg_temp.id(1), pg_temp.id(10), pg_temp.id(28), null, 1,
    gen_random_uuid(), '{"account_number":"10041","holder_kind":"company","name":"Muster GmbH"}');
  perform pg_temp.expect('admin sees the new DATEV name by number',
    public.search_accounting_customers(pg_temp.id(1), pg_temp.id(10), '10041') #> '{rows,0,account,name}', '"Muster GmbH"');
end $$;

-- Every number of the range is used: the server says so and proposes none outside it.
reset role;
insert into public.accounting_export_partners (organization_id, export_id, account_number, holder_id, holder_kind, name)
select e.organization_id, e.id, n::text, gen_random_uuid(), 'company', 'Kunde ' || n
from public.accounting_exports e cross join generate_series(10000, 69998) n
where e.organization_id = pg_temp.id(10) and e.replaces_export_id is null
on conflict do nothing;
insert into public.clients (id, organization_id, name, client_type)
values (pg_temp.id(27), pg_temp.id(10), 'Malerei Bunt', 'gewerblich');
set local role service_role;
do $$
begin
  perform pg_temp.expect('the last free number', pg_temp.proposed(26), '{"Schreinerei Holzmann":"69999"}');
  perform pg_temp.refused('one more than there are', 'select pg_temp.proposed(26, 27)', 'account_numbers_used_up');
end $$;
rollback;
