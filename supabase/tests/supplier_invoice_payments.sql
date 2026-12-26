-- What the company owes its suppliers (werk-flow/werkflow-planning#1065): payment entries on supplier invoices, what
-- is open, held or a credit, and the balance per supplier. The exclusive reference of an entry and the customer side
-- are in invoice_payments.sql.
begin;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('10650000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'supplier-payment-' || n || '@example.test', '', now(), '{}',
  '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()
from generate_series(1, 4) n;
insert into public.organizations (id, name, admin_id, unique_code) values
  ('10650000-0000-4000-8000-000000000010', 'Heizung Nord', '10650000-0000-4000-8000-000000000001', 'LIEFZAHA'),
  ('10650000-0000-4000-8000-000000000011', 'Heizung Süd', '10650000-0000-4000-8000-000000000004', 'LIEFZAHB'),
  ('10650000-0000-4000-8000-000000000012', 'Heizung Ost', '10650000-0000-4000-8000-000000000001', 'LIEFZAHC');
insert into public.organization_members (organization_id, user_id, role) values
  ('10650000-0000-4000-8000-000000000010', '10650000-0000-4000-8000-000000000002', 'buero'),
  ('10650000-0000-4000-8000-000000000010', '10650000-0000-4000-8000-000000000003', 'employee');
-- Each block below has a supplier of its own, so its balance holds only that block's invoices.
insert into public.inventory_suppliers (id, organization_id, name)
select ('10650000-0000-4000-8000-00000000002' || n)::uuid, '10650000-0000-4000-8000-000000000010', 'Rohrhandel Muster ' || n
from generate_series(0, 5) n;
insert into public.documents (id, organization_id, storage_path, original_file_name, display_name, category,
  mime_type, size_bytes, uploaded_by)
select ('10650000-0000-4000-8000-000000000' || n)::uuid, '10650000-0000-4000-8000-000000000010',
  '10650000-0000-4000-8000-000000000010/' || n, 'beleg.pdf', 'Beleg ' || n, 'invoice', 'application/pdf', 10,
  '10650000-0000-4000-8000-000000000002'
from generate_series(101, 130) n;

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
-- 119.00 with tax, due on 2037-02-10; `supplier` is the last digit of the supplier's id.
create function pg_temp.values_of(n integer, supplier integer, changed jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('kind', 'invoice', 'supplier_id', '10650000-0000-4000-8000-00000000002' || supplier,
    'invoice_number', 'R ' || n, 'issue_date', '2026-03-02', 'due_date', '2037-02-10', 'net_cents', 10000,
    'tax_cents', 1900, 'gross_cents', 11900,
    'taxes', '[{"tax_category":"S","tax_rate_basis_points":1900,"net_cents":10000,"tax_cents":1900}]'::jsonb) || changed;
$$;
create function pg_temp.register(n integer, supplier integer, changed jsonb default '{}') returns uuid language sql as $$
  select public.register_supplier_invoice('10650000-0000-4000-8000-000000000002', '10650000-0000-4000-8000-000000000010',
    gen_random_uuid(), ('10650000-0000-4000-8000-000000000' || n)::uuid, '10650000-0000-4000-8000-000000000010/' || n,
    encode(sha256(n::text::bytea), 'hex'), 'structured', pg_temp.values_of(n, supplier, changed));
$$;
create function pg_temp.decide(invoice uuid, decision text) returns void language sql as $$
  select app_private.decide_supplier_invoice('10650000-0000-4000-8000-000000000001',
    '10650000-0000-4000-8000-000000000010', invoice, (select version from public.supplier_invoices where id = invoice),
    gen_random_uuid(), decision, 'Prüfung');
$$;
create function pg_temp.pay(invoice uuid, kind text, cents bigint) returns uuid language sql as $$
  select app_private.record_supplier_invoice_payment('10650000-0000-4000-8000-000000000002',
    '10650000-0000-4000-8000-000000000010', invoice, gen_random_uuid(), kind, cents, '2037-01-20', 'Notiz');
$$;
create function pg_temp.undo(payment uuid) returns uuid language sql as $$
  select app_private.reverse_invoice_payment('10650000-0000-4000-8000-000000000002',
    '10650000-0000-4000-8000-000000000010', payment, gen_random_uuid(), '2037-01-21', 'Fehler');
$$;
-- The invoice's balance long after its due day, without the entries.
create function pg_temp.balance(invoice uuid) returns jsonb language sql as $$
  select app_private.get_supplier_invoice_payments('10650000-0000-4000-8000-000000000002',
    '10650000-0000-4000-8000-000000000010', invoice, '2037-03-10') - 'facts';
$$;
-- Fails unless the invoice's balance holds every `expected` value.
create function pg_temp.expect(label text, invoice uuid, expected jsonb) returns void language plpgsql as $$
declare
  found constant jsonb := pg_temp.balance(invoice);
begin
  if found @> expected is not true then raise exception '%: expected %, found %', label, expected, found; end if;
end $$;
-- The same for a supplier's row; null expects no row.
create function pg_temp.expect_supplier(label text, supplier integer, expected jsonb) returns void language plpgsql as $$
declare
  found constant jsonb := (select to_jsonb(b) from app_private.list_supplier_balances(
    '10650000-0000-4000-8000-000000000002', '10650000-0000-4000-8000-000000000010') b
    where b.supplier_id = ('10650000-0000-4000-8000-00000000002' || supplier)::uuid);
begin
  if (expected is null and found is not null) or (expected is not null and found @> expected is not true) then
    raise exception '%: expected %, found %', label, expected, found;
  end if;
end $$;
create function pg_temp.open_items(overdue boolean, day date) returns uuid[] language sql as $$
  select coalesce(array_agg(b.supplier_invoice_id), '{}') from app_private.list_open_payables(
    '10650000-0000-4000-8000-000000000002', '10650000-0000-4000-8000-000000000010', overdue, 200, p_today => day) b;
$$;
grant execute on all functions in schema pg_temp to service_role;
set local role service_role;

-- An approved invoice: due day, Skonto deadline, part payment, retry, Skonto, overpayment and the way back.
do $$
declare
  office constant uuid := '10650000-0000-4000-8000-000000000002';
  org constant uuid := '10650000-0000-4000-8000-000000000010';
  key constant uuid := gen_random_uuid();
  invoice constant uuid := pg_temp.register(101, 0, '{"skonto_until":"2037-01-25"}');
  untouched jsonb;
  before jsonb;
  entry uuid;
  detail jsonb;
begin
  perform pg_temp.refused('payment before the check', format('select pg_temp.pay(%L, ''payment'', 1)', invoice),
    'supplier_invoice_not_payable');
  perform pg_temp.expect('an invoice to check is held, not due', invoice,
    '{"state":"to_check","open_cents":0,"held_cents":11900,"days_overdue":0}');
  perform pg_temp.decide(invoice, 'approve');
  untouched := pg_temp.balance(invoice);
  perform pg_temp.expect('an approved invoice is open with its due day and Skonto deadline', invoice,
    '{"state":"approved","due_date":"2037-02-10","skonto_until":"2037-01-25","days_overdue":28,"owed_cents":11900,
      "prepaid_cents":0,"open_cents":11900,"credit_cents":0,"held_cents":0,"held_credit_cents":0}');
  if invoice = any(pg_temp.open_items(true, '2037-02-10')) or not invoice = any(pg_temp.open_items(true, '2037-02-11'))
    or not invoice = any(pg_temp.open_items(false, '2037-01-01')) then
    raise exception 'an open invoice must be listed, and as overdue from the day after its due day';
  end if;

  entry := app_private.record_supplier_invoice_payment(office, org, invoice, key, 'payment', 5000, '2037-01-20', 'Bank');
  if app_private.record_supplier_invoice_payment(office, org, invoice, key, 'payment', 5000, '2037-01-20', 'Bank')
    is distinct from entry then
    raise exception 'a retried payment must answer the first entry';
  end if;
  perform pg_temp.refused('retry with other cents', format($q$select app_private.record_supplier_invoice_payment(
    %L, %L, %L, %L, 'payment', 5001, '2037-01-20', 'Bank')$q$, office, org, invoice, key), 'attempt_changed');
  perform pg_temp.expect('a part payment leaves the rest open', invoice, '{"paid_cents":5000,"open_cents":6900}');
  detail := app_private.get_supplier_invoice_payments(office, org, invoice) -> 'facts';
  if jsonb_array_length(detail) is distinct from 1 or detail -> 0 @> jsonb_build_object('id', entry, 'kind', 'payment',
      'amount_cents', 5000, 'payment_date', '2037-01-20', 'note', 'Bank', 'recorded_by', office,
      'supplier_invoice_id', invoice, 'invoice_id', null) is not true then
    raise exception 'an entry must keep its day, amount, note and author: %', detail;
  end if;

  perform pg_temp.pay(invoice, 'skonto', 238);
  before := pg_temp.balance(invoice);
  entry := pg_temp.pay(invoice, 'reduction', 1000);
  perform pg_temp.expect('Skonto and a reduction count once each', invoice, '{"open_cents":5662}');
  perform pg_temp.undo(entry);
  if pg_temp.balance(invoice) is distinct from before then
    raise exception 'a reversal must restore the earlier balance exactly: % after %', pg_temp.balance(invoice), before;
  end if;
  perform pg_temp.refused('second reversal', format('select pg_temp.undo(%L)', entry), 'payment_not_reversible');

  -- Paid too much: the supplier owes money back, and that is a claim with its own name.
  entry := pg_temp.pay(invoice, 'payment', 6762);
  perform pg_temp.expect('an overpayment is a credit', invoice, '{"open_cents":0,"credit_cents":100,"days_overdue":0}');
  perform pg_temp.expect_supplier('an overpaid supplier', 0, '{"owed_cents":0,"claim_cents":100}');
  perform pg_temp.refused('refund beyond the credit', format('select pg_temp.pay(%L, ''refund'', 101)', invoice),
    'refund_exceeds_credit');
  perform pg_temp.pay(invoice, 'refund', 100);
  if invoice = any(pg_temp.open_items(false, '2037-03-10')) then raise exception 'a settled invoice is still listed'; end if;
  perform pg_temp.expect_supplier('a settled supplier', 0, null);
  -- The bank takes the payment back: what it covered is open again, and overdue.
  perform pg_temp.undo(entry);
  perform pg_temp.expect('a bounced payment', invoice, '{"open_cents":6762,"credit_cents":0,"days_overdue":28}');
  for entry in select f.id from public.invoice_payments f where f.supplier_invoice_id = invoice
    and f.reverses_payment_id is null and not exists (select 1 from public.invoice_payments r where r.reverses_payment_id = f.id)
  loop
    perform pg_temp.undo(entry);
  end loop;
  if pg_temp.balance(invoice) is distinct from untouched then
    raise exception 'with every entry reversed, the balance must be the first one: %', pg_temp.balance(invoice);
  end if;

  foreach detail in array array['["payment",0]', '["payment",-1]', '["gift",1]', '[null,1]', '["payment",null]']::jsonb[] loop
    perform pg_temp.refused('entry ' || detail::text, format('select pg_temp.pay(%L, %L, %L)', invoice, detail ->> 0,
      detail ->> 1), 'invalid_input');
  end loop;
  perform pg_temp.refused('reduction without a reason', format($q$select app_private.record_supplier_invoice_payment(
    %L, %L, %L, gen_random_uuid(), 'reduction', 1, '2037-01-20', E' \t')$q$, office, org, invoice), 'invalid_input');
  perform pg_temp.refused('entry without a day', format($q$select app_private.record_supplier_invoice_payment(
    %L, %L, %L, gen_random_uuid(), 'payment', 1, null)$q$, office, org, invoice), 'invalid_input');
  perform pg_temp.refused('entry without an invoice', 'select pg_temp.pay(null, ''payment'', 1)', 'invalid_input');
end $$;

-- What the document says is already paid is kept on the version and taken off exactly once.
do $$
declare
  invoice constant uuid := pg_temp.register(102, 1, '{"prepaid_cents":5000}');
  entry uuid;
begin
  perform pg_temp.decide(invoice, 'approve');
  perform pg_temp.expect('a prepaid amount', invoice, '{"owed_cents":11900,"prepaid_cents":5000,"paid_cents":0,"open_cents":6900}');
  entry := pg_temp.pay(invoice, 'payment', 1900);
  perform pg_temp.expect('a payment beside a prepaid amount', invoice,
    '{"owed_cents":11900,"prepaid_cents":5000,"paid_cents":1900,"open_cents":5000}');
  perform pg_temp.expect_supplier('a supplier with a prepaid amount', 1, '{"open_cents":5000,"owed_cents":5000}');
  perform pg_temp.undo(entry);
  perform pg_temp.expect('a reversal beside a prepaid amount', invoice, '{"paid_cents":0,"open_cents":6900}');
  -- A reduction down to nothing leaves the deposit to pay back.
  entry := pg_temp.pay(invoice, 'reduction', 11900);
  perform pg_temp.expect('a price reduced to nothing', invoice, '{"open_cents":0,"credit_cents":5000}');
  perform pg_temp.undo(entry);

  -- A correction counts its own prepaid amount; the version before keeps what was stated.
  perform pg_temp.decide(invoice, 'reopen');
  perform app_private.review_supplier_invoice('10650000-0000-4000-8000-000000000002', '10650000-0000-4000-8000-000000000010',
    invoice, 3, gen_random_uuid(), 'typed', pg_temp.values_of(102, 1, '{"prepaid_cents":4000}'));
  perform pg_temp.decide(invoice, 'approve');
  perform pg_temp.expect('a corrected prepaid amount', invoice, '{"prepaid_cents":4000,"open_cents":7900}');
  if (select array_agg(r.prepaid_cents order by r.version) from public.supplier_invoice_revisions r
      where r.supplier_invoice_id = invoice) is distinct from array[5000, 4000]::bigint[] then
    raise exception 'each version must keep its own prepaid amount';
  end if;
  perform pg_temp.refused('a prepaid amount in fractions', $q$select pg_temp.register(103, 1, '{"prepaid_cents":1.5}')$q$,
    'invalid_input');
  perform pg_temp.refused('a prepaid amount past the safe range', $q$select pg_temp.register(103, 1,
    '{"prepaid_cents":9007199254740992}')$q$, 'invalid_input');
  perform pg_temp.refused('a Skonto deadline that is no day', $q$select pg_temp.register(103, 1,
    '{"skonto_until":"infinity"}')$q$, 'invalid_input');

  -- The invoice that replaces a rejected one states the same deposit again, so it counts there and only there. When
  -- it also states money recorded on the rejected one, the office reverses that entry, and it counts once as well.
  entry := pg_temp.pay(invoice, 'payment', 1900);
  perform pg_temp.decide(invoice, 'reopen');
  perform pg_temp.decide(invoice, 'reject');
  perform pg_temp.expect('a rejected invoice with a prepaid amount', invoice, '{"prepaid_cents":0,"credit_cents":1900}');
  perform pg_temp.decide(pg_temp.register(103, 1, '{"prepaid_cents":5900}'), 'approve');
  perform pg_temp.undo(entry);
  perform pg_temp.expect_supplier('a deposit on the replacing invoice', 1,
    '{"open_cents":6000,"credit_cents":0,"owed_cents":6000,"claim_cents":0}');
end $$;

-- A disputed invoice stays disputed after a part payment; its amount is held and never due.
do $$
declare
  invoice constant uuid := pg_temp.register(104, 2);
  entry uuid;
begin
  perform pg_temp.decide(invoice, 'dispute');
  entry := pg_temp.pay(invoice, 'payment', 4000);
  perform pg_temp.expect('a part payment in dispute', invoice,
    '{"state":"disputed","paid_cents":4000,"open_cents":0,"held_cents":7900,"credit_cents":0,"days_overdue":0}');
  if not invoice = any(pg_temp.open_items(false, '2037-03-10')) or invoice = any(pg_temp.open_items(true, '2037-03-10')) then
    raise exception 'a held amount must be listed and never be overdue';
  end if;
  perform pg_temp.expect_supplier('a supplier in dispute', 2, '{"open_cents":0,"owed_cents":0,"held_cents":7900,"claim_cents":0}');
  -- Money too much in a dispute is held as well: nobody settled what is owed.
  perform pg_temp.pay(invoice, 'payment', 8000);
  perform pg_temp.expect('an overpayment in dispute', invoice, '{"credit_cents":0,"held_cents":0,"held_credit_cents":100}');
  perform pg_temp.pay(invoice, 'refund', 100);
  perform pg_temp.undo(entry);
  perform pg_temp.expect('a reversal in dispute', invoice, '{"state":"disputed","held_cents":4000}');
  perform pg_temp.decide(invoice, 'approve');
  perform pg_temp.expect('a settled dispute', invoice, '{"state":"approved","open_cents":4000,"held_cents":0,"days_overdue":28}');

  -- A rejected invoice owes nothing, so what was paid comes back, and only that.
  perform pg_temp.decide(invoice, 'reopen');
  perform pg_temp.undo((select f.id from public.invoice_payments f where f.supplier_invoice_id = invoice
    and f.kind = 'refund' and f.reverses_payment_id is null));
  perform pg_temp.decide(invoice, 'reject');
  perform pg_temp.expect('a rejected invoice that was paid', invoice,
    '{"state":"rejected","owed_cents":0,"open_cents":0,"credit_cents":8000}');
  perform pg_temp.expect_supplier('a supplier to claim from', 2, '{"owed_cents":0,"claim_cents":8000}');
  perform pg_temp.refused('a payment on a rejected invoice', format('select pg_temp.pay(%L, ''payment'', 1)', invoice),
    'payment_exceeds_claim');
  perform pg_temp.refused('Skonto on a rejected invoice', format('select pg_temp.pay(%L, ''skonto'', 1)', invoice),
    'supplier_invoice_not_payable');
  perform pg_temp.pay(invoice, 'refund', 8000);
  perform pg_temp.expect_supplier('a claim paid back', 2, null);
end $$;

-- A credit reduces what is owed to its supplier once it is approved. More credit than debt is a claim by name.
do $$
declare
  negative constant jsonb := '{"net_cents":-10000,"tax_cents":-1900,"gross_cents":-11900,"taxes":[{"tax_category":"S",
    "tax_rate_basis_points":1900,"net_cents":-10000,"tax_cents":-1900}]}';
  invoice constant uuid := pg_temp.register(105, 3, '{"net_cents":20000,"tax_cents":3800,"gross_cents":23800,
    "taxes":[{"tax_category":"S","tax_rate_basis_points":1900,"net_cents":20000,"tax_cents":3800}]}');
  note constant uuid := pg_temp.register(106, 3, '{"kind":"credit_note","due_date":null}');
  minus constant uuid := pg_temp.register(107, 3, negative);
  before constant jsonb := '{"open_cents":23800,"credit_cents":0,"owed_cents":23800,"claim_cents":0}';
