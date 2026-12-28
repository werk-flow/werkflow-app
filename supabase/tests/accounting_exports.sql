-- An accounting export is a fixed batch (werk-flow/werkflow-planning#1067): what it copies, what stops it, that each
-- fact stands in one batch, how a corrected one replaces it, and that its totals are those of the documents and of
-- the open items. Two sessions at once are in accounting_exports_concurrency.sql.
begin;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('10670000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'accounting-' || n || '@example.test', '', now(), '{}',
  '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()
from generate_series(1, 4) n;
insert into public.organizations (id, name, admin_id, unique_code) values
  ('10670000-0000-4000-8000-000000000010', 'Heizung Nord', '10670000-0000-4000-8000-000000000001', 'BUCHSQLA'),
  ('10670000-0000-4000-8000-000000000011', 'Heizung Süd', '10670000-0000-4000-8000-000000000004', 'BUCHSQLB'),
  ('10670000-0000-4000-8000-000000000012', 'Heizung Ost', '10670000-0000-4000-8000-000000000001', 'BUCHSQLC');
insert into public.organization_members (organization_id, user_id, role) values
  ('10670000-0000-4000-8000-000000000010', '10670000-0000-4000-8000-000000000002', 'buero'),
  ('10670000-0000-4000-8000-000000000010', '10670000-0000-4000-8000-000000000003', 'employee');
insert into public.clients (id, organization_id, name, client_type, address) values
  ('10670000-0000-4000-8000-000000000020', '10670000-0000-4000-8000-000000000010', 'Hausverwaltung Eiche',
    'gewerblich', 'Hofweg 1, 10117 Berlin'),
  ('10670000-0000-4000-8000-000000000021', '10670000-0000-4000-8000-000000000010', 'Erika Mustermann',
    'privat', 'Hofweg 2, 10117 Berlin');
insert into public.jobs (id, organization_id, client_id, title, job_number, status, created_by)
values ('10670000-0000-4000-8000-000000000050', '10670000-0000-4000-8000-000000000010',
  '10670000-0000-4000-8000-000000000020', 'Heizung', 'K-50', 'nicht_bearbeitet', '10670000-0000-4000-8000-000000000001');
insert into public.inventory_suppliers (id, organization_id, name) values
  ('10670000-0000-4000-8000-000000000030', '10670000-0000-4000-8000-000000000010', 'Rohrhandel Muster'),
  ('10670000-0000-4000-8000-000000000031', '10670000-0000-4000-8000-000000000010', 'Heizungsgroßhandel Muster');
insert into public.documents (id, organization_id, storage_path, original_file_name, display_name, category,
  mime_type, size_bytes, uploaded_by)
select ('10670000-0000-4000-8000-000000000' || n)::uuid, '10670000-0000-4000-8000-000000000010',
  '10670000-0000-4000-8000-000000000010/' || n, 'beleg.pdf', 'Beleg ' || n, 'invoice', 'application/pdf', 10,
  '10670000-0000-4000-8000-000000000002'
from generate_series(201, 207) n;

-- 101 has two tax rates and a private customer, 104 is the Schlussrechnung of 102 and 103, 105 is cancelled below,
-- 106 is a credit, 107 is cancelled and corrected after its batch, 108 has VAT of 28.5 and -3.5 cents, 109 is of 0.
insert into public.invoices (id, organization_id, kind, job_id, client_id, recipient_client_id, service_start,
  service_end, line_net_cents, tax_cents, gross_cents, created_by, updated_by)
select ('10670000-0000-4000-8000-000000000' || n)::uuid, '10670000-0000-4000-8000-000000000010', kind,
  case when n in (102, 103, 104) then '10670000-0000-4000-8000-000000000050'::uuid end,
  ('10670000-0000-4000-8000-00000000002' || case n when 101 then 1 else 0 end)::uuid,
  ('10670000-0000-4000-8000-00000000002' || case n when 101 then 1 else 0 end)::uuid,
  '2037-01-01', '2037-01-01', net, tax, net + tax,
  '10670000-0000-4000-8000-000000000001', '10670000-0000-4000-8000-000000000001'
from (values (101, 'rechnung', 15011, 2251), (102, 'anzahlungsrechnung', 20000, 3800),
  (103, 'abschlagsrechnung', 30000, 5700), (104, 'schlussrechnung', 100000, 19000), (105, 'rechnung', 10000, 1900),
  (106, 'rechnung', -5000, -950), (107, 'rechnung', 10000, 1900),
  (108, 'rechnung', 100, 25), (109, 'rechnung', 0, 0)) draft (n, kind, net, tax);
insert into public.invoice_lines (organization_id, invoice_id, position, name, quantity, unit, unit_price_cents,
  tax_category, tax_rate_basis_points, net_cents)
select '10670000-0000-4000-8000-000000000010', ('10670000-0000-4000-8000-000000000' || n)::uuid, position, 'Heizung',
  sign(net), 'flat_rate', abs(net), 'S', rate, net
from (values (101, 1, 1900, 10001), (101, 2, 700, 5010), (102, 1, 1900, 20000), (103, 1, 1900, 30000),
  (104, 1, 1900, 100000), (105, 1, 1900, 10000), (106, 1, 1900, -5000), (107, 1, 1900, 10000),
  (108, 1, 1900, 150), (108, 2, 700, -50), (109, 1, 1900, 0)) line (n, position, rate, net);

create function pg_temp.refused(label text, statement text, expected text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    if sqlerrm is distinct from expected and sqlstate is distinct from expected then
      raise exception '% raised % (%) instead of %', label, sqlerrm, sqlstate, expected;
    end if;
    return;
  end;
  raise exception '% succeeded', label;
end $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Europe/Berlin')::date $$;
create function pg_temp.month_start() returns date language sql as $$ select date_trunc('month', pg_temp.today())::date $$;
create function pg_temp.id(n integer) returns uuid language sql as $$
  select ('10670000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
-- The accountant's answers; `without` leaves out the accounts of one purpose and rate.
create function pg_temp.map(expected integer, settings jsonb default '{}', without text default '') returns integer
language sql as $$
  select public.save_accounting_mapping('10670000-0000-4000-8000-000000000002',
    '10670000-0000-4000-8000-000000000010', expected, gen_random_uuid(),
    jsonb_build_object('chart', 'SKR03', 'adviser_number', 1234567, 'client_number', 42, 'account_length', 4,
      'fiscal_year_start_month', 1, 'reversal_style', 'general_reversal',
      'customer_invoices_from', pg_temp.month_start() - 60, 'customer_payments_from', pg_temp.month_start() - 60,
      'supplier_invoices_from', pg_temp.month_start() - 60, 'supplier_payments_from', pg_temp.month_start() - 60) || settings,
    (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('purpose', purpose, 'tax_category', category,
        'tax_rate_basis_points', rate, 'account_number', account, 'tax_key', key)))
      from (values ('revenue', 'S', 1900, '8400', null), ('revenue', 'S', 700, '8300', null),
        ('deposit', 'S', 1900, '1718', null), ('progress', 'S', 1900, '1719', null),
        ('customer_skonto', 'S', 1900, '8736', null), ('customer_skonto', 'S', 700, '8731', null),
        ('expense', 'S', 1900, '3200', '9'), ('supplier_skonto', 'S', 1900, '3736', null),
        ('expense', 'S', 700, '3300', '8'), ('supplier_skonto', 'S', 700, '3731', null),
        ('money', null, null, '1200', null)) given (purpose, category, rate, account, key)
      where purpose || coalesce(rate, 0) <> without));
$$;
create function pg_temp.partner(client uuid, supplier uuid, expected integer, given jsonb) returns integer language sql as $$
  select public.save_accounting_partner_account('10670000-0000-4000-8000-000000000002',
    '10670000-0000-4000-8000-000000000010', client, supplier, expected, gen_random_uuid(), given);
$$;
create function pg_temp.month_end() returns date language sql as $$
  select (pg_temp.month_start() + interval '1 month - 1 day')::date
$$;
-- Closes what the preview shows.
create function pg_temp.close(replaces uuid default null, splits jsonb default '[]',
  day_from date default pg_temp.month_start(), day_to date default pg_temp.month_end()) returns uuid language sql as $$
  select app_private.close_accounting_export('10670000-0000-4000-8000-000000000002',
    '10670000-0000-4000-8000-000000000010', gen_random_uuid(), day_from, day_to,
    shown ->> 'fingerprint', replaces, splits)
  from public.preview_accounting_export('10670000-0000-4000-8000-000000000002',
    '10670000-0000-4000-8000-000000000010', day_from, day_to, replaces, splits) shown;
$$;
create function pg_temp.problems(replaces uuid default null, splits jsonb default '[]') returns text language sql as $$
  select string_agg(distinct concat_ws(' ', document ->> 'kind', finding ->> 'reason'), ', '
    order by concat_ws(' ', document ->> 'kind', finding ->> 'reason'))
  from public.preview_accounting_export('10670000-0000-4000-8000-000000000002',
    '10670000-0000-4000-8000-000000000010', pg_temp.month_start(), pg_temp.month_end(), replaces, splits) shown
  cross join jsonb_array_elements(shown -> 'findings') finding
  cross join jsonb_array_elements(finding -> 'documents') document;
$$;
-- What a replacement of this batch changes: "is_changed document: number to number, partners that stand on one side".
create function pg_temp.changes(batch uuid) returns text language sql as $$
  select concat_ws(', ', concat_ws(' ', shown #>> '{changes,is_changed}', (
      select string_agg(format('%s: %s to %s', document ->> 'document_number', document #>> '{bookings,0,before,document_number}',
        document #>> '{bookings,0,after,document_number}'), ' ') from jsonb_array_elements(shown #> '{changes,documents}') document)), (
      select string_agg(side, ', ' order by side desc) from jsonb_array_elements(shown #> '{changes,partners}') partner
      cross join lateral (select case when partner -> 'after' = 'null' then 'only before'
        when partner -> 'before' = 'null' then 'only after' else 'both' end as side) stands))
  from public.preview_accounting_export('10670000-0000-4000-8000-000000000002',
    '10670000-0000-4000-8000-000000000010', pg_temp.month_start(), pg_temp.month_end(), batch) shown;
$$;
create function pg_temp.batch(batch uuid) returns jsonb language sql as $$
  select public.get_accounting_export('10670000-0000-4000-8000-000000000002', '10670000-0000-4000-8000-000000000010', batch);
$$;
-- The bookings as "account contra key side cents", sorted, for one kind.
create function pg_temp.bookings(batch uuid, wanted text) returns text language sql as $$
  select string_agg(line, ', ' order by line) from (
    select concat_ws(' ', item ->> 'account_number', item ->> 'contra_account_number', item ->> 'tax_key', item ->> 'side',
      item ->> 'amount_cents', case when (item ->> 'is_reversal')::boolean then 'storno' end) as line
    from jsonb_array_elements(pg_temp.batch(batch) -> 'items') item where item ->> 'kind' = wanted) found;
$$;
create function pg_temp.expect(label text, actual text, expected text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then raise exception '%: expected %, not %', label, expected, actual; end if;
end $$;
create function pg_temp.pay(invoice uuid, kind text, cents bigint, day date default pg_temp.today()) returns uuid language sql as $$
  select app_private.record_invoice_payment('10670000-0000-4000-8000-000000000002',
    '10670000-0000-4000-8000-000000000010', invoice, gen_random_uuid(), kind, cents, day, 'Notiz');
$$;
create function pg_temp.pay_supplier(invoice uuid, kind text, cents bigint, day date default pg_temp.today()) returns uuid language sql as $$
  select app_private.record_supplier_invoice_payment('10670000-0000-4000-8000-000000000002',
    '10670000-0000-4000-8000-000000000010', invoice, gen_random_uuid(), kind, cents, day, 'Notiz');
$$;
create function pg_temp.undo(payment uuid) returns uuid language sql as $$
  select app_private.reverse_invoice_payment('10670000-0000-4000-8000-000000000002',
    '10670000-0000-4000-8000-000000000010', payment, gen_random_uuid(), pg_temp.today(), 'Fehler');
$$;
create function pg_temp.supplier_values(n integer, net bigint, changed jsonb) returns jsonb language sql as $$
  select jsonb_build_object('kind', 'invoice', 'supplier_id', '10670000-0000-4000-8000-000000000030', 'invoice_number',
    'R-' || n, 'seller_name', 'Rohrhandel Alt GmbH', 'issue_date', pg_temp.today(), 'net_cents', net, 'tax_cents', net * 19 / 100, 'gross_cents', net * 119 / 100,
    'taxes', jsonb_build_array(jsonb_build_object('tax_category', 'S', 'tax_rate_basis_points', 1900, 'net_cents', net,
      'tax_cents', net * 19 / 100))) || changed;
$$;
create function pg_temp.register(n integer, net bigint, changed jsonb default '{}') returns uuid language sql as $$
  select public.register_supplier_invoice('10670000-0000-4000-8000-000000000002', '10670000-0000-4000-8000-000000000010',
    gen_random_uuid(), pg_temp.id(n), '10670000-0000-4000-8000-000000000010/' || n, encode(sha256(n::text::bytea), 'hex'),
    'typed', pg_temp.supplier_values(n, net, changed));
$$;
create function pg_temp.decide(invoice uuid, decision text) returns void language sql as $$
  select app_private.decide_supplier_invoice('10670000-0000-4000-8000-000000000002',
    '10670000-0000-4000-8000-000000000010', invoice, (select version from public.supplier_invoices where id = invoice),
    gen_random_uuid(), decision, 'Prüfung');
$$;
-- Reopens a supplier invoice and saves other values; `correct` approves them too.
create function pg_temp.edit(invoice uuid, n integer, net bigint, changed jsonb default '{}') returns void language sql as $$
  select pg_temp.decide(invoice, 'reopen');
  select app_private.review_supplier_invoice('10670000-0000-4000-8000-000000000002',
    '10670000-0000-4000-8000-000000000010', invoice, (select version from public.supplier_invoices where id = invoice),
    gen_random_uuid(), 'typed', pg_temp.supplier_values(n, net, changed));
$$;
create function pg_temp.correct(invoice uuid, n integer, net bigint, changed jsonb default '{}') returns void language sql as $$
  select pg_temp.edit(invoice, n, net, changed);
  select pg_temp.decide(invoice, 'approve');
$$;
create function pg_temp.mark(batch uuid, state text, reason text default null) returns void language sql as $$
  select public.record_accounting_export_state('10670000-0000-4000-8000-000000000002',
    '10670000-0000-4000-8000-000000000010', batch, gen_random_uuid(), state, reason);
$$;
create function pg_temp.refuse_other_steps(batch uuid, allowed text[]) returns void language plpgsql as $$
declare
  step text;
begin
  foreach step in array array['draft', 'handed_over', 'accepted', 'rejected', 'replaced', 'unknown'] loop
    if not (step = any(allowed)) then
      perform pg_temp.refused((pg_temp.batch(batch) ->> 'state') || ' to ' || step,
        format('select pg_temp.mark(%L, %L, %L)', batch, step, 'Fehler'), 'state_not_allowed');
    end if;
  end loop;
end $$;
-- What the kinds of one side add to the open items over every batch that stands, and what WerkFlow shows as open.
create function pg_temp.expect_open_items(label text) returns void language plpgsql as $$
declare
  org constant uuid := '10670000-0000-4000-8000-000000000010';
  office constant uuid := '10670000-0000-4000-8000-000000000002';
  side text;
  booked numeric;
  open numeric;
begin
  foreach side in array array['customer', 'supplier'] loop
    select sum((total.value ->> 'open_change_cents')::numeric) into booked from public.accounting_exports e
    cross join lateral jsonb_each(pg_temp.batch(e.id) -> 'totals') total
    where e.organization_id = org and app_private.accounting_export_state(org, e.id) <> 'replaced'
      and total.key like side || '%';
    if side = 'customer' then
      select sum(b.open_cents - b.credit_cents) into open from app_private.list_open_receivables(office, org, false, 200) b;
    else
      select sum(b.open_cents - b.credit_cents) into open from app_private.list_supplier_balances(office, org) b;
    end if;
    if booked is distinct from open then raise exception '%: % booked %, open %', label, side, booked, open; end if;
  end loop;
end $$;
grant execute on all functions in schema pg_temp to service_role;
set local role service_role;

do $$
declare
  office constant uuid := '10670000-0000-4000-8000-000000000002';
  org constant uuid := '10670000-0000-4000-8000-000000000010';
  draft uuid;
  buyer jsonb;
begin
  for draft in select i.id from public.invoices i where i.organization_id = org order by i.id loop
    buyer := case draft when pg_temp.id(101) then
        '{"name":"Erika Mustermann","address":{"lines":["Hofweg 2"],"postalCode":"10117","city":"Berlin","countryCode":"DE"}}'
      else '{"name":"Hausverwaltung Eiche","address":{"lines":["Hofweg 1","Hinterhaus"],"postalCode":"10117","city":"Berlin",
        "countryCode":"DE"}}' end;
    if draft = pg_temp.id(104) then
      perform public.issue_final_invoice(office, org, draft, 1, gen_random_uuid(),
        jsonb_build_object('organizationName', 'Heizung Nord', 'profile', '{}'::jsonb, 'files', '{}'::jsonb, 'buyer', buyer),
        public.get_invoice_next_number(org, draft) ->> 'nextInvoiceNumber', pg_temp.today(),
        jsonb_build_array(jsonb_build_object('invoiceId', pg_temp.id(102), 'taxCategory', 'S', 'taxRateBasisPoints', 1900,
          'netCents', 20000, 'taxCents', 3800), jsonb_build_object('invoiceId', pg_temp.id(103), 'taxCategory', 'S',
          'taxRateBasisPoints', 1900, 'netCents', 30000, 'taxCents', 5700)),
        '{"lineNetCents":50000,"taxCents":9500,"grossCents":59500}');
    else
      perform public.issue_invoice(office, org, draft, 1, gen_random_uuid(),
        jsonb_build_object('organizationName', 'Heizung Nord', 'profile', '{}'::jsonb, 'files', '{}'::jsonb, 'buyer', buyer),
        public.get_invoice_next_number(org, draft) ->> 'nextInvoiceNumber', pg_temp.today());
    end if;
  end loop;
  perform public.cancel_invoice(office, org, pg_temp.id(105), gen_random_uuid(), 'Falscher Preis', false,
    public.get_invoice_next_number(org, pg_temp.id(105)) ->> 'nextInvoiceNumber', pg_temp.today());
end $$;

-- The mapping and the accounts are data with a version, and nothing is assumed where they are silent.
do $$
declare
  customer constant uuid := pg_temp.id(20);
begin
  perform pg_temp.refused('a batch without a mapping', 'select pg_temp.close()', 'accounting_mapping_missing');
  perform pg_temp.refused('a misspelled setting', $q$select pg_temp.map(0, '{"suplier_invoices_from":"2026-01-01"}')$q$,
    'invalid_input');
  perform pg_temp.refused('a mapping that hands nothing over', $q$select pg_temp.map(0, '{"customer_invoices_from":null,
    "customer_payments_from":null,"supplier_invoices_from":null,"supplier_payments_from":null}')$q$, 'invalid_input');
  perform pg_temp.map(0, '{}', 'revenue700');
  perform pg_temp.refused('a second first version', 'select pg_temp.map(0)', 'stale_version');
  perform pg_temp.refused('a company name over 50 characters', format($q$select pg_temp.partner(%L, null, 0,
    '{"account_number":"10001","holder_kind":"company","name":"%s"}')$q$, customer, repeat('x', 51)), 'invalid_input');
  perform pg_temp.refused('a letter outside code page 1252', format($q$select pg_temp.partner(%L, null, 0,
    '{"account_number":"10001","holder_kind":"company","name":"Łódź GmbH"}')$q$, customer), 'invalid_input');
  perform pg_temp.refused('a person without a split name', format($q$select pg_temp.partner(%L, null, 0,
    '{"account_number":"10001","holder_kind":"person"}')$q$, customer), 'invalid_input');
  perform pg_temp.refused('a foreign postal code with letters', format($q$select pg_temp.partner(%L, null, 0,
    '{"account_number":"10001","holder_kind":"company","street":"Markt 1","address_addition":"","postal_code":"1011 AB",
      "city":"Amsterdam","country_code":"NL"}')$q$, customer), 'invalid_input');
  perform pg_temp.refused('an account for a customer and a supplier at once', format($q$select pg_temp.partner(%L, %L, 0,
    '{"account_number":"10001","holder_kind":"company"}')$q$, customer, pg_temp.id(30)), 'invalid_input');
  perform pg_temp.partner(customer, null, 0, '{"account_number":"10001","holder_kind":"company"}');
  perform pg_temp.refused('an account number twice', format($q$select pg_temp.partner(%L, null, 0,
    '{"account_number":"10001","holder_kind":"company"}')$q$, pg_temp.id(21)), 'account_number_taken');
  perform pg_temp.refused('an older form', format($q$select pg_temp.partner(%L, null, 7,
    '{"account_number":"10009","holder_kind":"company"}')$q$, customer), 'stale_version');
end $$;

-- Every reason that stops a batch is listed, and a batch with one is not written.
do $$
declare
  first constant uuid := pg_temp.register(201, 10000, '{"invoice_number":"R.201"}');
  undated constant uuid := pg_temp.register(202, 20000, '{"issue_date":null,"invoice_number":null}');
  early uuid;
begin
  perform pg_temp.decide(first, 'approve');
  perform pg_temp.decide(undated, 'approve');
  early := pg_temp.pay(pg_temp.id(102), 'payment', 23800, pg_temp.month_start() - 1);
  perform pg_temp.pay(pg_temp.id(101), 'skonto', 200);
  perform pg_temp.expect('the reasons', pg_temp.problems(), 'customer_invoice account_missing, '
    || 'customer_invoice partner_account_missing, '
    || 'customer_payment earlier_period, customer_payment partner_account_missing, customer_payment tax_split_missing, '
    || 'supplier_invoice date_missing, supplier_invoice document_number_missing, '
    || 'supplier_invoice document_number_not_allowed, supplier_invoice partner_account_missing');
  perform pg_temp.refused('a blocked batch', 'select pg_temp.close()', 'accounting_export_blocked');
  if exists (select 1 from public.accounting_export_facts where organization_id = '10670000-0000-4000-8000-000000000010') then
    raise exception 'a refused batch must hold no fact';
  end if;

  -- The office answers each: accounts, the short form, a date and number, and the split.
  perform pg_temp.map(1);
  perform pg_temp.partner(pg_temp.id(21), null, 0,
    '{"account_number":"10002","holder_kind":"person","name":"Mustermann","first_name":"Erika"}');
  perform pg_temp.partner(null, pg_temp.id(30), 0, '{"account_number":"70001","holder_kind":"company"}');
  perform pg_temp.partner(null, pg_temp.id(31), 0, '{"account_number":"70002","holder_kind":"company"}');
  perform pg_temp.correct(first, 201, 10000);
  perform pg_temp.correct(undated, 202, 20000);
  -- The payment from before the period goes into a further batch of its own day, with its own date.
  perform pg_temp.expect('one reason is left', pg_temp.problems(splits => (
    select jsonb_agg(jsonb_build_object('source_id', p.id, 'tax_category', 'S', 'tax_rate_basis_points', part.rate,
      'amount_cents', part.cents)) from public.invoice_payments p, (values (1900, 138), (700, 62)) part (rate, cents)
    where p.organization_id = '10670000-0000-4000-8000-000000000010' and p.kind = 'skonto')), 'customer_payment earlier_period');
  perform pg_temp.expect('the earlier payment', pg_temp.bookings(pg_temp.close(day_from => pg_temp.month_start() - 1,
    day_to => pg_temp.month_start() - 1), 'customer_payment'), '10001 1200 credit 23800');
end $$;

-- The batch of the month: its bookings, its totals, and that nothing changes it.
do $$
declare
  office constant uuid := '10670000-0000-4000-8000-000000000002';
  org constant uuid := '10670000-0000-4000-8000-000000000010';
  key constant uuid := gen_random_uuid();
  first constant uuid := (select id from public.supplier_invoices where original_document_id = pg_temp.id(201));
  second constant uuid := (select id from public.supplier_invoices where original_document_id = pg_temp.id(202));
  splits jsonb;
  batch uuid;
  replacement uuid;
  shown jsonb;
  before jsonb;
  credit constant uuid := pg_temp.register(203, 5000, '{"kind":"credit_note"}');
  paid uuid;
  skonto uuid;
  corrected uuid;
begin
  select jsonb_agg(jsonb_build_object('source_id', p.id, 'tax_category', 'S', 'tax_rate_basis_points',
    part.rate, 'amount_cents', part.cents)) into splits
  from public.invoice_payments p, (values (1900, 138), (700, 62)) part (rate, cents)
  where p.organization_id = org and p.kind = 'skonto';
  paid := pg_temp.pay_supplier(first, 'payment', 11662);
  skonto := pg_temp.pay_supplier(first, 'skonto', 238);
  -- Skonto on a supplier's credit makes the credit smaller, and the rest was paid back.
  perform pg_temp.decide(credit, 'approve');
  perform pg_temp.pay_supplier(credit, 'skonto', 119);
  perform pg_temp.pay_supplier(credit, 'refund', 5831);
  perform pg_temp.refused('a period over two fiscal years', format('select pg_temp.close(day_from => %L, day_to => %L)',
    pg_temp.month_start(), pg_temp.month_start() + 366), 'outside_fiscal_year');

  shown := public.preview_accounting_export(office, org, pg_temp.month_start(), pg_temp.month_end(), null, splits);
  batch := app_private.close_accounting_export(office, org, key, pg_temp.month_start(), pg_temp.month_end(),
    shown ->> 'fingerprint', null, splits);
  if app_private.close_accounting_export(office, org, key, pg_temp.month_start(), pg_temp.month_end(),
    shown ->> 'fingerprint', null, splits) is distinct from batch then
    raise exception 'a retried close must answer the first batch';
  end if;
  perform pg_temp.expect('the totals of all four kinds before and after', pg_temp.batch(batch) ->> 'totals', shown ->> 'totals');
  perform pg_temp.expect('issued invoices: two rates, instalments, the Schlussrechnung that clears them, a Storno, a credit',
    pg_temp.bookings(batch, 'customer_invoice'), '10001 1718 credit 23800, 10001 1718 debit 23800, 10001 1719 credit 35700, '
    || '10001 1719 debit 35700, 10001 8300 credit 54, 10001 8400 credit 11900 storno, 10001 8400 credit 5950, 10001 8400 debit 11900, '
    || '10001 8400 debit 11900, 10001 8400 debit 119000, 10001 8400 debit 179, 10002 8300 debit 5361, 10002 8400 debit 11901');
  perform pg_temp.expect('customer payments', pg_temp.bookings(batch, 'customer_payment'),
    '10002 8731 credit 62, 10002 8736 credit 138');
  perform pg_temp.expect('supplier invoices', pg_temp.bookings(batch, 'supplier_invoice'),
    '70001 3200 9 credit 11900, 70001 3200 9 credit 23800, 70001 3200 9 debit 5950');
  perform pg_temp.expect('supplier payments', pg_temp.bookings(batch, 'supplier_payment'),
    '70001 1200 credit 5831, 70001 1200 debit 11662, 70001 3736 credit 119, 70001 3736 debit 238');
  before := pg_temp.batch(batch);
  if before -> 'totals' @> '{"customer_invoice":{"documents":9,"bookings":13,"debit_cents":219741,"credit_cents":77404,
      "open_change_cents":142337},"supplier_invoice":{"documents":3,"open_change_cents":29750}}' is not true
    or (before #>> '{totals,customer_invoice,open_change_cents}')::numeric is distinct from (
      select sum(gross_cents) from public.invoices where organization_id = org and status <> 'entwurf') then
    raise exception 'the totals must be the sums of the documents: %', before -> 'totals';
  end if;
  perform pg_temp.expect_open_items('the first batch');
  if before @> '{"state":"draft","number":2,"covered_kinds":["customer_invoice","customer_payment","supplier_invoice",
      "supplier_payment"],"partners":[{"account_number":"10001","name":"Hausverwaltung Eiche","street":"Hofweg 1",
      "address_addition":"Hinterhaus","postal_code":"10117"},{"account_number":"10002","name":"Mustermann",
      "first_name":"Erika"},{"account_number":"70001","name":"Rohrhandel Alt GmbH","street":null}]}' is not true
    or not exists (select 1 from jsonb_array_elements(before -> 'items') item
      where item @> '{"document_number":"R-201"}') then
    raise exception 'the batch must copy its head, partners and document numbers: %', before;
  end if;

  -- Later changes reach the next version and the next batch, never this one.
  perform pg_temp.map(2, '{"adviser_number":7654321}');
  perform pg_temp.partner(pg_temp.id(20), null, 1, '{"account_number":"10007","holder_kind":"company"}');
  perform pg_temp.undo(paid);
  perform pg_temp.decide(second, 'reopen');
  if pg_temp.batch(batch) is distinct from before then raise exception 'a closed batch changed'; end if;
  perform pg_temp.refused('an item by the server role', 'delete from public.accounting_export_items', '42501');
  perform pg_temp.refused('a fact by the server role', 'update public.accounting_export_facts set is_reversal = true', '42501');

  -- Approved again unchanged, an invoice adds nothing. Approved with other values, the first approval is taken back.
  perform pg_temp.decide(second, 'approve');
  perform pg_temp.refused('a replacement of a batch nobody rejected', format('select pg_temp.close(%L)', batch),
    'accounting_export_not_rejected');
  perform pg_temp.refused('accepted before it was handed over', format('select pg_temp.mark(%L, ''accepted'')', batch),
    'state_not_allowed');
  perform pg_temp.refuse_other_steps(batch, array['handed_over', 'rejected']);
  perform public.record_accounting_export_state(office, org, batch, pg_temp.id(901), 'handed_over');
  perform pg_temp.refuse_other_steps(batch, array['accepted', 'rejected']);
  perform pg_temp.mark(batch, 'accepted');
  perform pg_temp.refuse_other_steps(batch, array['rejected']);
  perform public.record_accounting_export_state(office, org, batch, pg_temp.id(901), 'handed_over');
  perform pg_temp.refused('same key with a different answer',
    format('select public.record_accounting_export_state(%L,%L,%L,%L,%L,%L)',office,org,batch,pg_temp.id(901),'rejected','Fehler'),
    'attempt_changed');
  perform pg_temp.refused('a blank rejection', format('select pg_temp.mark(%L,%L,%L)',batch,'rejected',E' \t'), 'reason_required');
  perform pg_temp.refused('a rejection without a reason', format('select pg_temp.mark(%L, ''rejected'')', batch), 'reason_required');
  perform pg_temp.mark(batch, 'rejected', 'Beraternummer falsch');
  perform pg_temp.refuse_other_steps(batch, '{}');
  perform pg_temp.correct(second, 202, 30000, '{"issue_date":null}');
  perform pg_temp.expect('a correction without a date', pg_temp.problems(batch, splits), 'supplier_invoice date_missing');
  perform pg_temp.correct(second, 202, 30000);
  -- The Storno of an invoice in the batch and the invoice that replaces it both belong to the replacement.
  corrected := (public.cancel_invoice(office, org, pg_temp.id(107), gen_random_uuid(), 'Falscher Preis', true,
    public.get_invoice_next_number(org, pg_temp.id(107)) ->> 'nextInvoiceNumber', pg_temp.today()) ->> 'correctionId')::uuid;
  -- The cancellation commits before the correction is issued: its history check expects a draft.
  set constraints all immediate;
  set constraints all deferred;
  perform public.issue_invoice(office, org, corrected, 1, gen_random_uuid(), (select issue_snapshot from public.invoices
    where id = pg_temp.id(107)), public.get_invoice_next_number(org, corrected) ->> 'nextInvoiceNumber', pg_temp.today());
  -- Not a correction of the batch, so it waits for the next one.
  perform pg_temp.pay(pg_temp.id(103), 'payment', 35700);

  replacement := pg_temp.close(batch, splits);
  perform pg_temp.refuse_other_steps(batch, '{}');
  if jsonb_array_length(pg_temp.batch(batch) -> 'events') is distinct from 5 then
    raise exception 'replacement must retain all answers, including the acceptance before rejection';
  end if;
  perform pg_temp.expect('the corrected mapping', pg_temp.batch(replacement) #>> '{mapping,adviser_number}', '7654321');
  perform pg_temp.expect('the same facts', pg_temp.bookings(replacement, 'customer_payment'),
    '10002 8731 credit 62, 10002 8736 credit 138');
  perform pg_temp.expect('the same approval, taken back, and the new one', pg_temp.bookings(replacement, 'supplier_invoice'),
    '70001 3200 9 credit 11900, 70001 3200 9 credit 23800, 70001 3200 9 credit 35700, 70001 3200 9 debit 23800 storno, '
    || '70001 3200 9 debit 5950');
  perform pg_temp.expect('the Storno and the corrected invoice', (select string_agg(item ->> 'side', ', ' order by item ->> 'side')
    from jsonb_array_elements(pg_temp.batch(replacement) -> 'items') item where (item ->> 'source_id')::uuid = corrected
      or (item ->> 'is_reversal')::boolean and item ->> 'kind' = 'customer_invoice'), 'credit, credit, debit');
  perform pg_temp.expect('the reversed payment', pg_temp.bookings(replacement, 'supplier_payment'),
    '70001 1200 credit 11662 storno, 70001 1200 credit 5831, 70001 1200 debit 11662, 70001 3736 credit 119, '
    || '70001 3736 debit 238');
  if pg_temp.batch(batch) - array['state', 'events'] is distinct from before - array['state', 'events']
    or pg_temp.batch(batch) ->> 'state' is distinct from 'replaced'
    or exists (select 1 from public.accounting_export_facts where organization_id = org and export_id = batch) then
    raise exception 'the replaced batch must keep its items and hold no fact';
  end if;
  perform pg_temp.refused('a second replacement', format('select pg_temp.close(%L, %L)', batch, splits), 'accounting_export_not_rejected');

  -- The next batch takes the payment left out before. A rejected supplier invoice is taken back, and so is an approval
  -- whose supplier was wrong: on the account and number it was booked on, as is the Skonto on it.
  perform pg_temp.decide(second, 'reopen');
  perform pg_temp.decide(second, 'reject');
  -- Skonto that was handed over would keep its VAT correction after the invoice itself is taken back.
  perform public.cancel_invoice(office, org, pg_temp.id(101), gen_random_uuid(), 'Falscher Preis', false,
    public.get_invoice_next_number(org, pg_temp.id(101)) ->> 'nextInvoiceNumber', pg_temp.today());
  perform pg_temp.decide(credit, 'reopen');
  perform pg_temp.decide(credit, 'reject');
  perform pg_temp.expect('Skonto on what was cancelled or rejected', pg_temp.problems(),
    'customer_invoice reduction_not_reversed, supplier_invoice reduction_not_reversed');
  perform pg_temp.undo(p.id) from public.invoice_payments p
  where p.kind = 'skonto' and (p.invoice_id = pg_temp.id(101) or p.supplier_invoice_id = credit);
  perform pg_temp.correct(first, 201, 10000, jsonb_build_object('supplier_id', pg_temp.id(31), 'invoice_number', 'R-301'));
  perform pg_temp.undo(skonto);
  batch := pg_temp.close(splits => null);
  perform pg_temp.expect('the next customer payment', pg_temp.bookings(batch, 'customer_payment'),
    '10002 8731 debit 62 storno, 10002 8736 debit 138 storno, 10007 1200 credit 35700');
  perform pg_temp.expect('approvals taken back', pg_temp.bookings(batch, 'supplier_invoice'),
    '70001 3200 9 credit 5950 storno, 70001 3200 9 debit 11900 storno, 70001 3200 9 debit 35700 storno, '
    || '70002 3200 9 credit 11900');
  perform pg_temp.expect('the reversed Skonto', (select string_agg(concat_ws(' ', item ->> 'account_number',
    item ->> 'document_number', item ->> 'side'), ', ' order by item ->> 'document_number') from jsonb_array_elements(pg_temp.batch(batch) -> 'items') item
    where item ->> 'kind' = 'supplier_payment'), '70001 R-201 credit, 70001 R-203 debit');
  perform pg_temp.expect_open_items('every batch that stands');

  -- What that batch took back stays on its account when the batch before it is replaced after an account changed.
  perform pg_temp.partner(null, pg_temp.id(30), 1, '{"account_number":"70009","holder_kind":"company"}');
  perform pg_temp.mark(replacement, 'rejected', 'Konto falsch');
  -- The number that is free now goes to another supplier, whose entries would stand under the first one's name.
  perform pg_temp.partner(null, pg_temp.id(31), 1, '{"account_number":"70001","holder_kind":"company"}');
  perform pg_temp.expect('two suppliers on one account', pg_temp.problems(replacement, splits),
    'supplier_invoice account_used_twice, supplier_payment account_used_twice');
  perform pg_temp.partner(null, pg_temp.id(31), 2, '{"account_number":"70002","holder_kind":"company"}');
  replacement := pg_temp.close(replacement, splits);
  perform pg_temp.expect('approvals another batch took back', pg_temp.bookings(replacement, 'supplier_invoice'),
    '70001 3200 9 credit 11900, 70001 3200 9 credit 35700, 70001 3200 9 debit 5950, 70009 3200 9 credit 23800, '
    || '70009 3200 9 debit 23800 storno');
  perform pg_temp.expect('Skonto another batch took back', pg_temp.bookings(replacement, 'supplier_payment'),
    '70001 3736 credit 119, 70001 3736 debit 238, 70002 1200 credit 11662 storno, 70002 1200 debit 11662, '
    || '70009 1200 credit 5831');
  perform pg_temp.expect_open_items('after the earlier batch was replaced');
  perform pg_temp.refused('the same period again', 'select pg_temp.close()', 'accounting_export_empty');

  -- Without a start day a kind stays out, and the totals name only what is covered.
  perform pg_temp.map(3, '{"customer_payments_from":null,"supplier_invoices_from":null,"supplier_payments_from":null}');
  perform pg_temp.pay(pg_temp.id(104), 'payment', 100);
  perform pg_temp.refused('a kind that is left out', 'select pg_temp.close()', 'accounting_export_empty');
  perform pg_temp.map(4, '{"fiscal_year_start_month":7,"supplier_invoices_from":null,"supplier_payments_from":null}');
  -- A reduction past the invoice's amount leaves no credit in WerkFlow, so it is reversed before it is handed over.
  skonto := pg_temp.pay(pg_temp.id(104), 'skonto', 60000);
  perform pg_temp.expect('Skonto above the invoice', pg_temp.problems(), 'customer_payment reduction_exceeds_invoice');
  perform pg_temp.undo(skonto);
  batch := pg_temp.close();
  perform pg_temp.expect('Skonto and its reversal', pg_temp.bookings(batch, 'customer_payment'),
    '10007 1200 credit 100, 10007 8736 credit 60000, 10007 8736 debit 60000 storno');
  before := pg_temp.batch(batch);
  if array(select jsonb_object_keys(before -> 'totals') order by 1) is distinct from array['customer_invoice', 'customer_payment']
    or before #>> '{totals,customer_invoice,documents}' is distinct from '0'
    or (before ->> 'fiscal_year_start')::date is distinct from
      (date_trunc('year', pg_temp.month_start() - interval '6 months') + interval '6 months')::date then
    raise exception 'the batch must name its kinds and its fiscal year: %', before - 'items';
  end if;
end $$;

-- Skonto corrects the VAT of an invoice as it was booked. Wherever the Skonto stands and whatever becomes of the
-- invoice, a batch either names the reason that stops it, or its totals are those of the open items. While the books
-- hold another approval than the newest values, the totals differ until the next batch: there the payments must go by
-- the approval in the books. Each case is undone after its check.
do $$
declare
  office constant uuid := '10670000-0000-4000-8000-000000000002';
  org constant uuid := '10670000-0000-4000-8000-000000000010';
  places constant text[] := array['in no batch, like the invoice', 'in no batch', 'in the replaced batch',
    'in another batch', 'in another batch, the invoice in the replaced one', 'in another batch, but reversed',
    'in the replaced batch, the invoice in another', 'in no batch and reversed, then replaced',
    'in the replaced batch, but reversed'];
  exceeds constant text := 'supplier_payment reduction_exceeds_invoice';
  handed constant text := 'supplier_invoice reduction_not_reversed';
  alone constant text := 'supplier_payment invoice_not_handed_over';
  skonto_as_booked constant text := '70009 R-204 3736 debit 238';
  both_as_booked constant text := '70009 R-204 1200 debit 1000, ' || skonto_as_booked;
  earlier_month constant date := date_trunc('month', pg_temp.month_start() - 1)::date;
  cell record;
  invoice uuid;
  skonto uuid;
  replaced uuid;
  actual text;
  wrong text;
begin
  perform pg_temp.map(5);
  perform pg_temp.expect_open_items('before the cases');
  for cell in
    select place.number, place.name || ', the invoice ' || given.change as label, given.*, given.expected[place.number] as result
    from unnest(places) with ordinality place (name, number) cross join (values
      ('approved again unchanged', null, null::jsonb,
        array['closed', 'closed', 'closed', 'closed', 'closed', 'closed', skonto_as_booked, 'closed', 'closed']),
      ('approved again with less', 5000, '{}',
        array['closed', 'closed', 'closed', handed, handed, 'closed', skonto_as_booked, 'closed', 'closed']),
      ('approved again with less than the Skonto', 100, '{}',
        array[exceeds, exceeds, exceeds, handed, handed, 'closed', skonto_as_booked, 'closed', 'closed']),
      ('approved again with 0', 0, '{}',
        array[exceeds, exceeds, exceeds, handed, handed, 'closed', skonto_as_booked, 'closed', 'closed']),
      ('approved again with another rate', 10000, '{"tax_cents":700,"gross_cents":10700,"taxes":[{"tax_category":"S",
        "tax_rate_basis_points":700,"net_cents":10000,"tax_cents":700}]}',
        array['closed', 'closed', 'closed', handed, handed, 'closed', skonto_as_booked, 'closed', 'closed']),
      ('approved again as a credit note', 10000, '{"kind":"credit_note"}',
        array['closed', 'closed', 'closed', handed, handed, 'closed', skonto_as_booked, 'closed', 'closed']),
      ('approved again with another supplier', 10000, jsonb_build_object('supplier_id', pg_temp.id(31)),
        array['closed', 'closed', 'closed', handed, handed, 'closed', skonto_as_booked, 'closed', 'closed']),
      -- Paid as well, and nobody approved the other rate, supplier and number.
      ('edited', 10000, jsonb_build_object('supplier_id', pg_temp.id(31), 'invoice_number', 'R-304', 'tax_cents', 700,
        'gross_cents', 10700, 'taxes', '[{"tax_category":"S","tax_rate_basis_points":700,"net_cents":10000,"tax_cents":700}]'::jsonb),
        array[alone, both_as_booked, both_as_booked, null, null, null, both_as_booked]),
      ('rejected', null, null, array[exceeds, exceeds, exceeds, handed, handed, 'closed', exceeds, 'closed', 'closed']),
      ('cancelled', null, null, array[null, 'customer_payment reduction_exceeds_invoice',
        'customer_payment reduction_exceeds_invoice', 'customer_invoice reduction_not_reversed', null, 'closed', null, 'closed']),
      ('to a customer over 0', null, null, array[null, 'customer_payment reduction_exceeds_invoice', null, null, null, null,
        null, 'closed']),
      ('checked again', null, null, array[alone]),
      ('approved again for a later month', 10000, jsonb_build_object('issue_date', pg_temp.month_end() + 1), array[alone])
    ) given (change, net, changed, expected)
    where given.expected[place.number] is not null
  loop
    begin
      replaced := null;
      invoice := case cell.change when 'cancelled' then pg_temp.id(104) when 'to a customer over 0' then pg_temp.id(109) end;
      if invoice is not null then
        skonto := pg_temp.pay(invoice, 'skonto', 238);
      else
        invoice := pg_temp.register(204, 10000);
        perform pg_temp.decide(invoice, 'approve');
        if cell.number in (2, 4, 5, 6, 7, 8) then replaced := pg_temp.close(); end if;
        skonto := pg_temp.pay_supplier(invoice, 'skonto', 238);
        if cell.change = 'edited' then perform pg_temp.pay_supplier(invoice, 'payment', 1000); end if;
      end if;
      if cell.number in (3, 7, 9) then replaced := pg_temp.close(); end if;
      if cell.number in (4, 5, 6) then perform pg_temp.close(); end if;
      if cell.number in (3, 5, 7, 9) then perform pg_temp.mark(replaced, 'rejected', 'Fehler'); else replaced := null; end if;
      if cell.change = 'cancelled' then
        perform public.cancel_invoice(office, org, invoice, gen_random_uuid(), 'Falscher Preis', false,
          public.get_invoice_next_number(org, invoice) ->> 'nextInvoiceNumber', pg_temp.today());
      elsif cell.change = 'edited' then
        perform pg_temp.edit(invoice, 204, cell.net, cell.changed);
      elsif cell.net is not null then
        perform pg_temp.correct(invoice, 204, cell.net, cell.changed);
      elsif cell.change <> 'to a customer over 0' then
        perform pg_temp.decide(invoice, 'reopen');
        if cell.change <> 'checked again' then
          perform pg_temp.decide(invoice, case cell.change when 'rejected' then 'reject' else 'approve' end);
        end if;
      end if;
      if cell.number in (6, 8, 9) then perform pg_temp.undo(skonto); end if;
      actual := coalesce(pg_temp.problems(replaced), 'closed');
      if actual = 'closed' then
        -- Nothing is left to close when an unchanged invoice and its Skonto both stand in a batch.
        if cell.number <> 4 then replaced := pg_temp.close(replaced); end if;
        if cell.number = 8 then
          perform pg_temp.mark(replaced, 'rejected', 'Fehler');
          replaced := pg_temp.close(replaced);
        end if;
        if cell.number = 7 or cell.change = 'edited' then
          select string_agg(concat_ws(' ', item ->> 'account_number', item ->> 'document_number', item ->> 'contra_account_number',
            item ->> 'side', item ->> 'amount_cents'), ', ' order by item ->> 'contra_account_number') into actual
          from jsonb_array_elements(pg_temp.batch(replaced) -> 'items') item where item ->> 'kind' = 'supplier_payment';
        else
          perform pg_temp.expect_open_items('closed');
        end if;
      end if;
      raise exception 'undo the case';
    exception when raise_exception then
      if sqlerrm <> 'undo the case' then actual := sqlerrm; end if;
    end;
    if actual is distinct from cell.result then
      wrong := concat_ws(E'\n', wrong, format('Skonto %s: expected %s, not %s', cell.label, cell.result, actual));
    end if;
  end loop;
  if wrong is not null then raise exception '%', wrong; end if;

  -- Two corrections in one month: the first batch holds the first approval, the second took it back for the next one.
  -- When the first batch is replaced, the last approval waits, because the approval before it stands in the second.
  invoice := pg_temp.register(204, 10000);
  perform pg_temp.decide(invoice, 'approve');
  replaced := pg_temp.close();
  perform pg_temp.correct(invoice, 204, 20000);
  perform pg_temp.expect('the first correction', pg_temp.bookings(pg_temp.close(), 'supplier_invoice'),
    '70009 3200 9 credit 23800, 70009 3200 9 debit 11900 storno');
  perform pg_temp.correct(invoice, 204, 30000);
  perform pg_temp.mark(replaced, 'rejected', 'Fehler');
  perform pg_temp.expect('the replaced batch without the second correction',
    pg_temp.bookings(pg_temp.close(replaced), 'supplier_invoice'), '70009 3200 9 credit 11900');
  perform pg_temp.expect('the second correction in the next batch', pg_temp.bookings(pg_temp.close(), 'supplier_invoice'),
    '70009 3200 9 credit 35700, 70009 3200 9 debit 23800 storno');
  perform pg_temp.expect_open_items('after the second correction');

  -- An entry typed with a wrong date in the future is reversed today, so its reversal is handed over first. The entry
  -- follows that booking, although its account changed and its invoice became a credit note, which turns Skonto's sign.
  invoice := pg_temp.register(205, 10000);
  perform pg_temp.decide(invoice, 'approve');
  perform pg_temp.undo(typed.id) from (values (pg_temp.pay_supplier(invoice, 'skonto', 238, pg_temp.month_end() + 1)),
    (pg_temp.pay_supplier(invoice, 'payment', 1000, pg_temp.month_end() + 1)),
    (pg_temp.pay(pg_temp.id(104), 'payment', 100, pg_temp.month_end() + 1))) typed (id);
  replaced := pg_temp.close();
  perform pg_temp.expect('the reversals first', concat_ws(', ', pg_temp.bookings(replaced, 'customer_payment'),
    pg_temp.bookings(replaced, 'supplier_payment')),
    '10007 1200 debit 100 storno, 70009 1200 credit 1000 storno, 70009 3736 credit 238 storno');
  perform pg_temp.correct(invoice, 205, 10000, '{"kind":"credit_note"}');
  perform pg_temp.partner(pg_temp.id(20), null, 2, '{"account_number":"10008","holder_kind":"company"}');
  perform pg_temp.partner(null, pg_temp.id(30), 2, '{"account_number":"70010","holder_kind":"company"}');
  perform pg_temp.close();
  replaced := pg_temp.close(day_from => pg_temp.month_end() + 1, day_to => pg_temp.month_end() + 1);
  perform pg_temp.expect('the entries after their reversals', concat_ws(', ', pg_temp.bookings(replaced, 'customer_payment'),
    pg_temp.bookings(replaced, 'supplier_payment')),
    '10007 1200 credit 100, 70009 1200 debit 1000, 70009 3736 debit 238');
  perform pg_temp.expect_open_items('after the entries');

  -- Skonto is reversed in a later month than its invoice: each entry goes into the batch of its own date. The month
  -- before takes the invoice back first, and the Skonto's VAT correction stays in the books until this month's batch.
  invoice := pg_temp.register(206, 10000, jsonb_build_object('issue_date', pg_temp.month_start() - 1));
  perform pg_temp.decide(invoice, 'approve');
  skonto := pg_temp.pay_supplier(invoice, 'skonto', 238, pg_temp.month_start() - 1);
  replaced := pg_temp.close(day_from => earlier_month, day_to => pg_temp.month_start() - 1);
  perform pg_temp.expect('an invoice and Skonto of the month before', concat_ws(', ', pg_temp.bookings(replaced, 'supplier_invoice'),
    pg_temp.bookings(replaced, 'supplier_payment')), '70010 3200 9 credit 11900, 70010 3736 debit 238');
  perform pg_temp.undo(skonto);
  perform pg_temp.decide(invoice, 'reopen');
  perform pg_temp.decide(invoice, 'reject');
  perform pg_temp.expect('this month waits for the month before', pg_temp.problems(), 'supplier_invoice earlier_period');
  replaced := pg_temp.close(day_from => earlier_month, day_to => pg_temp.month_start() - 1);
  perform pg_temp.expect('the month before takes back the invoice', pg_temp.bookings(replaced, 'supplier_invoice'),
    '70010 3200 9 debit 11900 storno');
  perform pg_temp.expect('and not the Skonto', pg_temp.bookings(replaced, 'supplier_payment'), null);
  replaced := pg_temp.close();
  perform pg_temp.expect('this month takes back the Skonto', pg_temp.bookings(replaced, 'supplier_payment'),
    '70010 3736 credit 238 storno');
  perform pg_temp.expect('and no invoice', pg_temp.bookings(replaced, 'supplier_invoice'), null);
  perform pg_temp.expect_open_items('after Skonto reversed in a later month');

  -- Without supplier invoices as a kind, the accountant books them from the documents, so their Skonto is handed over.
  perform pg_temp.map(6, '{"supplier_invoices_from":null}');
  invoice := pg_temp.register(207, 10000);
  perform pg_temp.decide(invoice, 'approve');
  perform pg_temp.pay_supplier(invoice, 'skonto', 238);
  replaced := pg_temp.close();
  perform pg_temp.expect('Skonto without supplier invoices', pg_temp.bookings(replaced, 'supplier_payment'), '70010 3736 debit 238');
  perform pg_temp.expect('no supplier invoice', pg_temp.bookings(replaced, 'supplier_invoice'), null);

  -- A replacement names what only the number of the invoice, or only the supplier behind an account, changed.
  perform pg_temp.mark(replaced, 'rejected', 'Belegnummer falsch');
  perform pg_temp.expect('nothing changed yet', pg_temp.changes(replaced), 'false');
  perform pg_temp.correct(invoice, 207, 10000, '{"invoice_number":"R-208"}');
  perform pg_temp.expect('another number', pg_temp.changes(replaced), 'true R-208: R-207 to R-208');
  perform pg_temp.partner(null, pg_temp.id(30), (select version from public.accounting_partner_accounts
    where supplier_id = pg_temp.id(30)), '{"account_number":"70099","holder_kind":"company"}');
  perform pg_temp.partner(null, pg_temp.id(31), (select version from public.accounting_partner_accounts
    where supplier_id = pg_temp.id(31)), '{"account_number":"70010","holder_kind":"company"}');
  perform pg_temp.correct(invoice, 207, 10000, jsonb_build_object('supplier_id', pg_temp.id(31)));
  perform pg_temp.expect('another supplier on the same account', pg_temp.changes(replaced), 'true, only before, only after');
end $$;

-- Another role and another organization reach nothing.
do $$
declare
  org constant uuid := '10670000-0000-4000-8000-000000000010';
  other constant uuid := '10670000-0000-4000-8000-000000000011';
  other_admin constant uuid := '10670000-0000-4000-8000-000000000004';
  batch constant uuid := (select id from public.accounting_exports where organization_id = org and number = 1);
  actor uuid;
  call text;
begin
  foreach call in array array[
    $q$select public.save_accounting_mapping(%1$L, %2$L, 5, gen_random_uuid(), '{}', '[]')$q$,
    $q$select app_private.write_accounting_mapping(%1$L, %2$L, 5, '{}', '[]')$q$,
    $q$select public.save_accounting_partner_account(%1$L, %2$L, null, null, 0, gen_random_uuid(), '{}')$q$,
    $q$select public.preview_accounting_export(%1$L, %2$L, '2026-01-01', '2026-01-31')$q$,
    $q$select app_private.close_accounting_export(%1$L, %2$L, gen_random_uuid(), '2026-01-01', '2026-01-31', '')$q$,
    $q$select app_private.write_accounting_export(%1$L, %2$L, gen_random_uuid(), '2026-01-01', '2026-01-31', '',
      null, null)$q$,
    $q$select public.record_accounting_export_state(%1$L, %2$L, %3$L, gen_random_uuid(), 'handed_over')$q$,
    $q$select app_private.write_accounting_export_state(%1$L, %2$L, %3$L, 'handed_over', null)$q$,
    $q$select public.get_accounting_export(%1$L, %2$L, %3$L)$q$
  ] loop
    foreach actor in array array['10670000-0000-4000-8000-000000000003', other_admin] loop
      perform pg_temp.refused(call, format(call, actor, org, batch), 'not_authorized');
    end loop;
  end loop;
  perform pg_temp.refused('a foreign batch', format('select public.get_accounting_export(%L, %L, %L)', other_admin,
    other, batch), 'accounting_export_not_found');
  perform pg_temp.refused('a foreign state', format('select public.record_accounting_export_state(%L, %L, %L,
    gen_random_uuid(), ''handed_over'')', other_admin, other, batch), 'accounting_export_not_found');
  perform pg_temp.refused('a foreign customer', format('select public.save_accounting_partner_account(%L, %L, %L, null, 0,
    gen_random_uuid(), ''{"account_number":"10001","holder_kind":"company"}'')', other_admin, other, pg_temp.id(20)), 'invalid_input');
end $$;
reset role;

-- The rows themselves refuse a change by any writer and a fact in two batches.
do $$
declare
  org constant uuid := '10670000-0000-4000-8000-000000000010';
  client text;
  relation text;
begin
  foreach relation in array array['accounting_mapping_versions', 'accounting_mapping_accounts', 'accounting_exports',
    'accounting_export_events', 'accounting_export_items', 'accounting_export_partners'] loop
    perform pg_temp.refused(relation || ' rewritten', format('update public.%I set organization_id = organization_id
      where organization_id = %L', relation, org), 'event_ledger_history_immutable');
    perform pg_temp.refused(relation || ' deleted', format('delete from public.%I where organization_id = %L', relation, org),
      'event_ledger_history_immutable');
  end loop;
  perform pg_temp.refused('a fact in a second batch', format('insert into public.accounting_export_facts (organization_id,
      source_id, is_reversal, export_id, invoice_id)
    select f.organization_id, f.source_id, f.is_reversal, e.id, f.invoice_id from public.accounting_export_facts f
    join public.accounting_exports e on e.organization_id = f.organization_id and e.number = 1
    where f.organization_id = %L and f.invoice_id is not null limit 1', org), '23505');
  foreach client in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_proc where pronamespace in ('app_private'::regnamespace, 'public'::regnamespace)
        and proname ~ '^(.*_accounting_.*|accounting_.*|lock_accounting|invoice_tax_cases|fits_datev_text)$'
        and has_function_privilege(client, oid, 'EXECUTE'))
      or exists (select 1 from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
        and relname like 'accounting%' and has_table_privilege(client, oid, 'SELECT')) then
      raise exception '% reaches the accounting export', client;
    end if;
  end loop;
end $$;

-- A batch looks each document, tax case, account and fact up by its key and never compares every pair. Counted with
-- the transaction's own row counters, for 40 entries of each kind and then for 160.
-- The statistics are taken before the rows, so the planner does not know them: the worst case, and the same in every
-- run, because the lock of analyze keeps autovacuum out until the rollback.
analyze public.invoices, public.invoice_lines, public.invoice_payments, public.supplier_invoices,
  public.supplier_invoice_revisions, public.supplier_invoice_taxes, public.supplier_invoice_events,
  public.clients, public.inventory_suppliers, public.accounting_partner_accounts, public.accounting_exports,
  public.accounting_export_facts, public.accounting_export_items, public.accounting_export_partners, public.accounting_export_events;
set local session_replication_role = replica;
create function pg_temp.pile_up(first integer, last integer) returns void language sql as $$
  -- What an earlier batch took is taken back, so the next one mirrors it.
  insert into public.invoice_payments (organization_id, invoice_id, supplier_invoice_id, kind, amount_cents, payment_date,
    note, reverses_payment_id, recorded_by, attempt_key)
  select organization_id, invoice_id, supplier_invoice_id, kind, amount_cents, '2037-01-03', 'Fehler', id, recorded_by,
    gen_random_uuid() from public.invoice_payments where organization_id = '10670000-0000-4000-8000-000000000012';
  insert into public.invoices (id, organization_id, client_id, recipient_client_id, status, invoice_number, issue_date,
    issued_at, issue_snapshot, line_net_cents, tax_cents, gross_cents)
  select md5('invoice' || n)::uuid, '10670000-0000-4000-8000-000000000012', md5('client' || n)::uuid,
    md5('client' || n)::uuid, 'ausgestellt', 'M-' || n, '2037-01-01', now(), '{}', 10000, 1900, 11900
  from generate_series(first, last) n;
  insert into public.invoice_lines (organization_id, invoice_id, position, name, quantity, unit, unit_price_cents,
    tax_category, tax_rate_basis_points, net_cents)
  select '10670000-0000-4000-8000-000000000012', md5('invoice' || n)::uuid, 1, 'Rohr', 1, 'piece', 10000, 'S', 1900, 10000
  from generate_series(first, last) n;
  insert into public.clients (id, organization_id, name)
  select md5('client' || n)::uuid, '10670000-0000-4000-8000-000000000012', 'Kunde ' || n from generate_series(first, last) n;
  insert into public.accounting_partner_accounts (organization_id, client_id, account_number, holder_kind, name, updated_by)
  select '10670000-0000-4000-8000-000000000012', md5('client' || n)::uuid, (10000 + n)::text, 'company', 'Kunde ' || n,
    '10670000-0000-4000-8000-000000000001' from generate_series(first, last) n;
  insert into public.supplier_invoices (id, organization_id, original_document_id, content_hash, state, version, created_by)
  select md5('bill' || n)::uuid, '10670000-0000-4000-8000-000000000012', gen_random_uuid(), repeat('a', 64), 'approved', 2,
    '10670000-0000-4000-8000-000000000001' from generate_series(first, last) n;
  insert into public.supplier_invoice_revisions (id, organization_id, supplier_invoice_id, version, value_source, kind,
    supplier_id, invoice_number, issue_date, gross_cents, created_by)
  select md5('values' || n)::uuid, '10670000-0000-4000-8000-000000000012', md5('bill' || n)::uuid, 1, 'typed', 'invoice',
    md5('supplier')::uuid, 'R-' || n, '2037-01-01', 119, '10670000-0000-4000-8000-000000000001' from generate_series(first, last) n;
  insert into public.supplier_invoice_taxes (organization_id, revision_id, tax_category, tax_rate_basis_points, net_cents, tax_cents)
  select '10670000-0000-4000-8000-000000000012', md5('values' || n)::uuid, 'S', 1900, 100, 19 from generate_series(first, last) n;
  insert into public.supplier_invoice_events (organization_id, supplier_invoice_id, event_type, state, version, actor_id, attempt_key)
  select '10670000-0000-4000-8000-000000000012', md5('bill' || n)::uuid, 'approved', 'approved', 2,
    '10670000-0000-4000-8000-000000000001', gen_random_uuid() from generate_series(first, last) n;
  -- Side 3 puts one Skonto more per entry on the first invoice.
  insert into public.invoice_payments (organization_id, invoice_id, supplier_invoice_id, kind, amount_cents, payment_date,
    recorded_by, attempt_key)
  select '10670000-0000-4000-8000-000000000012', case side when 1 then md5('invoice' || n)::uuid
      when 3 then md5('invoice1')::uuid end,
    case side when 2 then md5('bill' || n)::uuid end, 'skonto', 5, '2037-01-02', '10670000-0000-4000-8000-000000000001',
    gen_random_uuid() from generate_series(first, last) n, generate_series(1, 3) side;
$$;
-- What each table and index returned so far, so a failure names the read that grew.
create function pg_temp.reads() returns table (name text, tuples bigint) language sql as $$
  select read.oid::regclass::text, pg_stat_get_xact_tuples_returned(read.oid)
  from unnest(array['invoices', 'invoice_lines', 'invoice_payments', 'supplier_invoices', 'supplier_invoice_revisions',
    'supplier_invoice_taxes', 'supplier_invoice_events', 'clients', 'inventory_suppliers', 'accounting_partner_accounts',
    'accounting_export_facts', 'accounting_export_items', 'accounting_export_partners']) relation
  cross join lateral (
    select ('public.' || relation)::regclass::oid as oid
    union all select i.indexrelid from pg_index i where i.indrelid = ('public.' || relation)::regclass
  ) read;
$$;
-- The rows the next batch and its preview touch. The batch must hold `bookings`.
create function pg_temp.cost(bookings integer, replaces uuid default null) returns bigint language plpgsql as $$
declare
  earlier constant bigint := (select sum(tuples) from pg_temp.reads());
  shown constant jsonb := public.preview_accounting_export('10670000-0000-4000-8000-000000000001',
    '10670000-0000-4000-8000-000000000012', '2037-01-01', '2037-01-31', replaces);
  batch uuid;
begin
  batch := app_private.close_accounting_export('10670000-0000-4000-8000-000000000001',
    '10670000-0000-4000-8000-000000000012', gen_random_uuid(), '2037-01-01', '2037-01-31',
    shown ->> 'fingerprint', replaces);
  if (select count(*) from public.accounting_export_items where export_id = batch) is distinct from bookings::bigint then
    raise exception 'the batch must hold % bookings', bookings;
  end if;
  return (select sum(tuples) from pg_temp.reads()) - earlier;
end $$;
do $$
declare
  few bigint;
  many bigint;
  again bigint;
  knows_rows boolean;
  rejected record;
begin
  perform set_config('enable_seqscan', 'off', true);
  perform public.save_accounting_mapping('10670000-0000-4000-8000-000000000001', '10670000-0000-4000-8000-000000000012',
    0, gen_random_uuid(), '{"chart":"SKR04","adviser_number":1001,"client_number":1,"account_length":4,
      "fiscal_year_start_month":1,"reversal_style":"reversed_booking","customer_invoices_from":"2037-01-01",
      "customer_payments_from":"2037-01-01","supplier_invoices_from":"2037-01-01","supplier_payments_from":"2037-01-01"}',
    (select jsonb_agg(jsonb_build_object('purpose', purpose, 'tax_category', 'S', 'tax_rate_basis_points', 1900,
      'account_number', '4400')) from unnest(array['revenue', 'expense', 'customer_skonto', 'supplier_skonto']) purpose)
      || '[{"purpose":"revenue","tax_category":"S","tax_rate_basis_points":700,"account_number":"4300"}]');
  insert into public.inventory_suppliers (id, organization_id, name)
  values (md5('supplier')::uuid, '10670000-0000-4000-8000-000000000012', 'Rohrhandel');
  insert into public.accounting_partner_accounts (organization_id, supplier_id, account_number, holder_kind, name, updated_by)
  values ('10670000-0000-4000-8000-000000000012', md5('supplier')::uuid, '70001', 'company', 'Rohrhandel',
    '10670000-0000-4000-8000-000000000001');
  perform pg_temp.pile_up(1, 40);
  few := pg_temp.cost(5 * 40);
  perform pg_temp.pile_up(41, 200);
  many := pg_temp.cost(5 * 160 + 3 * 40);
  if few < 40 * 9 then raise exception 'the counters must see every table: %', few; end if;
  -- The second batch reads the 40 of the first one again, so five times the entries in all.
  if many > few * 7 then
    raise exception 'five times the entries must cost about five times the rows, not twenty-five: % after %. %', many, few,
      (select string_agg(name || ' ' || tuples, ', ' order by tuples desc) from pg_temp.reads() where tuples > 1000);
  end if;
  -- A replacement reads no more: of the second batch, then of the first, whose Skonto the second took back. Then of
  -- both again, with statistics that know the rows.
  foreach knows_rows in array array[false, true] loop
    if knows_rows then
      analyze public.invoices, public.invoice_lines, public.invoice_payments, public.supplier_invoices,
        public.supplier_invoice_revisions, public.supplier_invoice_taxes, public.supplier_invoice_events,
        public.clients, public.inventory_suppliers, public.accounting_partner_accounts, public.accounting_exports,
        public.accounting_export_facts, public.accounting_export_items, public.accounting_export_partners, public.accounting_export_events;
    end if;
    for rejected in select e.id, count(*)::integer as bookings
      from public.accounting_exports e join public.accounting_export_items i on i.export_id = e.id
      where e.organization_id = '10670000-0000-4000-8000-000000000012'
        and not exists (select 1 from public.accounting_exports later where later.replaces_export_id = e.id)
      group by e.id order by bookings desc
    loop
      perform public.record_accounting_export_state('10670000-0000-4000-8000-000000000001',
        '10670000-0000-4000-8000-000000000012', rejected.id, gen_random_uuid(), 'rejected', 'Konto falsch');
      again := pg_temp.cost(rejected.bookings, rejected.id);
      if again > many * 3 then
        raise exception 'a replacement must cost about what a batch costs: % after %, statistics that know the rows: %. %',
          again, many, knows_rows,
          (select string_agg(name || ' ' || tuples, ', ' order by tuples desc) from pg_temp.reads() where tuples > 1000);
      end if;
    end loop;
  end loop;

  -- An invoice whose VAT per rate, 29 and -4 cents, is not the VAT it states stops the batch.
  insert into public.invoices (id, organization_id, client_id, recipient_client_id, status, invoice_number, issue_date,
    issued_at, issue_snapshot, line_net_cents, tax_cents, gross_cents)
  values (md5('wrong')::uuid, '10670000-0000-4000-8000-000000000012', md5('client1')::uuid, md5('client1')::uuid,
    'ausgestellt', 'M-0', '2037-02-01', now(), '{}', 100, 24, 124);
  insert into public.invoice_lines (organization_id, invoice_id, position, name, quantity, unit, unit_price_cents,
    tax_category, tax_rate_basis_points, net_cents)
  values ('10670000-0000-4000-8000-000000000012', md5('wrong')::uuid, 1, 'Rohr', 1, 'piece', 150, 'S', 1900, 150),
    ('10670000-0000-4000-8000-000000000012', md5('wrong')::uuid, 2, 'Rohr', -1, 'piece', 50, 'S', 700, -50);
  perform pg_temp.expect('VAT that does not add up', (select string_agg(concat_ws(' ', line.amount_cents, line.side,
      line.problems), ', ' order by line.tax_rate_basis_points)
    from app_private.accounting_export_lines(app_private.plan_accounting_export(
      '10670000-0000-4000-8000-000000000012', '2037-02-01', '2037-02-28', null), '[]') line),
    '54 credit {amounts_do_not_add_up}, 179 debit {amounts_do_not_add_up}');
  perform pg_temp.refused('a batch with it', $q$select app_private.close_accounting_export(
    '10670000-0000-4000-8000-000000000001', '10670000-0000-4000-8000-000000000012', gen_random_uuid(), '2037-02-01',
    '2037-02-28', '')$q$, 'accounting_export_blocked');
end $$;
set local session_replication_role = origin;

-- A deleted organization leaves no batch behind.
set constraints all immediate;
delete from public.organizations where id = '10670000-0000-4000-8000-000000000010';
do $$
begin
  if exists (select 1 from public.accounting_exports where organization_id = '10670000-0000-4000-8000-000000000010')
    or exists (select 1 from public.accounting_mapping_versions where organization_id = '10670000-0000-4000-8000-000000000010') then
    raise exception 'a deleted organization left its batches';
  end if;
end $$;
rollback;
