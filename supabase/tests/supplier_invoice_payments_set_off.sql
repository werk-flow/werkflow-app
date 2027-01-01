-- A supplier's credit note is set off against an open invoice (werk-flow/werkflow-planning#1333): both lose the same
-- amount, no payment is recorded, the accountant's batch stays the same, and it is taken back on both at once. Two
-- sessions at once are in open_items_concurrency.sql.
begin;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('13331000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'set-off-' || n || '@example.test', '', now(), '{}',
  '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()
from generate_series(1, 4) n;
insert into public.organizations (id, name, admin_id, unique_code) values
  ('13331000-0000-4000-8000-000000000010', 'Heizung Nord', '13331000-0000-4000-8000-000000000001', 'VERRECHA'),
  ('13331000-0000-4000-8000-000000000011', 'Heizung Süd', '13331000-0000-4000-8000-000000000004', 'VERRECHB');
insert into public.organization_members (organization_id, user_id, role) values
  ('13331000-0000-4000-8000-000000000010', '13331000-0000-4000-8000-000000000002', 'buero'),
  ('13331000-0000-4000-8000-000000000010', '13331000-0000-4000-8000-000000000003', 'employee');
insert into public.inventory_suppliers (id, organization_id, name) values
  ('13331000-0000-4000-8000-000000000020', '13331000-0000-4000-8000-000000000010', 'Rohrhandel Muster'),
  ('13331000-0000-4000-8000-000000000021', '13331000-0000-4000-8000-000000000010', 'Kältehandel Muster');
insert into public.documents (id, organization_id, storage_path, original_file_name, display_name, category,
  mime_type, size_bytes, uploaded_by)
select ('13331000-0000-4000-8000-000000000' || n)::uuid, '13331000-0000-4000-8000-000000000010',
  '13331000-0000-4000-8000-000000000010/' || n, 'beleg.pdf', 'Beleg ' || n, 'invoice', 'application/pdf', 10,
  '13331000-0000-4000-8000-000000000002'
from generate_series(101, 110) n;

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
create function pg_temp.decide(invoice uuid, decision text) returns void language sql as $$
  select public.decide_supplier_invoice('13331000-0000-4000-8000-000000000002',
    '13331000-0000-4000-8000-000000000010', invoice, (select version from public.supplier_invoices where id = invoice),
    gen_random_uuid(), decision, 'Prüfung');
$$;
-- An approved document over `net` and 19 % VAT; `supplier` is the last digit of the supplier's id.
create function pg_temp.approved(n integer, kind text, net bigint, supplier integer default 0) returns uuid
language plpgsql as $$
declare
  invoice uuid;
begin
  invoice := public.register_supplier_invoice('13331000-0000-4000-8000-000000000002',
    '13331000-0000-4000-8000-000000000010', gen_random_uuid(), ('13331000-0000-4000-8000-000000000' || n)::uuid,
    '13331000-0000-4000-8000-000000000010/' || n, encode(sha256(n::text::bytea), 'hex'), 'typed',
    jsonb_build_object('kind', kind, 'supplier_id', '13331000-0000-4000-8000-00000000002' || supplier,
      'invoice_number', 'R-' || n, 'issue_date', pg_temp.today(), 'due_date', '2037-02-10', 'net_cents', net,
      'tax_cents', net * 19 / 100, 'gross_cents', net * 119 / 100, 'taxes', jsonb_build_array(jsonb_build_object(
        'tax_category', 'S', 'tax_rate_basis_points', 1900, 'net_cents', net, 'tax_cents', net * 19 / 100))));
  perform pg_temp.decide(invoice, 'approve');
  return invoice;
end $$;
create function pg_temp.set_off(credit uuid, invoice uuid, cents bigint, key uuid default gen_random_uuid())
returns uuid language sql as $$
  select public.set_off_supplier_credit('13331000-0000-4000-8000-000000000002',
    '13331000-0000-4000-8000-000000000010', key, credit, invoice, cents);
$$;
-- As the office's page sends it, with the credit and the open amount it showed.
create function pg_temp.set_off_shown(credit uuid, invoice uuid, cents bigint, shown_credit bigint, shown_open bigint,
  key uuid default gen_random_uuid())
returns uuid language sql as $$
  select public.set_off_shown_supplier_credit('13331000-0000-4000-8000-000000000002',
    '13331000-0000-4000-8000-000000000010', key, credit, invoice, cents, shown_credit, shown_open);
$$;
create function pg_temp.take_back(entry uuid, key uuid default gen_random_uuid()) returns uuid language sql as $$
  select app_private.reverse_supplier_credit_set_off('13331000-0000-4000-8000-000000000002',
    '13331000-0000-4000-8000-000000000010', key, entry, 'Falsche Rechnung');
$$;
create function pg_temp.detail(invoice uuid) returns jsonb language sql as $$
  select public.get_supplier_invoice_payments('13331000-0000-4000-8000-000000000002',
    '13331000-0000-4000-8000-000000000010', invoice);
$$;
create function pg_temp.expect(label text, actual jsonb, expected jsonb) returns void language plpgsql as $$
begin
  if actual @> expected is not true then raise exception '%: expected %, found %', label, expected, actual; end if;
end $$;
-- What the accountant's next batch of this month would book.
create function pg_temp.batch() returns jsonb language sql as $$
  select nullif(public.preview_accounting_export(
    '13331000-0000-4000-8000-000000000002', '13331000-0000-4000-8000-000000000010',
    date_trunc('month', pg_temp.today())::date,
    (date_trunc('month', pg_temp.today()) + interval '1 month - 1 day')::date) -> 'documents', '[]');
$$;
create function pg_temp.supplier_balance() returns jsonb language sql as $$
  select to_jsonb(b) from app_private.list_supplier_balances('13331000-0000-4000-8000-000000000002',
    '13331000-0000-4000-8000-000000000010') b where b.supplier_id = '13331000-0000-4000-8000-000000000020';
$$;
grant execute on all functions in schema pg_temp to service_role;
set local role service_role;

do $$
declare
  office constant uuid := '13331000-0000-4000-8000-000000000002';
  org constant uuid := '13331000-0000-4000-8000-000000000010';
  foreign_org constant uuid := '13331000-0000-4000-8000-000000000011';
  foreign_admin constant uuid := '13331000-0000-4000-8000-000000000004';
  key constant uuid := gen_random_uuid();
  back_key constant uuid := gen_random_uuid();
  -- 119.00 and 238.00 owed, 47.60 and 59.50 of credit, and an invoice of 11.90 from another supplier.
  invoice constant uuid := pg_temp.approved(101, 'invoice', 10000);
  larger constant uuid := pg_temp.approved(102, 'invoice', 20000);
  credit constant uuid := pg_temp.approved(103, 'credit_note', 4000);
  -- An invoice with a negative total is a credit too.
  negative constant uuid := pg_temp.approved(104, 'invoice', -5000);
  other_supplier constant uuid := pg_temp.approved(105, 'invoice', 1000, 1);
  overpaid constant uuid := pg_temp.approved(106, 'invoice', 1000);
  batch jsonb;
  balance jsonb;
  entry uuid;
  reversal uuid;
  reduction uuid;
  paid bigint;
begin
  perform public.save_accounting_mapping(office, org, 0, gen_random_uuid(), jsonb_build_object('chart', 'SKR03',
      'adviser_number', 1234567, 'client_number', 42, 'account_length', 4, 'fiscal_year_start_month', 1,
      'reversal_style', 'general_reversal', 'supplier_invoices_from', pg_temp.today() - 60,
      'supplier_payments_from', pg_temp.today() - 60),
    '[{"purpose":"expense","tax_category":"S","tax_rate_basis_points":1900,"account_number":"3200","tax_key":"9"},
      {"purpose":"money","account_number":"1200"}]');
  perform public.record_supplier_invoice_payment(office, org, overpaid, gen_random_uuid(), 'payment', 1500,
    pg_temp.today());
  batch := pg_temp.batch();
  balance := pg_temp.supplier_balance();
  select count(*) into paid from public.invoice_payments where organization_id = org;
  if batch is null or paid is distinct from 1 then raise exception 'the batch must hold the documents: %', batch; end if;

  perform pg_temp.refused('more than the credit', format('select pg_temp.set_off(%L, %L, 4761)', credit, invoice),
    'set_off_exceeds_open');
  perform pg_temp.refused('no amount', format('select pg_temp.set_off(%L, %L, null)', credit, invoice), 'invalid_input');
  perform pg_temp.refused('an amount below one cent', format('select pg_temp.set_off(%L, %L, 0)', credit, invoice),
    'invalid_input');
  perform pg_temp.refused('another supplier', format('select pg_temp.set_off(%L, %L, 1)', credit, other_supplier),
    'supplier_mismatch');
  perform pg_temp.refused('swapped documents', format('select pg_temp.set_off(%L, %L, 1)', invoice, credit),
    'not_a_credit_note');
  perform pg_temp.refused('two credits', format('select pg_temp.set_off(%L, %L, 1)', credit, negative),
    'supplier_invoice_is_credit_note');
  perform pg_temp.refused('the credit of an overpaid invoice', format('select pg_temp.set_off(%L, %L, 1)', overpaid, invoice),
    'not_a_credit_note');
  perform pg_temp.refused('an unknown document', format('select pg_temp.set_off(%L, %L, 1)', gen_random_uuid(), invoice),
    'supplier_invoice_not_found');

  entry := pg_temp.set_off(credit, invoice, 4760, key);
  if pg_temp.set_off(credit, invoice, 4760, key) is distinct from entry then
    raise exception 'a retried set-off must answer the first entry';
  end if;
  perform pg_temp.refused('a retry with other cents', format('select pg_temp.set_off(%L, %L, 4759, %L)', credit, invoice, key),
    'attempt_changed');
  perform pg_temp.refused('a refund after an unanswered set-off', format($q$select public.record_supplier_invoice_payment(
    %L, %L, %L, %L, 'refund', 1, '2037-01-20')$q$, office, org, credit, key), 'attempt_changed');
  if jsonb_array_length(pg_temp.detail(credit) -> 'set_offs') is distinct from 1 then
    raise exception 'a changed retry must leave only the original set-off';
  end if;
  perform pg_temp.expect('the credit note is used up', pg_temp.detail(credit),
    '{"open_cents":0,"credit_cents":0,"set_off_cents":4760,"facts":[]}');
  perform pg_temp.expect('the invoice owes that much less', pg_temp.detail(invoice),
    '{"open_cents":7140,"credit_cents":0,"set_off_cents":4760,"facts":[]}');
  perform pg_temp.expect('the invoice names the credit note', pg_temp.detail(invoice) -> 'set_offs' -> 0,
    jsonb_build_object('id', entry, 'amount_cents', 4760, 'reverses_id', null, 'other_document_id', credit,
      'other_document_number', 'R-103', 'other_document_kind', 'credit_note', 'recorded_by_name', 'Erika Musterfrau'));
  perform pg_temp.expect('the credit note names the invoice', pg_temp.detail(credit) -> 'set_offs' -> 0,
    jsonb_build_object('id', entry, 'other_document_id', invoice, 'other_document_number', 'R-101'));
  perform pg_temp.refused('a used up credit note', format('select pg_temp.set_off(%L, %L, 1)', credit, larger),
    'set_off_exceeds_open');
  perform pg_temp.refused('a refund of a used up credit note', format($q$select public.record_supplier_invoice_payment(
    %L, %L, %L, gen_random_uuid(), 'refund', 1, %L)$q$, office, org, credit, pg_temp.today()), 'refund_exceeds_credit');
  -- What the supplier is owed after its credits stays; only the two amounts it is made of are smaller.
  perform pg_temp.expect('the supplier''s balance', pg_temp.supplier_balance(), balance || jsonb_build_object(
    'open_cents', (balance ->> 'open_cents')::bigint - 4760, 'credit_cents', (balance ->> 'credit_cents')::bigint - 4760));

  -- A reduction of a used up credit note leaves an amount to pay on it, and nothing to set off.
  reduction := public.record_supplier_invoice_payment(office, org, credit, gen_random_uuid(), 'reduction', 100,
    pg_temp.today(), 'Kulanz');
  perform pg_temp.expect('a used up credit note offers no set-off', public.list_open_item_page(office, org, 'supplier',
    false, 'R-103') #> '{rows,0}', '{"open_cents":100,"credit_cents":0,"set_off_invoice_count":0}');
  perform public.reverse_invoice_payment(office, org, reduction, gen_random_uuid(), pg_temp.today(), 'Irrtum');

  -- Neither document leaves its approval while the set-off stands.
  perform pg_temp.refused('reopening the invoice', format('select pg_temp.decide(%L, ''reopen'')', invoice),
    'supplier_invoice_set_off');
  perform pg_temp.refused('reopening the credit note', format('select pg_temp.decide(%L, ''reopen'')', credit),
    'supplier_invoice_set_off');

  -- The negative invoice pays the rest of the invoice down to zero.
  perform pg_temp.set_off(negative, invoice, 5950);
  perform public.record_supplier_invoice_payment(office, org, invoice, gen_random_uuid(), 'reduction', 1190,
    pg_temp.today(), 'Kulanz');
  perform pg_temp.expect('two credits and a reduction close the invoice', pg_temp.detail(invoice),
    '{"open_cents":0,"credit_cents":0,"set_off_cents":10710}');
  perform public.reverse_invoice_payment(office, org, (pg_temp.detail(invoice) #>> '{facts,0,id}')::uuid,
    gen_random_uuid(), pg_temp.today(), 'Irrtum');
  if (select count(*) from public.invoice_payments where organization_id = org and kind in ('payment', 'refund'))
    is distinct from paid then
    raise exception 'a set-off must record no payment';
  end if;

  perform pg_temp.refused('taking back without a reason', format($q$select app_private.reverse_supplier_credit_set_off(
    %L, %L, gen_random_uuid(), %L, ' ')$q$, office, org, entry), 'reason_required');
  reversal := pg_temp.take_back(entry, back_key);
  if pg_temp.take_back(entry, back_key) is distinct from reversal then
    raise exception 'a retried way back must answer the first entry';
  end if;
  perform pg_temp.refused('taking back twice', format('select pg_temp.take_back(%L)', entry), 'set_off_not_found');
  perform pg_temp.refused('taking back the way back', format('select pg_temp.take_back(%L)', reversal), 'set_off_not_found');
  perform pg_temp.expect('the credit is back', pg_temp.detail(credit), '{"credit_cents":4760,"set_off_cents":0}');
  perform pg_temp.expect('the invoice is open again', pg_temp.detail(invoice), '{"open_cents":5950,"set_off_cents":5950}');
  perform pg_temp.expect('the way back keeps its reason and author', pg_temp.detail(credit) -> 'set_offs' -> 1,
    jsonb_build_object('id', reversal, 'reverses_id', entry, 'reason', 'Falsche Rechnung',
      'recorded_by_name', 'Erika Musterfrau'));
  perform pg_temp.decide(credit, 'reopen');
  perform pg_temp.refused('a credit note to check', format('select pg_temp.set_off(%L, %L, 1)', credit, larger),
    'credit_note_not_approved');
  perform pg_temp.decide(credit, 'approve');
  perform pg_temp.decide(larger, 'reopen');
  perform pg_temp.refused('an invoice to check', format('select pg_temp.set_off(%L, %L, 1)', credit, larger),
    'supplier_invoice_not_approved');
  perform pg_temp.decide(larger, 'approve');

  -- Each entry point refuses who may not, and another organization's document.
  perform pg_temp.refused('an employee''s set-off', format($q$select public.set_off_supplier_credit(
    '13331000-0000-4000-8000-000000000003', %L, gen_random_uuid(), %L, %L, 1)$q$, org, credit, invoice), 'not_authorized');
  perform pg_temp.refused('an employee''s step', format($q$select app_private.write_supplier_credit_set_off(
    '13331000-0000-4000-8000-000000000003', %L, gen_random_uuid(), %L, %L, 1)$q$, org, credit, invoice), 'not_authorized');
  perform pg_temp.refused('an employee''s way back', format($q$select app_private.reverse_supplier_credit_set_off(
    '13331000-0000-4000-8000-000000000003', %L, gen_random_uuid(), %L, 'x')$q$, org, entry), 'not_authorized');
  perform pg_temp.refused('a foreign member', format($q$select public.set_off_supplier_credit(
    %L, %L, gen_random_uuid(), %L, %L, 1)$q$, foreign_admin, org, credit, invoice), 'not_authorized');
  perform pg_temp.refused('foreign documents', format($q$select public.set_off_supplier_credit(
    %L, %L, gen_random_uuid(), %L, %L, 1)$q$, foreign_admin, foreign_org, credit, invoice), 'supplier_invoice_not_found');
  perform pg_temp.refused('a foreign set-off', format($q$select app_private.reverse_supplier_credit_set_off(
    %L, %L, gen_random_uuid(), %L, 'x')$q$, foreign_admin, foreign_org, entry), 'set_off_not_found');
end $$;

-- The batch over the period: with a set-off that stands, byte for byte what it was without one.
do $$
declare
  office constant uuid := '13331000-0000-4000-8000-000000000002';
  org constant uuid := '13331000-0000-4000-8000-000000000010';
  invoice constant uuid := pg_temp.approved(107, 'invoice', 3000);
  credit constant uuid := pg_temp.approved(108, 'credit_note', 3000);
  before constant jsonb := pg_temp.batch();
  entry uuid;
begin
  entry := pg_temp.set_off(credit, invoice, 3570);
  if (pg_temp.detail(invoice) -> 'open_cents', pg_temp.detail(credit) -> 'credit_cents')
    is distinct from ('0'::jsonb, '0'::jsonb) then
    raise exception 'a full set-off must close both documents';
  end if;
  if before is null or pg_temp.batch() is distinct from before then
    raise exception 'a set-off must not change the accounting export';
  end if;
  perform pg_temp.take_back(entry);
  if pg_temp.batch() is distinct from before then
    raise exception 'a set-off taken back must not change the accounting export';
  end if;
end $$;

-- The office's set-off counts only while both amounts are still the ones its page showed (werk-flow/werkflow-planning#1589).
do $$
declare
  office constant uuid := '13331000-0000-4000-8000-000000000002';
  org constant uuid := '13331000-0000-4000-8000-000000000010';
  foreign_org constant uuid := '13331000-0000-4000-8000-000000000011';
  foreign_admin constant uuid := '13331000-0000-4000-8000-000000000004';
  key constant uuid := gen_random_uuid();
  -- 119.00 owed and 47.60 of credit.
  invoice constant uuid := pg_temp.approved(109, 'invoice', 10000);
  credit constant uuid := pg_temp.approved(110, 'credit_note', 4000);
  shown text;
  entry uuid;
begin
  foreach shown in array array['4761, 11900', '4759, 11900', '-4760, 11900', 'null, 11900', '4760, 11901', '4760, 11899',
    '4760, null'] loop
    perform pg_temp.refused('a page that shows ' || shown, format('select pg_temp.set_off_shown(%L, %L, 1000, %s)', credit,
      invoice, shown), 'open_amount_changed');
  end loop;
  -- A document to check again still holds its amount, so its page is not outdated: the refusal names the state.
  perform pg_temp.decide(credit, 'reopen');
  perform pg_temp.refused('a credit note to check', format('select pg_temp.set_off_shown(%L, %L, 1000, 4760, 11900)', credit,
    invoice), 'credit_note_not_approved');
  perform pg_temp.decide(credit, 'approve');
  perform pg_temp.decide(invoice, 'reopen');
  perform pg_temp.refused('an invoice to check', format('select pg_temp.set_off_shown(%L, %L, 1000, 4760, 11900)', credit,
    invoice), 'supplier_invoice_not_approved');
  perform pg_temp.decide(invoice, 'approve');
  perform pg_temp.refused('more than the credit', format('select pg_temp.set_off_shown(%L, %L, 4761, 4760, 11900)', credit,
    invoice), 'set_off_exceeds_open');
  perform pg_temp.refused('no amount', format('select pg_temp.set_off_shown(%L, %L, null, 4760, 11900)', credit, invoice),
    'invalid_input');

  entry := pg_temp.set_off_shown(credit, invoice, 1000, 4760, 11900, key);
  perform pg_temp.refused('a second set-off from the same page', format(
    'select pg_temp.set_off_shown(%L, %L, 1000, 4760, 11900)', credit, invoice), 'open_amount_changed');
  perform pg_temp.set_off_shown(credit, invoice, 1000, 3760, 10900);
  -- The answer to the first was lost: both amounts moved since, and the repeat still answers the saved entry.
  if pg_temp.set_off_shown(credit, invoice, 1000, 4760, 11900, key) is distinct from entry then
    raise exception 'a repeat must answer the saved set-off whatever is open by then';
  end if;
  perform pg_temp.refused('a repeat with other cents', format('select pg_temp.set_off_shown(%L, %L, 999, 2760, 9900, %L)',
    credit, invoice, key), 'attempt_changed');
  perform pg_temp.expect('two set-offs on the credit', pg_temp.detail(credit), '{"credit_cents":2760,"set_off_cents":2000}');
  perform pg_temp.expect('two set-offs on the invoice', pg_temp.detail(invoice), '{"open_cents":9900,"set_off_cents":2000}');

  perform pg_temp.refused('an employee', format($q$select public.set_off_shown_supplier_credit(
    '13331000-0000-4000-8000-000000000003', %L, gen_random_uuid(), %L, %L, 1, 2760, 9900)$q$, org, credit, invoice),
    'not_authorized');
  perform pg_temp.refused('a foreign member', format($q$select public.set_off_shown_supplier_credit(
    %L, %L, gen_random_uuid(), %L, %L, 1, 2760, 9900)$q$, foreign_admin, org, credit, invoice), 'not_authorized');
  perform pg_temp.refused('foreign documents', format($q$select public.set_off_shown_supplier_credit(
    %L, %L, gen_random_uuid(), %L, %L, 1, 2760, 9900)$q$, foreign_admin, foreign_org, credit, invoice),
    'supplier_invoice_not_found');
  perform pg_temp.refused('an unknown credit note', format('select pg_temp.set_off_shown(%L, %L, 1, 2760, 9900)',
    gen_random_uuid(), invoice), 'supplier_invoice_not_found');
end $$;

-- An entry is never edited or deleted, and no client reaches the table or a function.
reset role;
do $$
declare
  change text;
  client text;
begin
  foreach change in array array['update public.supplier_credit_set_offs set amount_cents = 1',
    'delete from public.supplier_credit_set_offs'] loop
    change := change || ' where organization_id = ''13331000-0000-4000-8000-000000000010''';
    perform pg_temp.refused('the owner''s ' || change, change, 'event_ledger_history_immutable');
    set local role service_role;
    perform pg_temp.refused('the server''s ' || change, change, '42501');
    reset role;
  end loop;
  foreach client in array array['anon', 'authenticated'] loop
    if has_table_privilege(client, 'public.supplier_credit_set_offs', 'SELECT, INSERT, UPDATE, DELETE')
      or exists (select 1 from pg_proc where pronamespace in ('app_private'::regnamespace, 'public'::regnamespace)
        and proname in ('set_off_supplier_credit', 'set_off_shown_supplier_credit', 'reverse_supplier_credit_set_off', 'write_supplier_credit_set_off')
        and has_function_privilege(client, oid, 'EXECUTE')) then
      raise exception '% can reach the set-offs', client;
    end if;
  end loop;
  if has_table_privilege('service_role', 'public.supplier_credit_set_offs', 'INSERT, UPDATE, DELETE') then
    raise exception 'the server role must write a set-off only through its function';
  end if;
end $$;
set constraints all immediate;
delete from public.organizations where id = '13331000-0000-4000-8000-000000000010';
do $$
begin
  if exists (select 1 from public.supplier_credit_set_offs where organization_id = '13331000-0000-4000-8000-000000000010') then
    raise exception 'a deleted organization left its set-offs';
  end if;
end $$;
rollback;