begin
  perform pg_temp.decide(invoice, 'approve');
  perform pg_temp.expect('a credit note to check', note, '{"owed_cents":-11900,"credit_cents":0,"held_cents":0,"held_credit_cents":11900}');
  perform pg_temp.expect_supplier('a credit note to check reduces nothing', 3, before || '{"held_credit_cents":23800}');
  perform pg_temp.decide(note, 'dispute');
  perform pg_temp.expect_supplier('a disputed credit note reduces nothing', 3, before || '{"held_credit_cents":23800}');
  perform pg_temp.decide(note, 'approve');
  perform pg_temp.expect('an approved credit note', note, '{"open_cents":0,"credit_cents":11900,"held_credit_cents":0,"days_overdue":0}');
  perform pg_temp.expect_supplier('an approved credit note reduces what is owed', 3,
    '{"open_cents":23800,"credit_cents":11900,"owed_cents":11900,"claim_cents":0,"held_credit_cents":11900}');
  perform pg_temp.expect('the invoice beside it keeps its own amount', invoice, '{"open_cents":23800}');
  perform pg_temp.decide(minus, 'approve');
  perform pg_temp.expect('a negative invoice is a credit', minus, '{"owed_cents":-11900,"credit_cents":11900}');
  perform pg_temp.pay(invoice, 'payment', 10000);
  perform pg_temp.expect_supplier('more credit than debt', 3, '{"open_cents":13800,"credit_cents":23800,"owed_cents":0,"claim_cents":10000}');

  -- The supplier pays a credit note out, never more than it holds; Skonto taken back makes it smaller.
  perform pg_temp.refused('a payment on a credit note', format('select pg_temp.pay(%L, ''payment'', 1)', note), 'payment_exceeds_claim');
  perform pg_temp.pay(note, 'skonto', 238);
  perform pg_temp.refused('more than the credit note', format('select pg_temp.pay(%L, ''refund'', 11663)', note), 'refund_exceeds_credit');
  perform pg_temp.pay(note, 'refund', 11662);
  perform pg_temp.expect('a credit note paid out', note, '{"open_cents":0,"credit_cents":0}');
  -- A credit note already paid out by its own words holds only the rest.
  perform pg_temp.decide(pg_temp.register(108, 4, '{"kind":"credit_note","prepaid_cents":11000}'), 'approve');
  perform pg_temp.expect_supplier('a credit note partly paid out', 4, '{"credit_cents":900,"claim_cents":900}');
