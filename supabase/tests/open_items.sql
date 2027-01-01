-- What the page for open items and an invoice's payments show (werk-flow/werkflow-planning#1333): the list with its
-- names, order, search and pages, the four figures, the agreed Skonto, who recorded an entry, and a payment that is
-- recorded together with its Skonto or reduction. The set-off itself is in supplier_invoice_payments_set_off.sql.
begin;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('13332000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'open-items-' || n || '@example.test', '', now(), '{}',
  case n when 1 then '{"first_name":"Max","last_name":"Mustermann"}'
    else '{"first_name":"Erika","last_name":"Musterfrau"}' end::jsonb, now(), now()
from generate_series(1, 4) n;
insert into public.organizations (id, name, admin_id, unique_code) values
  ('13332000-0000-4000-8000-000000000010', 'Heizung Nord', '13332000-0000-4000-8000-000000000001', 'POSTENAA'),
  ('13332000-0000-4000-8000-000000000011', 'Heizung Süd', '13332000-0000-4000-8000-000000000004', 'POSTENBB');
insert into public.organization_members (organization_id, user_id, role) values
  ('13332000-0000-4000-8000-000000000010', '13332000-0000-4000-8000-000000000002', 'buero'),
  ('13332000-0000-4000-8000-000000000010', '13332000-0000-4000-8000-000000000003', 'employee');
insert into public.clients (id, organization_id, name, client_type, address, phone) values
  ('13332000-0000-4000-8000-000000000020', '13332000-0000-4000-8000-000000000010', 'Hausverwaltung Eiche',
    'gewerblich', 'Hofweg 1, 10117 Berlin', '0555 01 20 31'),
  ('13332000-0000-4000-8000-000000000021', '13332000-0000-4000-8000-000000000010', 'WEG Buche',
    'gewerblich', 'Hofweg 2, 10117 Berlin', null);
insert into public.inventory_suppliers (id, organization_id, name, phone) values
  ('13332000-0000-4000-8000-000000000030', '13332000-0000-4000-8000-000000000010', 'Rohrhandel Muster', '0555 02 11 00'),
  ('13332000-0000-4000-8000-000000000031', '13332000-0000-4000-8000-000000000010', 'Kältehandel Muster', null);
insert into public.documents (id, organization_id, storage_path, original_file_name, display_name, category,
  mime_type, size_bytes, uploaded_by)
select ('13332000-0000-4000-8000-000000000' || n)::uuid, '13332000-0000-4000-8000-000000000010',
  '13332000-0000-4000-8000-000000000010/' || n, 'beleg.pdf', 'Beleg ' || n, 'invoice', 'application/pdf', 10,
  '13332000-0000-4000-8000-000000000002'
from generate_series(201, 208) n;
-- 101 goes to another recipient and grants 2 % within 5 days, 103 is a credit, 104 is paid in part and cancelled
-- below, 105 stays a draft. All but it are issued today.
insert into public.invoices (id, organization_id, client_id, recipient_client_id, service_start, service_end,
  payment_due_days, discount_days, discount_basis_points, line_net_cents, tax_cents, gross_cents, created_by, updated_by)
select ('13332000-0000-4000-8000-000000000' || n)::uuid, '13332000-0000-4000-8000-000000000010',
  '13332000-0000-4000-8000-000000000020', ('13332000-0000-4000-8000-00000000002' || case n when 101 then 1 else 0 end)::uuid,
  '2037-01-01', '2037-01-01', due, skonto, case when skonto is not null then 200 end, net, tax, net + tax,
  '13332000-0000-4000-8000-000000000001', '13332000-0000-4000-8000-000000000001'
from (values (101, 10, 5, 10021, 1904), (102, 3, null, 20000, 3800), (103, 1, 1, -5000, -950),
  (104, 20, 5, 10000, 1900), (105, 20, null, 10000, 1900)) draft (n, due, skonto, net, tax);
insert into public.invoice_lines (organization_id, invoice_id, position, name, quantity, unit,
  unit_price_cents, tax_category, tax_rate_basis_points, net_cents)
select organization_id, id, 1, 'Heizung', sign(line_net_cents), 'flat_rate', abs(line_net_cents), 'S', 1900, line_net_cents
from public.invoices where organization_id = '13332000-0000-4000-8000-000000000010';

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
create function pg_temp.expect(label text, actual jsonb, expected jsonb) returns void language plpgsql as $$
begin
  if actual is distinct from expected then raise exception '%: expected %, found %', label, expected, actual; end if;
end $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Europe/Berlin')::date $$;
create function pg_temp.id(n integer) returns uuid language sql as $$
  select ('13332000-0000-4000-8000-000000000' || n)::uuid
$$;
-- The supplier invoice registered on document `n`.
create function pg_temp.bill(n integer) returns uuid language sql as $$
  select id from public.supplier_invoices where original_document_id = pg_temp.id(n);
$$;
create function pg_temp.decide(n integer, decision text) returns void language sql as $$
  select public.decide_supplier_invoice('13332000-0000-4000-8000-000000000002',
    '13332000-0000-4000-8000-000000000010', i.id, i.version, gen_random_uuid(), decision, 'Prüfung')
  from public.supplier_invoices i where i.id = pg_temp.bill(n);
$$;
-- One page of a side, `days` from today; the documents as their numbers.
create function pg_temp.page(side text, days integer, overdue boolean default false, search text default '',
  page integer default 1, size integer default 50) returns jsonb language sql as $$
  select public.list_open_item_page('13332000-0000-4000-8000-000000000002',
    '13332000-0000-4000-8000-000000000010', side, overdue, search, page, size, pg_temp.today() + days);
$$;
create function pg_temp.shown(page jsonb) returns jsonb language sql as $$
  select coalesce(jsonb_agg(coalesce(bill.invoice_number, right(item ->> 'id', 3)) order by position), '[]')
  from jsonb_array_elements(page -> 'rows') with ordinality listed (item, position)
  left join lateral app_private.current_supplier_invoice_revision('13332000-0000-4000-8000-000000000010',
    (item ->> 'id')::uuid) bill on true;
$$;
create function pg_temp.item(page jsonb, id uuid) returns jsonb language sql as $$
  select item from jsonb_array_elements(page -> 'rows') item where item ->> 'id' = id::text;
$$;
create function pg_temp.pay_with_rest(invoice uuid, bill uuid, cents bigint, expected bigint, kind text,
  note text default null, key uuid default gen_random_uuid()) returns uuid language sql as $$
  select public.record_payment_with_rest('13332000-0000-4000-8000-000000000002',
    '13332000-0000-4000-8000-000000000010', key, invoice, bill, cents, pg_temp.today(), expected, kind, note);
$$;
grant execute on all functions in schema pg_temp to service_role;
set local role service_role;

do $$
declare
  admin_id constant uuid := '13332000-0000-4000-8000-000000000001';
  office constant uuid := '13332000-0000-4000-8000-000000000002';
  org constant uuid := '13332000-0000-4000-8000-000000000010';
  given record;
begin
  if pg_temp.page('customer', 0) is distinct from '{"total":0,"has_any":false,"rows":[]}'
    or pg_temp.page('supplier', 0) is distinct from '{"total":0,"has_any":false,"rows":[]}' then
    raise exception 'a company without an issued or approved invoice has never had an open item';
  end if;
  for n in 101 .. 104 loop
    perform public.issue_invoice(office, org, pg_temp.id(n), 1, gen_random_uuid(),
      '{"organizationName":"Heizung Nord","profile":{},"files":{},"buyer":{}}',
      public.get_invoice_next_number(org, pg_temp.id(n)) ->> 'nextInvoiceNumber', pg_temp.today());
  end loop;
  perform public.record_invoice_payment(office, org, pg_temp.id(104), gen_random_uuid(), 'payment', 1000, pg_temp.today());
  perform public.cancel_invoice(admin_id, org, pg_temp.id(104), gen_random_uuid(), 'Doppelt', false,
    public.get_invoice_next_number(org, pg_temp.id(104)) ->> 'nextInvoiceNumber', pg_temp.today());
  -- L-201 grants Skonto for 7 days, that of L-203 has passed on the fifth, L-207 states no due day, L-205 and L-206
  -- are not approved, and L-208 is rejected after a payment. The supplier's last digit is the fourth column.
  for given in select * from (values (208, 'invoice', 1000, 1, 1, null, 'approve'),
      (201, 'invoice', 10000, 0, 20, 7, 'approve'), (202, 'invoice', 20000, 0, 6, null, 'approve'),
      (203, 'invoice', 3000, 0, 30, 2, 'approve'), (204, 'credit_note', 4000, 0, null, null, 'approve'),
      (205, 'invoice', 10000, 0, 1, null, null), (206, 'invoice', 10000, 0, 1, null, 'dispute'),
      (207, 'invoice', 1000, 1, null, null, 'approve'))
    bill (n, kind, net, supplier, due, skonto, decision) loop
    perform public.register_supplier_invoice(office, org, gen_random_uuid(), pg_temp.id(given.n), org || '/' || given.n,
      encode(sha256(given.n::text::bytea), 'hex'), 'typed', jsonb_build_object('kind', given.kind,
        'supplier_id', '13332000-0000-4000-8000-00000000003' || given.supplier, 'invoice_number', 'L-' || given.n,
        'due_date', pg_temp.today() + given.due, 'skonto_until', pg_temp.today() + given.skonto,
        'net_cents', given.net, 'tax_cents', given.net * 19 / 100, 'gross_cents', given.net * 119 / 100,
        'taxes', jsonb_build_array(jsonb_build_object('tax_category', 'S', 'tax_rate_basis_points', 1900,
          'net_cents', given.net, 'tax_cents', given.net * 19 / 100))));
    if given.decision is not null then perform pg_temp.decide(given.n, given.decision); end if;
    if given.n = 208 then
      -- As the release before record_open_item_payment calls it: by these names, without a note.
      perform public.record_supplier_invoice_payment(p_actor_id => office, p_organization_id => org,
        p_attempt_key => gen_random_uuid(), p_amount_cents => 500, p_payment_date => pg_temp.today(), p_kind => 'payment',
        p_supplier_invoice_id => pg_temp.bill(208));
      perform pg_temp.decide(208, 'reopen');
      perform pg_temp.decide(208, 'reject');
      perform pg_temp.expect('a company whose one approved invoice was rejected later', pg_temp.page('supplier', 0) - 'rows',
        '{"total":1,"has_any":true}');
    end if;
  end loop;
  perform public.expect_supplier_credit(office, org, gen_random_uuid(), pg_temp.bill(201), 2, 1000, 'Preis');
end $$;

-- The list: its order, who is on it, what each row says, search and pages.
do $$
declare
  org constant uuid := '13332000-0000-4000-8000-000000000010';
  customers constant jsonb := pg_temp.page('customer', 5);
  suppliers constant jsonb := pg_temp.page('supplier', 5);
begin
  perform pg_temp.expect('customers by due day, credits last', pg_temp.shown(customers), '["102", "101", "103", "104"]');
  perform pg_temp.expect('suppliers by the Skonto day while it lasts, then by the due day, credits last',
    pg_temp.shown(suppliers), '["L-202", "L-201", "L-203", "L-207", "L-208", "L-204"]');
  perform pg_temp.expect('the total of a page', customers - 'rows', '{"total":4,"has_any":true}');
  perform pg_temp.expect('an invoice to another recipient', pg_temp.item(customers, pg_temp.id(101)), jsonb_build_object(
    'id', pg_temp.id(101), 'number', (select invoice_number from public.invoices where id = pg_temp.id(101)),
    'kind', 'rechnung', 'status', 'ausgestellt', 'customer_name', 'Hausverwaltung Eiche', 'recipient_name', 'WEG Buche',
    'supplier_name', null, 'phone', '0555 01 20 31', 'due_date', pg_temp.today() + 10, 'deadline', pg_temp.today() + 10,
    'days_overdue', 0, 'owed_cents', 11925, 'reducible_cents', 11925, 'skonto_cents', 0, 'open_cents', 11925, 'credit_cents', 0,
    'agreed_skonto', jsonb_build_object('until', pg_temp.today() + 5, 'basis_points', 200, 'amount_cents', 239),
    'expected_credit_cents', 0, 'set_off_invoice_count', 0));
  if pg_temp.item(customers, pg_temp.id(102)) @> '{"recipient_name":null,"days_overdue":2,"agreed_skonto":null}' is not true
    or pg_temp.item(customers, pg_temp.id(103)) @> '{"deadline":null,"open_cents":0,"credit_cents":5950,"agreed_skonto":null}' is not true
    or pg_temp.item(customers, pg_temp.id(104)) @> '{"status":"storniert","deadline":null,"credit_cents":1000,"agreed_skonto":null}'
      is not true then
    raise exception 'a row must say what is overdue, a credit or cancelled: %', customers;
  end if;
  perform pg_temp.expect('a supplier''s invoice', pg_temp.item(suppliers, pg_temp.bill(201)), jsonb_build_object(
    'id', pg_temp.bill(201), 'number', 'L-201', 'kind', 'invoice', 'status', 'approved', 'customer_name', null,
    'recipient_name', null, 'supplier_name', 'Rohrhandel Muster', 'phone', '0555 02 11 00',
    'due_date', pg_temp.today() + 20, 'deadline', pg_temp.today() + 7, 'days_overdue', 0, 'owed_cents', 11900, 'reducible_cents', 11900, 'skonto_cents', 0,
    'open_cents', 11900, 'credit_cents', 0,
    -- The supplier's percentage is unknown, not zero.
    'agreed_skonto', jsonb_build_object('until', pg_temp.today() + 7, 'basis_points', null, 'amount_cents', null),
    'expected_credit_cents', 1000, 'set_off_invoice_count', 0));
  if pg_temp.item(suppliers, pg_temp.bill(203)) -> 'deadline' is distinct from to_jsonb(pg_temp.today() + 30)
    or pg_temp.item(pg_temp.page('supplier', 7), pg_temp.bill(201)) -> 'deadline' is distinct from to_jsonb(pg_temp.today() + 7)
    or pg_temp.item(pg_temp.page('supplier', 8), pg_temp.bill(201)) -> 'deadline' is distinct from to_jsonb(pg_temp.today() + 20) then
    raise exception 'the due day must follow on the day after the last day of the Skonto';
  end if;
  if pg_temp.item(suppliers, pg_temp.bill(204)) @> '{"kind":"credit_note","credit_cents":4760,"set_off_invoice_count":3}' is not true
    or pg_temp.item(suppliers, pg_temp.bill(208)) @> '{"status":"rejected","credit_cents":500,"set_off_invoice_count":0}' is not true then
    raise exception 'only a credit note may count the invoices it can be set off against: %', suppliers;
  end if;

  perform pg_temp.expect('overdue customers', pg_temp.shown(pg_temp.page('customer', 5, true)), '["102"]');
  perform pg_temp.expect('nothing overdue on the due day', pg_temp.shown(pg_temp.page('customer', 3, true)), '[]');
  perform pg_temp.expect('overdue suppliers', pg_temp.shown(pg_temp.page('supplier', 8, true)), '["L-202"]');
  perform pg_temp.expect('search by recipient', pg_temp.shown(pg_temp.page('customer', 5, false, 'weg b')), '["101"]');
  perform pg_temp.expect('search by number', pg_temp.shown(pg_temp.page('customer', 5, false,
    (select invoice_number from public.invoices where id = pg_temp.id(102)))), '["102"]');
  perform pg_temp.expect('search by supplier', pg_temp.shown(pg_temp.page('supplier', 5, false, 'KÄLTE')), '["L-207", "L-208"]');
  if pg_temp.page('supplier', 5, false, '%') is distinct from '{"total":0,"has_any":true,"rows":[]}' then
    raise exception 'a search takes no pattern, and an empty answer keeps that there are invoices';
  end if;
  perform pg_temp.expect('the second page', pg_temp.shown(pg_temp.page('supplier', 5, false, '', 2, 4)), '["L-208", "L-204"]');
  if pg_temp.page('supplier', 5, false, '', 3, 4) - 'has_any' is distinct from '{"total":6,"rows":[]}' then
    raise exception 'a page past the end must keep the total';
  end if;
end $$;

-- The figures: each sum leaves the credits out, each count is that of the list.
do $$
declare
  office constant uuid := '13332000-0000-4000-8000-000000000002';
  org constant uuid := '13332000-0000-4000-8000-000000000010';
begin
  perform pg_temp.expect('the figures', public.get_open_item_figures(office, org, pg_temp.today() + 8),
    '{"customer":{"open_cents":35725,"overdue_cents":23800,"item_count":4,"overdue_count":1},
      "supplier":{"open_cents":40460,"overdue_cents":23800,"item_count":6,"overdue_count":1}}');
  perform pg_temp.expect('a company without invoices', public.get_open_item_figures(
    '13332000-0000-4000-8000-000000000004', '13332000-0000-4000-8000-000000000011'),
    '{"customer":{"open_cents":0,"overdue_cents":0,"item_count":0,"overdue_count":0},
      "supplier":{"open_cents":0,"overdue_cents":0,"item_count":0,"overdue_count":0}}');
end $$;

-- The invoices to choose from for a credit note: the one it belongs to, then the one due first.
do $$
declare
  office constant uuid := '13332000-0000-4000-8000-000000000002';
  org constant uuid := '13332000-0000-4000-8000-000000000010';
  choices jsonb;
  read constant text := format($q$select coalesce(jsonb_agg(jsonb_build_array(c.invoice_number, c.open_cents, c.is_linked)),
    '[]') from public.list_set_off_invoices(%L, %L, $1) c$q$, office, org);
begin
  execute read into choices using pg_temp.bill(204);
  perform pg_temp.expect('the open invoices of the supplier', choices,
    '[["L-202", 23800, false], ["L-201", 11900, false], ["L-203", 3570, false]]');
  perform public.settle_expected_supplier_credit(office, org, gen_random_uuid(), (
    select id from public.supplier_expected_credits where supplier_invoice_id = pg_temp.bill(201)), 'received', 1000,
    pg_temp.bill(204), 2);
  execute read into choices using pg_temp.bill(204);
  perform pg_temp.expect('the invoice the credit note belongs to', choices -> 0, '["L-201", 11900, true]');
  if pg_temp.item(pg_temp.page('supplier', 5), pg_temp.bill(201)) @> '{"open_cents":11900,"expected_credit_cents":0}' is not true then
    raise exception 'a credit that arrived is no longer expected, and lowers no invoice by itself';
  end if;
  execute read into choices using pg_temp.bill(202);
  perform pg_temp.expect('an invoice is no credit note', choices, '[]');
end $$;

-- A payment and what the rest is: both or neither, under one key.
do $$
declare
  admin_id constant uuid := '13332000-0000-4000-8000-000000000001';
  office constant uuid := '13332000-0000-4000-8000-000000000002';
  org constant uuid := '13332000-0000-4000-8000-000000000010';
  invoice constant uuid := pg_temp.id(102);
  key constant uuid := gen_random_uuid();
  recorded constant bigint := (select count(*) from public.invoice_payments where organization_id = org);
  payment uuid;
  detail jsonb;
begin
  perform pg_temp.refused('no rest', format('select pg_temp.pay_with_rest(%L, null, 23800, 23800, ''skonto'')', invoice),
    'invalid_input');
  perform pg_temp.refused('another open amount', format('select pg_temp.pay_with_rest(%L, null, 23000, 23700, ''skonto'')', invoice),
    'open_amount_changed');
  perform pg_temp.refused('a rest that is a payment', format('select pg_temp.pay_with_rest(%L, null, 23324, 23800, ''payment'')', invoice),
    'invalid_input');
  perform pg_temp.refused('no kind of rest', format('select pg_temp.pay_with_rest(%L, null, 23324, 23800, null)', invoice),
    'invalid_input');
  perform pg_temp.refused('a day without end', format($q$select public.record_payment_with_rest(%L, %L, gen_random_uuid(),
    %L, null, 23324, 'infinity', 23800, 'skonto')$q$, office, org, invoice), 'invalid_input');
  perform pg_temp.refused('no invoice', 'select pg_temp.pay_with_rest(null, null, 23324, 23800, ''skonto'')', 'invalid_input');
  perform pg_temp.refused('two invoices', format('select pg_temp.pay_with_rest(%L, %L, 23324, 23800, ''skonto'')', invoice,
    pg_temp.bill(202)), 'invalid_input');
  -- The rest is refused after the payment was written: nothing of the call stays, not even its key.
  perform pg_temp.refused('a reduction without a reason',
    format('select pg_temp.pay_with_rest(%L, null, 23324, 23800, ''reduction'', null, %L)', invoice, key), 'invalid_input');
  if (select count(*) from public.invoice_payments where organization_id = org) is distinct from recorded then
    raise exception 'a refused rest must leave no payment behind';
  end if;
  payment := pg_temp.pay_with_rest(invoice, null, 23324, 23800, 'skonto', null, key);
  if pg_temp.pay_with_rest(invoice, null, 23324, 23800, 'skonto', null, key) is distinct from payment then
    raise exception 'a repeated key must answer the first payment';
  end if;
  perform pg_temp.refused('the same key for a reduction',
    format('select pg_temp.pay_with_rest(%L, null, 23324, 23800, ''reduction'', ''Kulanz'', %L)', invoice, key), 'attempt_changed');
  detail := public.get_invoice_payments(office, org, invoice);
  if detail @> '{"paid_cents":23324,"skonto_cents":476,"open_cents":0,"credit_cents":0}' is not true
    or jsonb_array_length(detail -> 'facts') is distinct from 2 or detail #>> '{facts,0,id}' is distinct from payment::text then
    raise exception 'payment and Skonto must close the invoice once: %', detail;
  end if;

  perform pg_temp.refused('a blank reversal reason', format(
    'select public.reverse_invoice_payment(%L, %L, %L, gen_random_uuid(), %L, ''  '')',
    admin_id, org, payment, pg_temp.today()), 'invalid_input');
  perform public.reverse_invoice_payment(admin_id, org, payment, gen_random_uuid(), pg_temp.today(), 'Rücklastschrift');
  if public.get_invoice_payments(office, org, invoice)
    @> '{"paid_cents":0,"skonto_cents":476,"open_cents":23324}' is not true then
    raise exception 'taking back a receipt must leave the Skonto';
  end if;
  perform pg_temp.expect('the list keeps the Skonto after reversing the payment',
    pg_temp.item(pg_temp.page('customer', 0), invoice) -> 'skonto_cents', '476');
  perform public.reverse_invoice_payment(office, org, (detail #>> '{facts,1,id}')::uuid,
    gen_random_uuid(), pg_temp.today(), 'Skonto entfällt');
  if public.get_invoice_payments(office, org, invoice)
    @> '{"paid_cents":0,"skonto_cents":0,"open_cents":23800}' is not true then
    raise exception 'only taking back the Skonto too must reopen the whole invoice';
  end if;

  payment := pg_temp.pay_with_rest(null, pg_temp.bill(202), 23000, 23800, 'reduction', 'Kratzer');
  detail := public.get_supplier_invoice_payments(office, org, pg_temp.bill(202));
  if detail @> '{"paid_cents":23000,"reduction_cents":800,"open_cents":0,"agreed_skonto":null}' is not true
    or detail #>> '{facts,1,note}' is distinct from 'Kratzer' then
    raise exception 'a payment to a supplier must keep the reason of its reduction: %', detail;
  end if;
  -- A disputed invoice's held amount is what its payment compares, as for a payment with its rest.
  perform pg_temp.refused('another held amount', format($q$select public.record_open_item_payment(%L, %L, gen_random_uuid(),
    null, %L, 'payment', 900, '2037-01-01', 0)$q$, office, org, pg_temp.bill(206)), 'open_amount_changed');
  perform public.record_open_item_payment(office, org, gen_random_uuid(), null, pg_temp.bill(206), 'payment', 900,
    pg_temp.today(), 11900);
  perform pg_temp.pay_with_rest(null, pg_temp.bill(206), 10100, 11000, 'skonto');
  if public.get_supplier_invoice_payments(office, org, pg_temp.bill(206)) @> '{"held_cents":0,"skonto_cents":900}' is not true then
    raise exception 'a disputed invoice must take a payment with its rest too';
  end if;
  perform pg_temp.refused('Skonto as a simple payment', format($q$select public.record_open_item_payment(%L, %L,
    gen_random_uuid(), %L, null, 'skonto', 1, '2037-01-01', 0)$q$, office, org, invoice), 'invalid_input');
  perform pg_temp.refused('a payment without the shown amount', format($q$select public.record_open_item_payment(%L, %L,
    gen_random_uuid(), %L, null, 'payment', 1, '2037-01-01', null)$q$, office, org, invoice), 'open_amount_changed');
  perform pg_temp.refused('an invoice to check', format('select pg_temp.pay_with_rest(null, %L, 11000, 11900, ''skonto'')',
    pg_temp.bill(205)), 'supplier_invoice_not_payable');
  perform pg_temp.refused('a draft', format('select pg_temp.pay_with_rest(%L, null, 11000, 11900, ''skonto'')', pg_temp.id(105)),
    'invoice_not_issued');

  -- Both persons have a name: who recorded the payment and who took it back.
  perform public.reverse_invoice_payment(admin_id, org, payment, gen_random_uuid(), pg_temp.today(), 'Falsche Rechnung');
  perform pg_temp.expect('the reduction remains after reversing just the payment',
    pg_temp.item(pg_temp.page('supplier', 0), pg_temp.bill(202)) -> 'reducible_cents', '23000');
  if public.get_supplier_invoice_payments(office, org, pg_temp.bill(202)) -> 'facts' @> jsonb_build_array(
      jsonb_build_object('id', payment, 'recorded_by_name', 'Erika Musterfrau'),
      jsonb_build_object('reverses_payment_id', payment, 'recorded_by_name', 'Max Mustermann')) is not true
    or public.get_invoice_payments(office, org, invoice) #>> '{facts,0,recorded_by_name}' is distinct from 'Erika Musterfrau' then
    raise exception 'an entry must name the person who recorded it';
  end if;

  -- The payment of 200.00 bounced after 80.75 of it were refunded, so 200.00 are open on an invoice over 119.25.
  payment := public.record_invoice_payment(office, org, pg_temp.id(101), gen_random_uuid(), 'payment', 20000, pg_temp.today());
  perform public.record_invoice_payment(office, org, pg_temp.id(101), gen_random_uuid(), 'refund', 8075, pg_temp.today());
  perform public.reverse_invoice_payment(office, org, payment, gen_random_uuid(), pg_temp.today(), 'Rücklastschrift');
  perform pg_temp.expect('a refund never increases the reducible amount',
    pg_temp.item(pg_temp.page('customer', 0), pg_temp.id(101)) -> 'reducible_cents', '11925');
  perform pg_temp.refused('a rest above the invoice', format('select pg_temp.pay_with_rest(%L, null, 8074, 20000, ''skonto'')',
    pg_temp.id(101)), 'invalid_input');
  perform pg_temp.pay_with_rest(pg_temp.id(101), null, 8075, 20000, 'skonto');
  if public.get_invoice_payments(office, org, pg_temp.id(101))
    @> '{"skonto_cents":11925,"open_cents":0,"credit_cents":0}' is not true then
    raise exception 'a payment with its rest must settle the invoice';
  end if;
  perform pg_temp.expect('the Skonto of an issued invoice', public.get_invoice_payments(office, org, pg_temp.id(101))
    -> 'agreed_skonto', jsonb_build_object('until', pg_temp.today() + 5, 'basis_points', 200, 'amount_cents', 239));
  perform pg_temp.expect('no Skonto on a cancelled invoice', public.get_invoice_payments(office, org, pg_temp.id(104))
    -> 'agreed_skonto', 'null');
  perform pg_temp.expect('a supplier''s Skonto', public.get_supplier_invoice_payments(office, org, pg_temp.bill(201))
    -> 'agreed_skonto', jsonb_build_object('until', pg_temp.today() + 7, 'basis_points', null, 'amount_cents', null));
end $$;

-- Each function refuses an employee, another organization's member, and another organization's document.
do $$
declare
  org constant uuid := '13332000-0000-4000-8000-000000000010';
  foreign_admin constant uuid := '13332000-0000-4000-8000-000000000004';
  step text;
  person uuid;
begin
  foreach step in array array['public.list_open_item_page(%L, %L, ''customer'')',
    'public.list_open_item_page(%L, %L, ''supplier'', true)', 'public.get_open_item_figures(%L, %L)',
    format('public.list_set_off_invoices(%%L, %%L, %L)', pg_temp.bill(204)),
    format('public.record_payment_with_rest(%%L, %%L, gen_random_uuid(), %L, null, 1, ''2037-01-01'', 2, ''skonto'')', pg_temp.id(101)),
    format('public.record_open_item_payment(%%L, %%L, gen_random_uuid(), %L, null, ''payment'', 1, ''2037-01-01'', 0)', pg_temp.id(101)),
    format('public.set_off_shown_supplier_credit(%%L, %%L, gen_random_uuid(), %L, %L, 1, 1, 1)', pg_temp.bill(204), pg_temp.bill(201)),
    format('app_private.lock_open_item_balance(%%2$L, %%1$L, %L, null)', pg_temp.id(101)),
    format('app_private.lock_open_item_balance(%%2$L, %%1$L, null, %L)', pg_temp.bill(201))] loop
    foreach person in array array['13332000-0000-4000-8000-000000000003', foreign_admin] loop
      perform pg_temp.refused(step, format('select * from ' || step, person, org), 'not_authorized');
    end loop;
  end loop;
  foreach step in array array['null', '''both''', '''customer'', null', '''customer'', false, '''', 0',
    '''customer'', false, '''', 1, 101'] loop
    perform pg_temp.refused('a page of ' || step, format('select public.list_open_item_page(%L, %L, %s)',
      '13332000-0000-4000-8000-000000000002', org, step), 'invalid_input');
  end loop;
  perform pg_temp.expect('a foreign page', public.list_open_item_page(foreign_admin,
    '13332000-0000-4000-8000-000000000011', 'customer'), '{"total":0,"has_any":false,"rows":[]}');
  if exists (select 1 from public.list_set_off_invoices(foreign_admin, '13332000-0000-4000-8000-000000000011',
    pg_temp.bill(204))) then
    raise exception 'a foreign credit note must offer no invoice';
  end if;
  perform pg_temp.refused('a foreign invoice', format($q$select public.record_payment_with_rest(%L,
    '13332000-0000-4000-8000-000000000011', gen_random_uuid(), %L, null, 1, '2037-01-01', 11925, 'skonto')$q$,
    foreign_admin, pg_temp.id(101)), 'invoice_not_found');
  perform pg_temp.refused('a foreign supplier invoice', format($q$select public.record_payment_with_rest(%L,
    '13332000-0000-4000-8000-000000000011', gen_random_uuid(), null, %L, 1, '2037-01-01', 11900, 'skonto')$q$,
    foreign_admin, pg_temp.bill(201)), 'supplier_invoice_not_found');
  perform pg_temp.refused('a payment on a foreign invoice', format($q$select public.record_open_item_payment(%L,
    '13332000-0000-4000-8000-000000000011', gen_random_uuid(), %L, null, 'payment', 1, '2037-01-01', 0)$q$,
    foreign_admin, pg_temp.id(101)), 'invoice_not_found');
  perform pg_temp.refused('a payment on a foreign supplier invoice', format($q$select public.record_open_item_payment(%L,
    '13332000-0000-4000-8000-000000000011', gen_random_uuid(), null, %L, 'payment', 1, '2037-01-01', 11900)$q$,
    foreign_admin, pg_temp.bill(201)), 'supplier_invoice_not_found');
  perform pg_temp.refused('a set-off of foreign documents', format($q$select public.set_off_shown_supplier_credit(%L,
    '13332000-0000-4000-8000-000000000011', gen_random_uuid(), %L, %L, 1, 1, 1)$q$,
    foreign_admin, pg_temp.bill(204), pg_temp.bill(201)), 'supplier_invoice_not_found');
end $$;
reset role;
do $$
declare
  client text;
begin
  foreach client in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_proc where pronamespace in ('app_private'::regnamespace, 'public'::regnamespace)
      and proname in ('open_items', 'list_open_item_page', 'get_open_item_figures', 'list_set_off_invoices',
        'record_payment_with_rest', 'record_open_item_payment', 'set_off_shown_supplier_credit', 'lock_open_item_balance', 'agreed_skonto', 'invoice_payment_entries', 'signal_open_item_change')
      and has_function_privilege(client, oid, 'EXECUTE')) then
      raise exception '% can reach the open items', client;
    end if;
  end loop;
end $$;

-- Only the server entry points for open items belong in public.
do $$
begin
  if (select array_agg(proname::text order by proname) from pg_proc where pronamespace = 'public'::regnamespace
      and proname in ('open_items', 'list_open_item_page', 'get_open_item_figures', 'list_set_off_invoices',
        'record_payment_with_rest', 'record_open_item_payment', 'record_invoice_payment', 'record_supplier_invoice_payment', 'set_off_supplier_credit', 'set_off_shown_supplier_credit',
        'reverse_supplier_credit_set_off', 'reverse_invoice_payment', 'get_invoice_payments', 'get_supplier_invoice_payments') and has_function_privilege('service_role', oid, 'EXECUTE'))
    is distinct from array['get_invoice_payments', 'get_open_item_figures', 'get_supplier_invoice_payments',
      'list_open_item_page', 'list_set_off_invoices', 'record_invoice_payment',
      'record_open_item_payment', 'record_payment_with_rest', 'record_supplier_invoice_payment', 'reverse_invoice_payment',
      'reverse_supplier_credit_set_off', 'set_off_shown_supplier_credit', 'set_off_supplier_credit'] then
    raise exception 'unexpected open item entry points for the server';
  end if;
end $$;

-- An open page of the office hears of every change of an open item: each ledger touches the organization's signal.
set constraints public.signal_open_item_change immediate;
do $$
declare
  admin_id constant uuid := '13332000-0000-4000-8000-000000000001';
  office constant uuid := '13332000-0000-4000-8000-000000000002';
  org constant uuid := '13332000-0000-4000-8000-000000000010';
  step text;
begin
  foreach step in array array['payment', 'set-off', 'decision', 'expected credit', 'entry'] loop
    delete from public.open_item_signals where organization_id = org;
    case step
      when 'payment' then perform public.record_invoice_payment(office, org, pg_temp.id(101), gen_random_uuid(),
        'payment', 100, pg_temp.today());
      when 'set-off' then perform public.set_off_supplier_credit(office, org, gen_random_uuid(), pg_temp.bill(204),
        pg_temp.bill(201), 100);
      when 'decision' then perform pg_temp.decide(205, 'approve');
      when 'expected credit' then perform public.expect_supplier_credit(office, org, gen_random_uuid(),
        pg_temp.bill(202), 2, 1000, 'Preis');
      when 'entry' then perform public.settle_expected_supplier_credit(office, org, gen_random_uuid(), (
        select id from public.supplier_expected_credits where supplier_invoice_id = pg_temp.bill(202)), 'given_up', 1000,
        p_reason => 'Kulanz');
    end case;
    if not exists (select 1 from public.open_item_signals where organization_id = org) then
      raise exception 'an open page hears nothing of: %', step;
    end if;
  end loop;
  -- A later transaction moves the row it finds.
  alter table public.open_item_signals disable trigger open_item_signals_updated_at;
  update public.open_item_signals set updated_at = now() - interval '1 day' where organization_id = org;
  alter table public.open_item_signals enable trigger open_item_signals_updated_at;
  perform public.record_invoice_payment(admin_id, org, pg_temp.id(101), gen_random_uuid(), 'payment', 100, pg_temp.today());
  if (select updated_at from public.open_item_signals where organization_id = org) is distinct from now() then
    raise exception 'a later change must stamp the signal with its transaction';
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
    and schemaname = 'public' and tablename = 'open_item_signals') then
    raise exception 'an open page listens to the publication, so the signal must be on it';
  end if;
end $$;
create function pg_temp.heard(person uuid) returns bigint language plpgsql as $$
declare
  signals bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', person, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into signals from public.open_item_signals;
  reset role;
  return signals;
end $$;
do $$
begin
  if pg_temp.heard('13332000-0000-4000-8000-000000000001') is distinct from 1::bigint
    or pg_temp.heard('13332000-0000-4000-8000-000000000002') is distinct from 1::bigint then
    raise exception 'Admin and Büro must hear of their organization''s open items';
  end if;
  if pg_temp.heard('13332000-0000-4000-8000-000000000003') is distinct from 0::bigint
    or pg_temp.heard('13332000-0000-4000-8000-000000000004') is distinct from 0::bigint then
    raise exception 'an employee and another organization must hear nothing';
  end if;
  if has_table_privilege('anon', 'public.open_item_signals', 'SELECT')
    or has_table_privilege('authenticated', 'public.open_item_signals', 'INSERT, UPDATE, DELETE') then
    raise exception 'no client may write a signal, and anon may read none';
  end if;
end $$;

-- After the 100 cents used by the signal test, 11800 are due on L-201 and 4660 remain on L-204.
-- A payment lowers the sum once. Refunding a credit removes its row without changing the sum.
set local role service_role;
do $$
declare
  admin_id constant uuid := '13332000-0000-4000-8000-000000000001';
  office constant uuid := '13332000-0000-4000-8000-000000000002';
  org constant uuid := '13332000-0000-4000-8000-000000000010';
  credit constant uuid := pg_temp.bill(204);
  invoice constant uuid := pg_temp.bill(201);
  key constant uuid := gen_random_uuid();
  entry uuid;
  before_sum bigint;
  items jsonb;
begin
  before_sum := (public.get_open_item_figures(office, org) #>> '{supplier,open_cents}')::bigint;
  perform public.record_supplier_invoice_payment(office, org, invoice, gen_random_uuid(), 'payment', 11800, pg_temp.today());
  perform pg_temp.refused('a cent above the remaining credit', format(
    'select public.record_supplier_invoice_payment(%L, %L, %L, %L, ''refund'', 4661, %L)',
    admin_id, org, credit, key, pg_temp.today()), 'refund_exceeds_credit');
  entry := public.record_supplier_invoice_payment(admin_id, org, credit, key, 'refund', 4660, pg_temp.today());
  if entry is null or public.record_supplier_invoice_payment(admin_id, org, credit, key, 'refund', 4660,
      pg_temp.today()) is distinct from entry then
    raise exception 'retrying an accepted refund must return its original entry';
  end if;
  items := pg_temp.page('supplier', 0);
  if pg_temp.item(items, invoice) is not null or pg_temp.item(items, credit) is not null
    or (public.get_open_item_figures(office, org) #>> '{supplier,open_cents}')::bigint is distinct from before_sum - 11800 then
    raise exception 'payment and refund must remove both rows and lower the open sum only by the payment';
  end if;
end $$;
rollback;
