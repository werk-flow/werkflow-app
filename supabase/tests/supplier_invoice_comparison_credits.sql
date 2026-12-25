-- The credits the office expects for a supplier invoice (werk-flow/werkflow-planning#1066): open until an
-- approved credit note arrives or the office gives them up, and what is open computed from the entries.
begin;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('10661000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'credit-' || n || '@example.test', '', now(), '{}',
  '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()
from generate_series(1, 4) n;
insert into public.organizations (id, name, admin_id, unique_code) values
  ('10661000-0000-4000-8000-000000000010', 'Heizung Nord', '10661000-0000-4000-8000-000000000001', 'GUTSCHRA'),
  ('10661000-0000-4000-8000-000000000011', 'Heizung Süd', '10661000-0000-4000-8000-000000000004', 'GUTSCHRB');
insert into public.organization_members (organization_id, user_id, role) values
  ('10661000-0000-4000-8000-000000000010', '10661000-0000-4000-8000-000000000002', 'buero'),
  ('10661000-0000-4000-8000-000000000010', '10661000-0000-4000-8000-000000000003', 'employee');
insert into public.inventory_suppliers (id, organization_id, name) values
  ('10661000-0000-4000-8000-000000000020', '10661000-0000-4000-8000-000000000010', 'Rohrhandel Muster'),
  ('10661000-0000-4000-8000-000000000021', '10661000-0000-4000-8000-000000000010', 'Fliesenhandel Beispiel');
insert into public.documents (id, organization_id, storage_path, original_file_name, display_name, category,
  mime_type, size_bytes, uploaded_by)
select ('10661000-0000-4000-8000-000000000' || n)::uuid, '10661000-0000-4000-8000-000000000010',
  '10661000-0000-4000-8000-000000000010/' || n || '/beleg.pdf', 'beleg.pdf', 'Beleg ' || n, 'invoice',
  'application/pdf', 10, '10661000-0000-4000-8000-000000000002'
from generate_series(101, 140) n;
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
create function pg_temp.stated(kind text, gross bigint, number text, supplier text default '20') returns jsonb language sql as $$
  select jsonb_build_object('kind', kind, 'supplier_id', '10661000-0000-4000-8000-0000000000' || supplier,
    'invoice_number', number, 'net_cents', gross, 'tax_cents', 0, 'gross_cents', gross,
    'taxes', jsonb_build_array(jsonb_build_object('tax_category', 'O', 'net_cents', gross, 'tax_cents', 0)));
$$;
-- The schema of the registration is about to change, so the search path finds it.
create function pg_temp.registered(kind text, gross bigint, supplier text default '20') returns uuid language sql
set search_path = app_private, public, pg_temp as $$
  select register_supplier_invoice('10661000-0000-4000-8000-000000000002', '10661000-0000-4000-8000-000000000010',
    gen_random_uuid(), ('10661000-0000-4000-8000-000000000' || document.n)::uuid,
    '10661000-0000-4000-8000-000000000010/' || document.n || '/beleg.pdf',
    encode(sha256(document.n::text::bytea), 'hex'), 'typed', pg_temp.stated(kind, gross, 'R ' || document.n, supplier))
  from (select nextval('pg_temp.next_document') as n) document;
$$;
create function pg_temp.decide(invoice uuid, version integer, decision text) returns integer language sql as $$
  select app_private.decide_supplier_invoice('10661000-0000-4000-8000-000000000001',
    '10661000-0000-4000-8000-000000000010', invoice, version, gen_random_uuid(), decision, 'Grund');
$$;
-- Registered and approved, so at version 2.
create function pg_temp.approved(kind text, gross bigint, supplier text default '20') returns uuid language plpgsql as $$
declare
  invoice constant uuid := pg_temp.registered(kind, gross, supplier);
begin
  perform pg_temp.decide(invoice, 1, 'approve');
  return invoice;
end $$;
create function pg_temp.expect_credit(invoice uuid, gross bigint, version integer default 2, approve boolean default false,
  reason text default 'Preis zu hoch', key uuid default gen_random_uuid()) returns uuid language sql as $$
  select app_private.expect_supplier_credit('10661000-0000-4000-8000-000000000002',
    '10661000-0000-4000-8000-000000000010', key, invoice, version, gross, reason, approve);
$$;
create function pg_temp.settle(credit uuid, open bigint, note uuid, version integer default 2,
  key uuid default gen_random_uuid()) returns uuid language sql as $$
  select app_private.settle_expected_supplier_credit('10661000-0000-4000-8000-000000000002',
    '10661000-0000-4000-8000-000000000010', key, credit, 'received', open, note, version);
$$;
create function pg_temp.give_up(credit uuid, open bigint, reason text default 'Kulanz') returns uuid language sql as $$
  select app_private.settle_expected_supplier_credit('10661000-0000-4000-8000-000000000002',
    '10661000-0000-4000-8000-000000000010', gen_random_uuid(), credit, 'given_up', open, p_reason => reason);
$$;
create function pg_temp.take_back(entry uuid, reason text default 'Irrtum') returns uuid language sql as $$
  select app_private.reverse_expected_supplier_credit_entry('10661000-0000-4000-8000-000000000002',
    '10661000-0000-4000-8000-000000000010', gen_random_uuid(), entry, reason);
$$;
-- Received, given up and open of one expected credit.
create function pg_temp.expect(label text, credit uuid, expected text) returns void language plpgsql as $$
declare
  seen constant text := (select concat_ws(' ', b.received_cents, b.given_up_cents, b.open_cents)
    from app_private.expected_supplier_credit_balances('10661000-0000-4000-8000-000000000010') b
    where b.expected_credit_id = credit);
begin
  if seen is distinct from expected then raise exception '%: % instead of %', label, seen, expected; end if;
end $$;
grant usage on sequence pg_temp.next_document to service_role;
grant execute on all functions in schema pg_temp to service_role;
set local role service_role;

-- Expecting: only for an approved invoice, or together with its approval, and never more than it bills.
do $$
declare
  invoice uuid := pg_temp.registered('invoice', 1000);
  key constant uuid := gen_random_uuid();
  credit uuid;
begin
  perform pg_temp.refused('a credit for an unchecked invoice', format('select pg_temp.expect_credit(%L, 100, 1)', invoice),
    'supplier_invoice_not_approved');
  perform pg_temp.refused('approval with too large a credit', format('select pg_temp.expect_credit(%L, 1001, 1, true)', invoice),
    'credit_exceeds_invoice');
  if (select state || version from public.supplier_invoices where id = invoice) is distinct from 'to_check1' then
    raise exception 'a refused credit must not leave its invoice approved';
  end if;
  credit := pg_temp.expect_credit(invoice, 400, 1, true, key => key);
  if pg_temp.expect_credit(invoice, 400, 1, true, key => key) is distinct from credit
    or (select state || version from public.supplier_invoices where id = invoice) is distinct from 'approved2' then
    raise exception 'a retried approval with a credit must answer the first one';
  end if;
  perform pg_temp.refused('a retry with another amount', format('select pg_temp.expect_credit(%L, 401, 1, true, key => %L)',
    invoice, key), 'attempt_changed');
  perform pg_temp.expect('a new expected credit', credit, '0 0 400');
  perform pg_temp.expect_credit(invoice, 600);
  perform pg_temp.refused('more than the invoice bills', format('select pg_temp.expect_credit(%L, 1)', invoice),
    'credit_exceeds_invoice');
  perform pg_temp.give_up(credit, 400);
  perform pg_temp.expect_credit(invoice, 400);

  invoice := pg_temp.approved('invoice', 1000);
  perform pg_temp.refused('no reason', format('select pg_temp.expect_credit(%L, 1, reason => '' '')', invoice), 'reason_required');
  perform pg_temp.refused('no amount', format('select pg_temp.expect_credit(%L, 0)', invoice), 'invalid_input');
  perform pg_temp.refused('a null amount', format('select pg_temp.expect_credit(%L, null)', invoice), 'invalid_input');
  perform pg_temp.refused('an older version', format('select pg_temp.expect_credit(%L, 1, 1)', invoice), 'stale_version');
  perform pg_temp.refused('a credit for a credit note', format('select pg_temp.expect_credit(%L, 1)',
    pg_temp.approved('credit_note', 1000)), 'credit_exceeds_invoice');
  perform pg_temp.refused('a credit for a disputed invoice', format('select pg_temp.expect_credit(%L, 1)', (
    select i from (select pg_temp.registered('invoice', 1000) as i) r where pg_temp.decide(i, 1, 'dispute') = 2)),
    'supplier_invoice_not_approved');
end $$;

-- Settling: an approved credit note settles once, and one in any other state settles nothing.
do $$
declare
  invoice constant uuid := pg_temp.approved('invoice', 1000);
  credit constant uuid := pg_temp.expect_credit(invoice, 300);
  second constant uuid := pg_temp.expect_credit(invoice, 500);
  note constant uuid := pg_temp.registered('credit_note', 300);
  key constant uuid := gen_random_uuid();
  entry uuid;
begin
  perform pg_temp.refused('a credit note nobody checked', format('select pg_temp.settle(%L, 300, %L, 1)', credit, note),
    'credit_note_not_approved');
  perform pg_temp.decide(note, 1, 'dispute');
  perform pg_temp.refused('a disputed credit note', format('select pg_temp.settle(%L, 300, %L, 2)', credit, note),
    'credit_note_not_approved');
  perform pg_temp.decide(note, 2, 'reject');
  perform pg_temp.refused('a rejected credit note', format('select pg_temp.settle(%L, 300, %L, 3)', credit, note),
    'credit_note_not_approved');
  perform pg_temp.expect('a credit whose note is rejected', credit, '0 0 300');
  perform pg_temp.decide(note, 3, 'reopen');
  perform pg_temp.decide(note, 4, 'approve');
  perform pg_temp.refused('a credit note at an older version', format('select pg_temp.settle(%L, 300, %L, 4)', credit, note),
    'stale_version');
  perform pg_temp.refused('an open amount nobody saw', format('select pg_temp.settle(%L, 299, %L, 5)', credit, note),
    'expected_credit_changed');
  entry := pg_temp.settle(credit, 300, note, 5, key);
  if pg_temp.settle(credit, 300, note, 5, key) is distinct from entry then
    raise exception 'a retried settlement must answer the first one';
  end if;
  perform pg_temp.refused('a retry with another credit', format('select pg_temp.settle(%L, 300, %L, 5, %L)', second, note, key),
    'attempt_changed');
  perform pg_temp.expect('a settled credit', credit, '300 0 0');
  perform pg_temp.refused('a settled credit again', format('select pg_temp.settle(%L, 0, %L, 5)', credit, note),
    'expected_credit_not_open');
  perform pg_temp.refused('a used credit note', format('select pg_temp.settle(%L, 500, %L, 5)', second, note),
    'credit_note_used_up');
  if (select array_agg(e.kind || e.amount_cents) from public.supplier_expected_credit_entries e
      where e.expected_credit_id in (credit, second)) is distinct from array['received300'] then
    raise exception 'a credit note must settle an expected credit once';
  end if;

  -- The credit note and the invoice keep their values while they belong together.
  perform pg_temp.refused('a used credit note reopened', format('select pg_temp.decide(%L, 5, ''reopen'')', note),
    'credit_note_in_use');
  perform pg_temp.refused('an invoice with a credit reopened', format('select pg_temp.decide(%L, 2, ''reopen'')', invoice),
    'credit_still_expected');
  perform pg_temp.give_up(second, 500);
  perform pg_temp.refused('an invoice with a received credit reopened', format('select pg_temp.decide(%L, 2, ''reopen'')',
    invoice), 'credit_still_expected');
  perform pg_temp.refused('taken back without a reason', format('select pg_temp.take_back(%L, '' '')', entry), 'reason_required');
  perform pg_temp.take_back(entry);
  perform pg_temp.expect('a settlement taken back', credit, '0 0 300');
  perform pg_temp.refused('taken back twice', format('select pg_temp.take_back(%L)', entry), 'entry_not_found');
  perform pg_temp.refused('taking back what took back', format('select pg_temp.take_back(%L)', (
    select e.id from public.supplier_expected_credit_entries e where e.reverses_id = entry)), 'entry_not_found');
  perform pg_temp.decide(note, 5, 'reopen');
end $$;

-- Amounts: a smaller note leaves the rest open, a larger one serves several credits, and only a credit counts.
do $$
declare
  org constant uuid := '10661000-0000-4000-8000-000000000010';
  first constant uuid := pg_temp.approved('invoice', 1000);
  credit constant uuid := pg_temp.expect_credit(first, 700);
  other_credit constant uuid := pg_temp.expect_credit(pg_temp.approved('invoice', 1000), 200);
  small constant uuid := pg_temp.approved('credit_note', 250);
  -- An invoice with a negative total is a credit too.
  negative constant uuid := pg_temp.approved('invoice', -500);
begin
  perform pg_temp.refused('an invoice as a credit note', format('select pg_temp.settle(%L, 700, %L)', credit,
    pg_temp.approved('invoice', 700)), 'not_a_credit_note');
  perform pg_temp.refused('a credit note the company owes', format('select pg_temp.settle(%L, 700, %L)', credit,
    pg_temp.approved('credit_note', -700)), 'not_a_credit_note');
  perform pg_temp.refused('another supplier''s credit note', format('select pg_temp.settle(%L, 700, %L)', credit,
    pg_temp.approved('credit_note', 700, '21')), 'supplier_mismatch');
  perform pg_temp.settle(credit, 700, small);
  perform pg_temp.expect('a credit note below the expected amount', credit, '250 0 450');
  perform pg_temp.settle(credit, 450, negative);
  perform pg_temp.expect('two credit notes for one credit', credit, '700 0 0');
  perform pg_temp.settle(other_credit, 200, negative);
  perform pg_temp.expect('what the second note had left', other_credit, '50 0 150');
  if (select l.supplier_id || ' ' || l.open_cents || ' ' || (l.credit_note_ids = array[negative])
      from app_private.list_expected_supplier_credits('10661000-0000-4000-8000-000000000001', org) l
      where l.expected_credit_id = other_credit)
      is distinct from '10661000-0000-4000-8000-000000000020 150 true'
    or exists (select 1 from app_private.list_expected_supplier_credits('10661000-0000-4000-8000-000000000001', org) l
      where l.expected_credit_id = credit or l.open_cents = 0)
    or not exists (select 1 from app_private.list_expected_supplier_credits('10661000-0000-4000-8000-000000000001', org,
      first) l where l.expected_credit_id = credit and l.reason = 'Preis zu hoch' and cardinality(l.credit_note_ids) = 2) then
    raise exception 'the list must hold every open credit, and every credit of a named invoice';
  end if;
end $$;

-- Giving up closes a credit with a reason. Taking that back needs an approved invoice that still bills as much.
do $$
declare
  org constant uuid := '10661000-0000-4000-8000-000000000010';
  invoice constant uuid := pg_temp.approved('invoice', 1000);
  credit constant uuid := pg_temp.expect_credit(invoice, 800);
  entry uuid;
begin
  perform pg_temp.refused('giving up without a reason', format('select pg_temp.give_up(%L, 800, null)', credit), 'reason_required');
  perform pg_temp.refused('giving up another amount', format('select pg_temp.give_up(%L, 100)', credit), 'expected_credit_changed');
  perform pg_temp.refused('an unknown kind', format($q$select app_private.settle_expected_supplier_credit(
    '10661000-0000-4000-8000-000000000002', %L, gen_random_uuid(), %L, 'paid', 800, p_reason => 'x')$q$, org, credit),
    'invalid_input');
  perform pg_temp.refused('no credit', format('select pg_temp.give_up(%L, 800)', gen_random_uuid()), 'expected_credit_not_found');
  entry := pg_temp.give_up(credit, 800);
  perform pg_temp.expect('a credit given up', credit, '0 800 0');
  perform pg_temp.take_back(entry);
  perform pg_temp.expect('expected again', credit, '0 0 800');
  entry := pg_temp.give_up(credit, 800);

  perform pg_temp.decide(invoice, 2, 'reopen');
  perform pg_temp.refused('expected again for an open invoice', format('select pg_temp.take_back(%L)', entry),
    'supplier_invoice_not_approved');
  perform app_private.review_supplier_invoice('10661000-0000-4000-8000-000000000002', org, invoice, 3, gen_random_uuid(),
    'typed', pg_temp.stated('invoice', 700, 'R korrigiert'));
  perform pg_temp.decide(invoice, 4, 'approve');
  perform pg_temp.refused('expected again beyond the corrected invoice', format('select pg_temp.take_back(%L)', entry),
    'credit_exceeds_invoice');
end $$;

-- `employee` and another organization reach nothing, through the entries and past them.
do $$
declare
  org constant uuid := '10661000-0000-4000-8000-000000000010';
  other_org constant uuid := '10661000-0000-4000-8000-000000000011';
  other_admin constant uuid := '10661000-0000-4000-8000-000000000004';
  invoice constant uuid := pg_temp.approved('invoice', 1000);
  credit constant uuid := pg_temp.expect_credit(invoice, 100);
  note constant uuid := pg_temp.approved('credit_note', 50);
  entry constant uuid := pg_temp.settle(credit, 100, note);
  calls constant text[] := array[
    format('app_private.expect_supplier_credit(%%L, %%L, gen_random_uuid(), %L, 2, 1, ''x'')', invoice),
    format('app_private.settle_expected_supplier_credit(%%L, %%L, gen_random_uuid(), %L, ''received'', 50, %L, 2)', credit, note),
    format('app_private.reverse_expected_supplier_credit_entry(%%L, %%L, gen_random_uuid(), %L, ''x'')', entry),
    format('app_private.write_expected_supplier_credit(%%L, %%L, gen_random_uuid(), %L, 2, 1, ''x'')', invoice),
    format('app_private.write_expected_supplier_credit_entry(%%L, %%L, gen_random_uuid(), %L, ''given_up'', 50, null, null, ''x'')',
      credit)];
  absent constant text[] := array['supplier_invoice_not_found', 'expected_credit_not_found', 'entry_not_found',
    'supplier_invoice_not_found', 'expected_credit_not_found'];
  actor uuid;
begin
  foreach actor in array array['10661000-0000-4000-8000-000000000003'::uuid, other_admin] loop
    for step in 1 .. cardinality(calls) loop
      perform pg_temp.refused(calls[step], 'select ' || format(calls[step], actor, org), 'not_authorized');
    end loop;
    perform pg_temp.refused('list', format('select * from app_private.list_expected_supplier_credits(%L, %L)', actor, org),
      'not_authorized');
  end loop;
  for step in 1 .. cardinality(calls) loop
    perform pg_temp.refused('foreign ' || calls[step], 'select ' || format(calls[step], other_admin, other_org), absent[step]);
  end loop;
  if exists (select 1 from app_private.list_expected_supplier_credits(other_admin, other_org, invoice)) then
    raise exception 'another organization must see no expected credit';
  end if;
  perform pg_temp.expect('a credit after every refusal', credit, '50 0 50');
end $$;
reset role;

set constraints all immediate;
rollback;