end $$;

-- Invoices that name no supplier can come from different companies, so none of them reduces another.
do $$
declare
  paid constant uuid := pg_temp.register(111, 5, '{"supplier_id":null}');
  returned constant uuid := pg_temp.register(112, 5, '{"supplier_id":null,"kind":"credit_note"}');
  found jsonb;
begin
  perform pg_temp.decide(paid, 'dispute');
  perform pg_temp.decide(returned, 'dispute');
  perform pg_temp.pay(paid, 'payment', 4000);
  perform pg_temp.pay(returned, 'refund', 3000);
  perform pg_temp.decide(paid, 'reject');
  perform pg_temp.decide(returned, 'reject');
  select to_jsonb(b) into found from app_private.list_supplier_balances('10650000-0000-4000-8000-000000000002',
    '10650000-0000-4000-8000-000000000010') b where b.supplier_id is null;
  if found @> '{"open_cents":3000,"credit_cents":4000,"owed_cents":3000,"claim_cents":4000}' is not true then
    raise exception 'invoices without a supplier must not reduce each other: %', found;
  end if;
end $$;

-- An invoice without a total is an unknown amount, not zero. Pages keep the order by due day, none twice.
do $$
declare
  office constant uuid := '10650000-0000-4000-8000-000000000002';
  org constant uuid := '10650000-0000-4000-8000-000000000010';
  unknown constant uuid := pg_temp.register(110, 5, '{"net_cents":null,"tax_cents":null,"gross_cents":null,"taxes":[],"due_date":null}');
  listed constant uuid[] := pg_temp.open_items(false, '2037-03-10');
  page uuid[];
  last_id uuid;
  pages uuid[] := '{}';
