-- A supplier's credit note is assigned to the credit the office expects (werk-flow/werkflow-planning#1333): approved,
-- settled and set off in one call or not at all, which one to propose on either side, and the invoices that still wait.
-- Two sessions at once are in supplier_invoice_comparison_concurrency.sql.
begin;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('13334000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'assignment-' || n || '@example.test', '', now(), '{}',
  '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()
from generate_series(1, 4) n;
insert into public.organizations (id, name, admin_id, unique_code) values
  ('13334000-0000-4000-8000-000000000010', 'Heizung Nord', '13334000-0000-4000-8000-000000000001', 'ZUORDNEA'),
  ('13334000-0000-4000-8000-000000000011', 'Heizung Süd', '13334000-0000-4000-8000-000000000004', 'ZUORDNEB');
insert into public.organization_members (organization_id, user_id, role) values
  ('13334000-0000-4000-8000-000000000010', '13334000-0000-4000-8000-000000000002', 'buero'),
  ('13334000-0000-4000-8000-000000000010', '13334000-0000-4000-8000-000000000003', 'employee');
insert into public.inventory_suppliers (id, organization_id, name)
select ('13334000-0000-4000-8000-00000000002' || n)::uuid, '13334000-0000-4000-8000-000000000010', 'Rohrhandel ' || n
from generate_series(0, 6) n;
insert into public.documents (id, organization_id, storage_path, original_file_name, display_name, category,
  mime_type, size_bytes, uploaded_by)
select ('13334000-0000-4000-8000-000000000' || n)::uuid, '13334000-0000-4000-8000-000000000010',
  '13334000-0000-4000-8000-000000000010/' || n, 'beleg.pdf', 'Beleg ' || n, 'invoice', 'application/pdf', 10,
  '13334000-0000-4000-8000-000000000002'
from generate_series(101, 150) n;
create temporary sequence next_document start 101;

create function pg_temp.refused(label text, statement text, expected text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    if sqlerrm is distinct from expected then
      raise exception '% raised % (%) instead of %', label, sqlerrm, sqlstate, expected;
    end if;
    return;
  end;
  raise exception '% succeeded', label;
end $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Europe/Berlin')::date $$;
-- A document over `net` and 19 % VAT, to check; `supplier` is the last digit of the supplier's id.
create function pg_temp.registered(kind text, net bigint, supplier integer default 0, changed jsonb default '{}')
returns uuid language sql as $$
  select public.register_supplier_invoice('13334000-0000-4000-8000-000000000002', '13334000-0000-4000-8000-000000000010',
    gen_random_uuid(), ('13334000-0000-4000-8000-000000000' || document.n)::uuid,
    '13334000-0000-4000-8000-000000000010/' || document.n, encode(sha256(document.n::text::bytea), 'hex'), 'typed',
    jsonb_build_object('kind', kind, 'supplier_id', '13334000-0000-4000-8000-00000000002' || supplier,
      'invoice_number', 'R-' || document.n, 'issue_date', pg_temp.today(), 'due_date', '2037-02-10', 'net_cents', net,
      'tax_cents', round(net * 0.19), 'gross_cents', net + round(net * 0.19), 'taxes', jsonb_build_array(
        jsonb_build_object('tax_category', 'S', 'tax_rate_basis_points', 1900, 'net_cents', net,
          'tax_cents', round(net * 0.19)))) || changed)
  from (select nextval('pg_temp.next_document') as n) document;
$$;
create function pg_temp.decide(invoice uuid, decision text) returns void language sql as $$
  select app_private.decide_supplier_invoice('13334000-0000-4000-8000-000000000002',
    '13334000-0000-4000-8000-000000000010', invoice, (select version from public.supplier_invoices where id = invoice),
    gen_random_uuid(), decision, 'Prüfung');
$$;
create function pg_temp.approved(kind text, net bigint, supplier integer default 0, changed jsonb default '{}')
returns uuid language plpgsql as $$
declare
  invoice constant uuid := pg_temp.registered(kind, net, supplier, changed);
begin
  perform pg_temp.decide(invoice, 'approve');
  return invoice;
end $$;
create function pg_temp.expect_credit(invoice uuid, gross bigint) returns uuid language sql as $$
  select app_private.expect_supplier_credit('13334000-0000-4000-8000-000000000002', '13334000-0000-4000-8000-000000000010',
    gen_random_uuid(), invoice, 2, gross, 'Menge zu hoch');
$$;
-- `covered` and `set_off` are what the caller saw would be settled and set off: all that is open, unless it says otherwise.
create function pg_temp.assign(note uuid, version integer, credit uuid, open bigint, approve boolean default true,
  key uuid default gen_random_uuid(), covered bigint default null, set_off bigint default null) returns uuid language sql as $$
  select app_private.assign_supplier_credit_note('13334000-0000-4000-8000-000000000002',
    '13334000-0000-4000-8000-000000000010', key, note, version, credit, open, coalesce(covered, open),
    coalesce(set_off, open), approve);
$$;
create function pg_temp.for_note(note uuid) returns jsonb language sql as $$
  select app_private.get_expected_credits_for_note('13334000-0000-4000-8000-000000000002',
    '13334000-0000-4000-8000-000000000010', note);
$$;
create function pg_temp.for_credit(credit uuid) returns jsonb language sql as $$
  select app_private.get_credit_notes_for_expected_credit('13334000-0000-4000-8000-000000000002',
    '13334000-0000-4000-8000-000000000010', credit);
$$;
-- State, what is open or left, and what is set off of a document, then how many payment entries it has.
create function pg_temp.standing(document uuid) returns text language sql as $$
  select concat_ws(' ', d ->> 'state', d ->> 'open_cents', d ->> 'credit_cents', d ->> 'set_off_cents',
    jsonb_array_length(d -> 'facts'))
  from app_private.get_supplier_invoice_payments('13334000-0000-4000-8000-000000000002',
    '13334000-0000-4000-8000-000000000010', document) d;
$$;
create function pg_temp.expect(label text, actual text, expected text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then raise exception '%: % instead of %', label, actual, expected; end if;
end $$;
-- Everything a call can write. A refused one leaves it as it was.
create function pg_temp.written() returns text language sql as $$
  select concat_ws(' ', (select string_agg(i.state || i.version, ',' order by i.id) from public.supplier_invoices i
      where i.organization_id = '13334000-0000-4000-8000-000000000010'),
    (select count(*) from public.supplier_invoice_events e where e.organization_id = '13334000-0000-4000-8000-000000000010'),
    (select count(*) from public.supplier_expected_credit_entries e
      where e.organization_id = '13334000-0000-4000-8000-000000000010'),
    (select count(*) from public.supplier_credit_set_offs e where e.organization_id = '13334000-0000-4000-8000-000000000010'));
$$;
-- Assigns the note, and holds what was announced for the two against what the call then did.
create function pg_temp.assign_as_announced(note uuid, credit uuid, approve boolean default true) returns uuid
language plpgsql as $$
declare
  announced constant jsonb := (select e from jsonb_array_elements(pg_temp.for_note(note) -> 'expected_credits') e
    where e ->> 'id' = credit::text);
  earlier constant integer := (select count(*) from public.supplier_credit_set_offs s where s.credit_note_id = note);
  entry uuid;
begin
  entry := pg_temp.assign(note, (select version from public.supplier_invoices where id = note), credit,
    (announced ->> 'open_cents')::bigint, approve, covered => (announced ->> 'covered_cents')::bigint,
    set_off => (announced ->> 'set_off_cents')::bigint);
  if (select e.amount_cents from public.supplier_expected_credit_entries e where e.id = entry)
      is distinct from (announced ->> 'covered_cents')::bigint
    or coalesce((select sum(s.amount_cents) from (select * from public.supplier_credit_set_offs s
        where s.credit_note_id = note order by s.recorded_at offset earlier) s), 0)
      is distinct from (announced ->> 'set_off_cents')::numeric then
    raise exception 'the call must do what the reader announced: %', announced;
  end if;
  return entry;
end $$;
-- What the accountant's next batch of this month would book.
create function pg_temp.batch() returns jsonb language sql as $$
  select app_private.preview_accounting_export('13334000-0000-4000-8000-000000000002',
    '13334000-0000-4000-8000-000000000010', date_trunc('month', pg_temp.today())::date,
    (date_trunc('month', pg_temp.today()) + interval '1 month - 1 day')::date) -> 'documents';
$$;
create function pg_temp.page(state text default 'credit_expected', search text default '') returns jsonb language sql as $$
  select public.list_supplier_invoice_page('13334000-0000-4000-8000-000000000002',
    '13334000-0000-4000-8000-000000000010', state, search);
$$;
grant usage on sequence pg_temp.next_document to service_role;
grant execute on all functions in schema pg_temp to service_role;
set local role service_role;

-- The drawing's case: 1,487.50 invoiced, 146.37 expected, and the credit note arrives.
do $$
declare
  invoice constant uuid := pg_temp.approved('invoice', 125000);
  credit constant uuid := pg_temp.expect_credit(invoice, 14637);
  note constant uuid := pg_temp.registered('credit_note', 12300);
  key constant uuid := gen_random_uuid();
  entry uuid;
  later_note uuid;
  later_credit uuid;
  written text;
  batch jsonb;
begin
  perform public.save_accounting_mapping('13334000-0000-4000-8000-000000000002', '13334000-0000-4000-8000-000000000010',
    0, gen_random_uuid(), jsonb_build_object('chart', 'SKR03', 'adviser_number', 1234567, 'client_number', 42,
      'account_length', 4, 'fiscal_year_start_month', 1, 'reversal_style', 'general_reversal',
      'supplier_invoices_from', pg_temp.today() - 60, 'supplier_payments_from', pg_temp.today() - 60),
    '[{"purpose":"expense","tax_category":"S","tax_rate_basis_points":1900,"account_number":"3200","tax_key":"9"},
      {"purpose":"money","account_number":"1200"}]');
  if (pg_temp.for_note(note) #- '{expected_credits,0,recorded_at}') is distinct from jsonb_build_object(
      'unassigned_cents', 14637, 'credit_cents', 14637, 'expected_credits', jsonb_build_array(jsonb_build_object('id', credit,
        'supplier_invoice_id', invoice, 'invoice_number', 'R-101', 'reason', 'Menge zu hoch', 'open_cents', 14637,
        'covered_cents', 14637, 'set_off_cents', 14637, 'invoice_open_cents', 148750))) then
    raise exception 'an unchecked credit note must name the credit it fits: %', pg_temp.for_note(note);
  end if;

  entry := pg_temp.assign(note, 1, credit, 14637, key => key);
  written := pg_temp.written();
  perform pg_temp.expect('one call approves, settles and sets off', written, 'approved2,approved2 4 1 1');
  perform pg_temp.expect('the invoice owes the rest, without a payment', pg_temp.standing(invoice), 'approved 134113 0 14637 0');
  perform pg_temp.expect('the credit note is used, without a payment', pg_temp.standing(note), 'approved 0 0 14637 0');
  if pg_temp.assign(note, 1, credit, 14637, key => key) is distinct from entry or pg_temp.written() is distinct from written then
    raise exception 'a repeated assignment must answer the first one and write nothing';
  end if;
  perform pg_temp.refused('a repeat with another open amount', format('select pg_temp.assign(%L, 1, %L, 1, key => %L)', note,
    credit, key), 'attempt_changed');
  perform pg_temp.refused('a repeat with another set-off', format('select pg_temp.assign(%L, 1, %L, 14637, key => %L,
    set_off => 1)', note, credit, key), 'attempt_changed');
  perform pg_temp.refused('a repeat with another settlement', format('select pg_temp.assign(%L, 1, %L, 14637, key => %L,
    covered => 1)', note, credit, key), 'attempt_changed');
  perform pg_temp.refused('a repeat without the approval', format('select pg_temp.assign(%L, 1, %L, 14637, false, %L)', note,
    credit, key), 'attempt_changed');

  -- Nothing but the approval reaches the accountant: a note approved before is assigned without a trace in the batch.
  later_credit := pg_temp.expect_credit(invoice, 5950);
  later_note := pg_temp.approved('credit_note', 5000);
  batch := pg_temp.batch();
  if jsonb_array_length(batch) is distinct from 3 then raise exception 'the batch must hold three documents: %', batch; end if;
  perform pg_temp.assign_as_announced(later_note, later_credit, false);
  perform pg_temp.expect('the second set-off', pg_temp.standing(invoice), 'approved 128163 0 20587 0');
  if pg_temp.batch() is distinct from batch then
    raise exception 'an assignment must not change the accounting export';
  end if;
  if exists (select 1 from public.invoice_payments where organization_id = '13334000-0000-4000-8000-000000000010') then
    raise exception 'an assignment must record no payment';
  end if;
end $$;

-- One note of 200.00 for the credits of two invoices: each call sets off what it settles and no more.
do $$
declare
  first constant uuid := pg_temp.approved('invoice', 125000, 1);
  second constant uuid := pg_temp.approved('invoice', 100000, 1);
  first_credit constant uuid := pg_temp.expect_credit(first, 14637);
  second_credit constant uuid := pg_temp.expect_credit(second, 5363);
  note constant uuid := pg_temp.registered('credit_note', 20000, 1,
    '{"tax_cents":0,"gross_cents":20000,"taxes":[{"tax_category":"O","net_cents":20000,"tax_cents":0}]}');
begin
  perform pg_temp.assign_as_announced(note, first_credit);
  perform pg_temp.expect('the rest of the note stays a credit', pg_temp.standing(note), 'approved 0 5363 14637 0');
  perform pg_temp.assign_as_announced(note, second_credit, false);
  perform pg_temp.expect('the first invoice', pg_temp.standing(first), 'approved 134113 0 14637 0');
  perform pg_temp.expect('the second invoice', pg_temp.standing(second), 'approved 113637 0 5363 0');
  perform pg_temp.expect('the note is used by both', pg_temp.standing(note), 'approved 0 0 20000 0');
end $$;

-- What is set off ends at what the invoice still owes and at what the credit note still has.
do $$
declare
  office constant uuid := '13334000-0000-4000-8000-000000000002';
  org constant uuid := '13334000-0000-4000-8000-000000000010';
  invoice uuid := pg_temp.approved('invoice', 10000, 2);
  credit uuid := pg_temp.expect_credit(invoice, 5950);
  note uuid := pg_temp.registered('credit_note', 5000, 2);
begin
  perform app_private.record_supplier_invoice_payment(office, org, invoice, gen_random_uuid(), 'payment', 10000, pg_temp.today());
  perform pg_temp.assign_as_announced(note, credit);
  perform pg_temp.expect('an invoice paid in part', pg_temp.standing(invoice), 'approved 0 0 1900 1');
  perform pg_temp.expect('the rest beyond the open amount', pg_temp.standing(note), 'approved 0 4050 1900 0');

  invoice := pg_temp.approved('invoice', 10000, 2);
  credit := pg_temp.expect_credit(invoice, 5950);
  note := pg_temp.registered('credit_note', 5000, 2);
  perform app_private.record_supplier_invoice_payment(office, org, invoice, gen_random_uuid(), 'payment', 11900, pg_temp.today());
  -- The card still says that 59.50 are set off, from before the payment.
  perform pg_temp.refused('a set-off nobody saw', format('select pg_temp.assign(%L, 1, %L, 5950)', note, credit),
    'open_amount_changed');
  perform pg_temp.expect('the note is not approved by it', pg_temp.standing(note), 'to_check 0 0 0 0');
  perform pg_temp.assign_as_announced(note, credit);
  perform pg_temp.expect('a paid invoice is not set off', pg_temp.standing(invoice), 'approved 0 0 0 1');
  perform pg_temp.expect('its credit note keeps the credit', pg_temp.standing(note), 'approved 0 5950 0 0');

  -- The supplier paid 40.00 of the note back before anybody assigned it.
  invoice := pg_temp.approved('invoice', 10000, 2);
  credit := pg_temp.expect_credit(invoice, 7000);
  note := pg_temp.approved('credit_note', 5000, 2);
  perform app_private.record_supplier_invoice_payment(office, org, note, gen_random_uuid(), 'refund', 4000, pg_temp.today());
  perform pg_temp.assign_as_announced(note, credit, false);
  perform pg_temp.expect('a note paid back in part', pg_temp.standing(invoice), 'approved 9950 0 1950 0');
  perform pg_temp.expect('a smaller note leaves the rest expected', (select b.received_cents || ' ' || b.open_cents
    from app_private.expected_supplier_credit_balances(org, invoice) b), '5950 1050');

  -- Another assignment takes 11.90 of the note after the card was shown: the set-off stays 19.00, the settlement not.
  invoice := pg_temp.approved('invoice', 10000, 2);
  credit := pg_temp.expect_credit(invoice, 5950);
  note := pg_temp.approved('credit_note', 5000, 2);
  perform app_private.record_supplier_invoice_payment(office, org, invoice, gen_random_uuid(), 'payment', 10000, pg_temp.today());
  perform pg_temp.assign_as_announced(note, pg_temp.expect_credit(pg_temp.approved('invoice', 10000, 2), 1190), false);
  perform pg_temp.refused('a settlement nobody saw', format('select pg_temp.assign(%L, 2, %L, 5950, false, set_off => 1900)',
    note, credit), 'open_amount_changed');
  perform pg_temp.assign_as_announced(note, credit, false);
  perform pg_temp.expect('the settlement that was announced', (select b.received_cents || ' ' || b.open_cents
    from app_private.expected_supplier_credit_balances(org, invoice) b), '4760 1190');
end $$;

-- Each refusal leaves everything as it was: also the credit note, which is approved first.
do $$
declare
  office constant uuid := '13334000-0000-4000-8000-000000000002';
  org constant uuid := '13334000-0000-4000-8000-000000000010';
  foreign_org constant uuid := '13334000-0000-4000-8000-000000000011';
  foreign_admin constant uuid := '13334000-0000-4000-8000-000000000004';
  invoice constant uuid := pg_temp.approved('invoice', 10000, 3);
  credit constant uuid := pg_temp.expect_credit(invoice, 5950);
  note constant uuid := pg_temp.registered('credit_note', 5000, 3);
  other_supplier constant uuid := pg_temp.registered('credit_note', 5000, 4);
  no_credit constant uuid := pg_temp.registered('invoice', 3000, 3);
  wrong_sum constant uuid := pg_temp.registered('credit_note', 5000, 3, '{"gross_cents":5951}');
  used constant uuid := pg_temp.approved('credit_note', 1000, 3);
  call constant text := 'select app_private.%I(%L, %L, gen_random_uuid(), %L, 1, %L, 5950, 5950, 5950, true)';
  written text;
  entry_point text;
begin
  perform pg_temp.assign(used, 2, pg_temp.expect_credit(invoice, 1190), 1190, false);
  written := pg_temp.written();
  perform pg_temp.refused('an open amount nobody saw', format('select pg_temp.assign(%L, 1, %L, 5949)', note, credit),
    'expected_credit_changed');
  perform pg_temp.refused('another supplier', format('select pg_temp.assign(%L, 1, %L, 5950)', other_supplier, credit),
    'supplier_mismatch');
  perform pg_temp.refused('an invoice as a credit note', format('select pg_temp.assign(%L, 1, %L, 5950)', no_credit, credit),
    'not_a_credit_note');
  perform pg_temp.refused('amounts that do not add up', format('select pg_temp.assign(%L, 1, %L, 5950)', wrong_sum, credit),
    'amounts_do_not_add_up');
  perform pg_temp.refused('an older version', format('select pg_temp.assign(%L, 2, %L, 5950)', note, credit), 'stale_version');
  perform pg_temp.refused('a note nobody approved', format('select pg_temp.assign(%L, 1, %L, 5950, false)', note, credit),
    'credit_note_not_approved');
  perform pg_temp.refused('a second approval', format('select pg_temp.assign(%L, 2, %L, 5950)', used, credit),
    'decision_not_allowed');
  perform pg_temp.refused('a used note', format('select pg_temp.assign(%L, 2, %L, 5950, false)', used, credit),
    'credit_note_used_up');
  perform pg_temp.refused('no expected credit', format('select pg_temp.assign(%L, 1, %L, 5950)', note, gen_random_uuid()),
    'expected_credit_not_found');
  perform pg_temp.refused('no credit note', format('select pg_temp.assign(%L, 1, %L, 5950)', gen_random_uuid(), credit),
    'supplier_invoice_not_found');
  foreach entry_point in array array['assign_supplier_credit_note', 'write_supplier_credit_assignment'] loop
    perform pg_temp.refused('an employee', format(call, entry_point, '13334000-0000-4000-8000-000000000003', org, note, credit),
      'not_authorized');
    perform pg_temp.refused('a foreign member', format(call, entry_point, foreign_admin, org, note, credit), 'not_authorized');
    perform pg_temp.refused('foreign documents', format(call, entry_point, foreign_admin, foreign_org, note, credit),
      'expected_credit_not_found');
  end loop;
  perform pg_temp.expect('a refused call writes nothing', pg_temp.written(), written);

  foreach entry_point in array array['get_expected_credits_for_note', 'get_credit_notes_for_expected_credit'] loop
    perform pg_temp.refused('an employee''s ' || entry_point, format('select app_private.%I(%L, %L, %L)', entry_point,
      '13334000-0000-4000-8000-000000000003', org, note), 'not_authorized');
    perform pg_temp.refused('a foreign member''s ' || entry_point, format('select app_private.%I(%L, %L, %L)', entry_point,
      foreign_admin, org, note), 'not_authorized');
  end loop;
  perform pg_temp.refused('a foreign credit note', format('select app_private.get_expected_credits_for_note(%L, %L, %L)',
    foreign_admin, foreign_org, note), 'supplier_invoice_not_found');
  perform pg_temp.refused('a foreign expected credit', format(
    'select app_private.get_credit_notes_for_expected_credit(%L, %L, %L)', foreign_admin, foreign_org, credit),
    'expected_credit_not_found');
  perform pg_temp.refused('an employee''s list', format('select public.list_supplier_invoice_page(%L, %L, ''credit_expected'')',
    '13334000-0000-4000-8000-000000000003', org), 'not_authorized');
  perform pg_temp.refused('a foreign member''s list', format('select public.list_supplier_invoice_page(%L, %L,
    ''credit_expected'')', foreign_admin, org), 'not_authorized');
  if public.list_supplier_invoice_page(foreign_admin, foreign_org, 'credit_expected') -> 'credit_expected_count'
    is distinct from '0'::jsonb then
    raise exception 'another organization''s expected credits must not be counted';
  end if;
end $$;

-- Which to propose first: the same amount, else the oldest. Only what is open and of the same supplier.
do $$
declare
  org constant uuid := '13334000-0000-4000-8000-000000000010';
  invoice constant uuid := pg_temp.approved('invoice', 100000, 5);
  oldest constant uuid := pg_temp.expect_credit(invoice, 1000);
  given_up constant uuid := pg_temp.expect_credit(invoice, 1190);
  same constant uuid := pg_temp.expect_credit(invoice, 2380);
  same_later constant uuid := pg_temp.expect_credit(invoice, 2380);
  other_supplier constant uuid := pg_temp.expect_credit(pg_temp.approved('invoice', 10000, 6), 2380);
  note_later constant uuid := pg_temp.approved('credit_note', 500, 5, jsonb_build_object('issue_date', pg_temp.today() - 1));
  note_older constant uuid := pg_temp.approved('credit_note', 700, 5, jsonb_build_object('issue_date', pg_temp.today() - 9));
  note_same constant uuid := pg_temp.approved('credit_note', 2000, 5);
  negative constant uuid := pg_temp.approved('invoice', -300, 5, jsonb_build_object('issue_date', pg_temp.today() - 5));
  unchecked constant uuid := pg_temp.registered('credit_note', 1000, 5);
  answer jsonb;
begin
  perform app_private.settle_expected_supplier_credit('13334000-0000-4000-8000-000000000002', org, gen_random_uuid(), given_up,
    'given_up', 1190, p_reason => 'Kulanz');
  answer := pg_temp.for_note(note_same);
  if jsonb_path_query_array(answer, '$.expected_credits[*].id') is distinct from jsonb_build_array(same, same_later, oldest) then
    raise exception 'the same amount comes first, then the oldest: %', answer;
  end if;
  answer := pg_temp.for_credit(same);
  if jsonb_path_query_array(answer, '$[*].id') is distinct from jsonb_build_array(note_same, note_older, negative, note_later) then
    raise exception 'an approved note of the same amount comes first, then the oldest: %', answer;
  end if;
  if answer -> 1 is distinct from jsonb_build_object('id', note_older, 'version', 2, 'invoice_number', (
      select r.invoice_number from public.supplier_invoice_revisions r where r.supplier_invoice_id = note_older),
      'issue_date', pg_temp.today() - 9, 'gross_cents', 833, 'unassigned_cents', 833, 'credit_cents', 833,
      'covered_cents', 833, 'set_off_cents', 833) then
    raise exception 'a credit note must say what of it is left and what it would do: %', answer -> 1;
  end if;

  -- A note with a rest is offered with that rest, a used one no more, and one set off before still settles.
  perform pg_temp.assign_as_announced(note_same, oldest, false);
  perform pg_temp.expect('the rest of a note', (select n ->> 'unassigned_cents' from jsonb_array_elements(pg_temp.for_credit(same)) n
    where n ->> 'id' = note_same::text), '1380');
  perform pg_temp.assign_as_announced(note_same, same, false);
  perform app_private.set_off_supplier_credit('13334000-0000-4000-8000-000000000002', org, gen_random_uuid(), note_older,
    invoice, 833);
  answer := pg_temp.for_credit(same_later);
  if jsonb_path_query_array(answer, '$[*].id') is distinct from jsonb_build_array(note_older, negative, note_later)
    or answer -> 0 @> '{"unassigned_cents":833,"credit_cents":0,"covered_cents":833,"set_off_cents":0}' is not true then
    raise exception 'a note set off before still settles, a used one does not: %', answer;
  end if;
  perform pg_temp.assign_as_announced(note_older, same_later, false);
  perform pg_temp.expect('a note is not set off twice', (select sum(s.amount_cents)::text from public.supplier_credit_set_offs s
    where s.credit_note_id = note_older), '833');
  if pg_temp.for_credit(given_up) is distinct from '[]'::jsonb then
    raise exception 'a credit nobody expects any more needs no credit note';
  end if;
  if pg_temp.for_note(note_same) is distinct from '{"unassigned_cents":0,"credit_cents":0,"expected_credits":[]}'::jsonb
    or pg_temp.for_note(invoice) is distinct from '{"unassigned_cents":null,"credit_cents":null,"expected_credits":[]}'::jsonb then
    raise exception 'a used note fits nothing, and an invoice is no credit: % %', pg_temp.for_note(note_same), pg_temp.for_note(invoice);
  end if;
  perform pg_temp.decide(unchecked, 'reject');
  if pg_temp.for_note(unchecked) -> 'expected_credits' is distinct from '[]'::jsonb then
    raise exception 'a rejected credit note must fit nothing';
  end if;
end $$;

-- The list's state: every invoice with an open expected credit once, until the last one is settled.
do $$
declare
  waiting constant uuid[] := array(select distinct b.supplier_invoice_id
    from app_private.expected_supplier_credit_balances('13334000-0000-4000-8000-000000000010') b where b.open_cents > 0);
  invoice constant uuid := pg_temp.approved('invoice', 77700, 0);
  credits constant uuid[] := array[pg_temp.expect_credit(invoice, 119), pg_temp.expect_credit(invoice, 238)];
  listed jsonb := pg_temp.page();
begin
  if (select array_agg((r ->> 'id')::uuid order by r ->> 'id') from jsonb_array_elements(listed -> 'rows') r)
      is distinct from (select array_agg(id order by id::text) from unnest(waiting || invoice) id)
    or (listed -> 'total', listed -> 'credit_expected_count')
      is distinct from (to_jsonb(cardinality(waiting) + 1), to_jsonb(cardinality(waiting) + 1)) then
    raise exception 'an invoice with two open credits must be listed once, beside the others: %', listed;
  end if;
  listed := pg_temp.page('to_check', 'nichts davon');
  if listed -> 'total' is distinct from '0'::jsonb
    or listed -> 'credit_expected_count' is distinct from to_jsonb(cardinality(waiting) + 1) then
    raise exception 'the count must stand beside every state and search: %', listed;
  end if;
  perform pg_temp.assign_as_announced(pg_temp.registered('credit_note', 300), credits[2]);
  if pg_temp.page() -> 'credit_expected_count' is distinct from to_jsonb(cardinality(waiting) + 1) then
    raise exception 'an invoice with one of two credits open must stay';
  end if;
  perform pg_temp.assign_as_announced(pg_temp.registered('credit_note', 100), credits[1]);
  listed := pg_temp.page();
  if listed -> 'credit_expected_count' is distinct from to_jsonb(cardinality(waiting))
    or listed @> jsonb_build_object('rows', jsonb_build_array(jsonb_build_object('id', invoice))) then
    raise exception 'an invoice whose credits are settled must leave the state: %', listed;
  end if;
end $$;
reset role;

-- No client role executes any of it.
do $$
begin
  if exists (select 1 from pg_proc p, unnest(array['anon', 'authenticated']) client
    where p.pronamespace in ('app_private'::regnamespace, 'public'::regnamespace)
      and p.proname in ('link_supplier_invoice_order', 'assign_supplier_credit_note',
      'write_supplier_credit_assignment', 'supplier_credit_fits', 'get_expected_credits_for_note',
      'get_credit_notes_for_expected_credit', 'get_supplier_invoice_comparison', 'list_orders_for_supplier_invoice')
      and has_function_privilege(client, p.oid, 'execute')) then
    raise exception 'a client role can execute a function of the assignment';
  end if;
end $$;

set constraints all immediate;
rollback;