begin
  perform pg_temp.expect('an invoice without a total', unknown, '{"owed_cents":null,"open_cents":0,"credit_cents":0,"held_cents":null,"held_credit_cents":null}');
  perform pg_temp.expect_supplier('a supplier with an unknown amount', 5, '{"held_cents":0,"unknown_count":1}');
  perform pg_temp.decide(unknown, 'dispute');
  perform pg_temp.pay(unknown, 'payment', 100);
  perform pg_temp.refused('a refund of an unknown amount', format('select pg_temp.pay(%L, ''refund'', 1)', unknown), 'refund_exceeds_credit');
  if cardinality(listed) < 5 or listed[cardinality(listed)] is distinct from unknown then
    raise exception 'an invoice without a due day must come last: %', listed;
  end if;
  loop
    select array_agg(b.supplier_invoice_id) into page from app_private.list_open_payables(office, org, false, 2,
      case when last_id is not null then (pg_temp.balance(last_id) ->> 'due_date')::date end, last_id, '2037-03-10') b;
    exit when page is null;
    pages := pages || page;
    last_id := pages[cardinality(pages)];
  end loop;
  if pages is distinct from listed then
    raise exception 'pages lost, repeated or reordered an item: % for %', pages, listed;
  end if;
  perform pg_temp.refused('no page size', format('select app_private.list_open_payables(%L, %L, false, 0)', office, org), 'invalid_input');
  perform pg_temp.refused('a day without its row', format('select app_private.list_open_payables(%L, %L, false, 2, ''2037-01-01'')',
    office, org), 'invalid_input');
end $$;

-- `employee` and another organization reach nothing, also not past the functions.
do $$
declare
  org constant uuid := '10650000-0000-4000-8000-000000000010';
  other_org constant uuid := '10650000-0000-4000-8000-000000000011';
  other_admin constant uuid := '10650000-0000-4000-8000-000000000004';
  invoice constant uuid := (select f.supplier_invoice_id from public.invoice_payments f
    where f.organization_id = org and f.reverses_payment_id is null and not exists (select 1 from public.invoice_payments r
      where r.reverses_payment_id = f.id) order by f.recorded_at desc limit 1);
  entry constant uuid := (select f.id from public.invoice_payments f where f.supplier_invoice_id = invoice
    and f.reverses_payment_id is null and not exists (select 1 from public.invoice_payments r where r.reverses_payment_id = f.id) limit 1);
  direct constant text := 'insert into public.invoice_payments (organization_id, supplier_invoice_id, kind, amount_cents,
    payment_date, recorded_by, attempt_key) values (%L, %L, ''payment'', 1, ''2037-01-01'', %L, gen_random_uuid())';
  record_one constant text := 'select app_private.record_supplier_invoice_payment(%L, %L, %L, gen_random_uuid(), ''payment'', 1, ''2037-01-01'')';
  reverse_one constant text := 'select app_private.reverse_invoice_payment(%L, %L, %L, gen_random_uuid(), ''2037-01-01'', ''x'')';
  actor uuid;
begin
  foreach actor in array array['10650000-0000-4000-8000-000000000003'::uuid, other_admin] loop
    perform pg_temp.refused('payment', format(record_one, actor, org, invoice), 'not_authorized');
    perform pg_temp.refused('direct entry', format(direct, org, invoice, actor), 'not_authorized');
    perform pg_temp.refused('reversal', format(reverse_one, actor, org, entry), 'not_authorized');
    perform pg_temp.refused('detail', format('select app_private.get_supplier_invoice_payments(%L, %L, %L)', actor, org, invoice), 'not_authorized');
    perform pg_temp.refused('list', format('select app_private.list_open_payables(%L, %L)', actor, org), 'not_authorized');
    perform pg_temp.refused('balances', format('select app_private.list_supplier_balances(%L, %L)', actor, org), 'not_authorized');
  end loop;
  perform pg_temp.refused('foreign payment', format(record_one, other_admin, other_org, invoice), 'supplier_invoice_not_found');
  perform pg_temp.refused('foreign direct entry', format(direct, other_org, invoice, other_admin), 'supplier_invoice_not_found');
  perform pg_temp.refused('foreign reversal', format(reverse_one, other_admin, other_org, entry), 'payment_not_reversible');
  perform pg_temp.refused('foreign detail', format('select app_private.get_supplier_invoice_payments(%L, %L, %L)', other_admin,
    other_org, invoice), 'supplier_invoice_not_found');
  if exists (select 1 from app_private.list_open_payables(other_admin, other_org))
    or exists (select 1 from app_private.list_supplier_balances(other_admin, other_org)) then
    raise exception 'another organization sees what this one owes';
  end if;
  -- A direct reversal must repeat its entry: another amount or another invoice would change what is open.
  perform pg_temp.refused('a reversal of another amount', format('insert into public.invoice_payments (organization_id,
      supplier_invoice_id, kind, amount_cents, payment_date, note, reverses_payment_id, recorded_by, attempt_key)
    select organization_id, supplier_invoice_id, kind, amount_cents + 1, payment_date, ''x'', id, recorded_by, gen_random_uuid()
    from public.invoice_payments where id = %L', entry), 'payment_not_reversible');
  perform pg_temp.refused('a reversal on another invoice', format('insert into public.invoice_payments (organization_id,
      supplier_invoice_id, kind, amount_cents, payment_date, note, reverses_payment_id, recorded_by, attempt_key)
    select f.organization_id, other.id, f.kind, f.amount_cents, f.payment_date, ''x'', f.id, f.recorded_by, gen_random_uuid()
    from public.invoice_payments f join public.supplier_invoices other on other.organization_id = f.organization_id
      and other.id <> f.supplier_invoice_id where f.id = %L limit 1', entry), 'payment_not_reversible');
end $$;
reset role;

do $$
declare
  client text;
begin
  foreach client in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_proc where pronamespace in ('app_private'::regnamespace, 'public'::regnamespace)
        and proname in ('supplier_invoice_balances', 'check_supplier_invoice_payment', 'record_supplier_invoice_payment',
          'list_open_payables', 'list_supplier_balances', 'get_supplier_invoice_payments')
        and has_function_privilege(client, oid, 'EXECUTE')) then
      raise exception '% can reach what the company owes', client;
    end if;
  end loop;
end $$;

-- A read touches each invoice, version, entry and set-off a fixed number of times, never each pair of them. Counted with the
-- transaction's own row counters, for one organization with 40 invoices and then with 160.
set local session_replication_role = replica;
create function pg_temp.pile_up(first integer, last integer) returns void language sql as $$
  insert into public.supplier_invoices (id, organization_id, original_document_id, content_hash, state, version, created_by)
  select md5('volume' || n)::uuid, '10650000-0000-4000-8000-000000000012', gen_random_uuid(), repeat('a', 64), 'approved', 2,
    '10650000-0000-4000-8000-000000000001' from generate_series(first, last) n;
  insert into public.supplier_invoice_revisions (organization_id, supplier_invoice_id, version, value_source, kind,
    supplier_id, gross_cents, due_date, created_by)
  select '10650000-0000-4000-8000-000000000012', md5('volume' || n)::uuid, version, 'typed', 'invoice',
    '10650000-0000-4000-8000-000000000020', 1000, '2037-01-01', '10650000-0000-4000-8000-000000000001'
  from generate_series(first, last) n, generate_series(1, 2) version;
  insert into public.invoice_payments (organization_id, supplier_invoice_id, kind, amount_cents, payment_date, recorded_by, attempt_key)
  select '10650000-0000-4000-8000-000000000012', md5('volume' || n)::uuid, 'payment', 100, '2037-01-01',
    '10650000-0000-4000-8000-000000000001', gen_random_uuid() from generate_series(first, last) n, generate_series(1, 3);
  insert into public.supplier_credit_set_offs (organization_id, credit_note_id, supplier_invoice_id, amount_cents, recorded_by, attempt_key)
  select '10650000-0000-4000-8000-000000000012', gen_random_uuid(), md5('volume' || n)::uuid, 100,
    '10650000-0000-4000-8000-000000000001', gen_random_uuid() from generate_series(first, last) n;
$$;
create function pg_temp.touched() returns bigint language sql as $$
  select sum(pg_stat_get_xact_tuples_returned(c.oid) + coalesce((select sum(pg_stat_get_xact_tuples_returned(i.indexrelid))
    from pg_index i where i.indrelid = c.oid), 0))::bigint
  from pg_class c where c.oid in ('public.supplier_invoices'::regclass, 'public.supplier_invoice_revisions'::regclass,
    'public.invoice_payments'::regclass, 'public.supplier_credit_set_offs'::regclass);
$$;
-- The rows the list and the supplier balances touch, with their amounts held against `invoices`.
create function pg_temp.cost(invoices integer) returns bigint language plpgsql as $$
declare
  earlier constant bigint := pg_temp.touched();
begin
  if (select sum(b.open_cents) from app_private.list_open_payables('10650000-0000-4000-8000-000000000001',
      '10650000-0000-4000-8000-000000000012', false, 200) b) is distinct from invoices * 600::numeric
    or (select b.owed_cents from app_private.list_supplier_balances('10650000-0000-4000-8000-000000000001',
      '10650000-0000-4000-8000-000000000012') b) is distinct from invoices * 600::numeric then
    raise exception 'each of % invoices must leave 600 open', invoices;
  end if;
  return pg_temp.touched() - earlier;
end $$;
do $$
declare
  few bigint;
  many bigint;
begin
  perform set_config('enable_seqscan', 'off', true);
  perform pg_temp.pile_up(1, 40);
  few := pg_temp.cost(40);
  perform pg_temp.pile_up(41, 160);
  many := pg_temp.cost(160);
  if few < 40 * 6 then raise exception 'the counters must see every invoice, version, entry and set-off: %', few; end if;
  if many > few * 5 then
    raise exception 'four times the invoices must cost about four times the rows, not sixteen: % after %', many, few;
  end if;
end $$;
set local session_replication_role = origin;

-- A deleted organization leaves no entry behind.
set constraints all immediate;
delete from public.organizations where id = '10650000-0000-4000-8000-000000000010';
do $$
begin
  if exists (select 1 from public.invoice_payments where organization_id = '10650000-0000-4000-8000-000000000010') then
    raise exception 'a deleted organization left its payments to suppliers';
  end if;
end $$;
rollback;
