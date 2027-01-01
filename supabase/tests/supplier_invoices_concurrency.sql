-- Two sessions on supplier invoices at once (werk-flow/werkflow-planning#1063). The second call of each pair
-- reaches the first one's lock before the first commits, then answers from what the first left. Payments of a supplier
-- invoice take the same lock (werk-flow/werkflow-planning#1065), set-offs of a credit refuse what another one changed
-- (werk-flow/werkflow-planning#1589), and people who assign suppliers wait for each other
-- (werk-flow/werkflow-planning#1328).
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('supplier_first', 'dbname=postgres user=postgres');
select dblink_connect('supplier_second', 'dbname=postgres user=postgres');

create temporary table supplier_cleanup (statement text) on commit drop;
insert into supplier_cleanup values ($cleanup$
  delete from public.organizations where id = '10631000-0000-4000-8000-000000000010';
  delete from auth.users where id in ('10631000-0000-4000-8000-000000000001', '10631000-0000-4000-8000-000000000002');
$cleanup$);
select dblink_exec('supplier_first', statement) from supplier_cleanup;
select dblink_exec('supplier_first', $setup$
do $$
declare
  actor constant uuid := '10631000-0000-4000-8000-000000000001';
  org constant uuid := '10631000-0000-4000-8000-000000000010';
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', id || '@example.test', '', now(),
    '{}', '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()
  from unnest(array[actor, '10631000-0000-4000-8000-000000000002']::uuid[]) as person(id);
  insert into public.organizations (id, name, admin_id, unique_code) values (org, 'Heizung West', actor, 'EINGRACE');
  insert into public.organization_members (organization_id, user_id, role)
  values (org, '10631000-0000-4000-8000-000000000002', 'buero');
  insert into public.inventory_suppliers (id, organization_id, name)
  values ('10631000-0000-4000-8000-000000000020', org, 'Rohrhandel Muster');
  insert into public.jobs (id, organization_id, title, job_number, status, created_by)
  values ('10631000-0000-4000-8000-000000000050', org, 'Heizung', 'E-51', 'nicht_bearbeitet', actor);
  insert into public.work_artifacts (id, organization_id, job_id, kind, created_by)
  values ('10631000-0000-4000-8000-000000000060', org, '10631000-0000-4000-8000-000000000050', 'work_report', actor);
  insert into public.work_artifact_revisions (id, organization_id, artifact_id, kind, revision_number, title, visibility,
    captured_at, created_by)
  values ('10631000-0000-4000-8000-000000000061', org, '10631000-0000-4000-8000-000000000060', 'work_report', 1, 'Bericht',
    'customer_facing', now(), actor);
  insert into public.documents (id, organization_id, storage_path, original_file_name, display_name, size_bytes, uploaded_by)
  select ('10631000-0000-4000-8000-000000000' || n)::uuid, org, org || '/' || n, 'beleg.pdf', 'Beleg ' || n, 10, actor
  from generate_series(101, 109) n;
end $$
$setup$);

-- Runs `prepared` and `held` in the first session's open transaction, sends `waiting` in the second, commits the first
-- once the second waits for it, and answers how the second ended: its value, or its refusal.
create function pg_temp.race(held text, waiting text, prepared text default null) returns text language plpgsql as $$
declare
  second_pid integer;
  answer text;
begin
  select pid into strict second_pid from dblink('supplier_second', 'select pg_backend_pid()') as session(pid integer);
  perform dblink_exec('supplier_first', 'begin');
  perform dblink_exec('supplier_first', prepared);
  perform * from dblink('supplier_first', held) as first(value text);
  perform dblink_send_query('supplier_second', waiting);
  while cardinality(pg_blocking_pids(second_pid)) = 0 loop
    if dblink_is_busy('supplier_second') = 0 then
      raise exception 'the second session never waited for the first: %', waiting;
    end if;
  end loop;
  perform dblink_exec('supplier_first', 'commit');
  select value into answer from dblink_get_result('supplier_second', false) as second(value text);
  if answer is null then answer := split_part(dblink_error_message('supplier_second'), E'\n', 1); end if;
  perform * from dblink_get_result('supplier_second', false) as done(value text);
  return answer;
end $$;

do $$
declare
  register constant text := $q$select public.register_supplier_invoice('10631000-0000-4000-8000-000000000001',
    '10631000-0000-4000-8000-000000000010', gen_random_uuid(), '10631000-0000-4000-8000-000000000%1$s',
    '10631000-0000-4000-8000-000000000010/%1$s', encode(sha256('%1$s'), 'hex'), 'typed', '{"kind":"invoice",
      "supplier_id":"10631000-0000-4000-8000-000000000020","invoice_number":"%2$s","net_cents":100,"tax_cents":19,
      "gross_cents":119,"taxes":[{"tax_category":"S","tax_rate_basis_points":1900,"net_cents":100,"tax_cents":19}]}')::text$q$;
  decide constant text := $q$select public.decide_supplier_invoice('10631000-0000-4000-8000-000000000001',
    '10631000-0000-4000-8000-000000000010', %L, 1, gen_random_uuid(), %L, 'Grund')::text$q$;
  pay constant text := $q$select public.record_supplier_invoice_payment('10631000-0000-4000-8000-000000000001',
    '10631000-0000-4000-8000-000000000010', %L, gen_random_uuid(), %L, %s, '2037-01-15')::text$q$;
  enter constant text := $q$select public.record_open_item_payment('10631000-0000-4000-8000-000000000001',
    '10631000-0000-4000-8000-000000000010', %L, null, %L, %L, %s, '2037-01-15', %s)::text$q$;
  set_off constant text := $q$select public.set_off_shown_supplier_credit('10631000-0000-4000-8000-000000000001',
    '10631000-0000-4000-8000-000000000010', %L, %L, %L, %s, %s, %s)::text$q$;
  key constant uuid := '10631000-0000-4000-8000-000000000901';
  set_off_key constant uuid := '10631000-0000-4000-8000-000000000903';
  link constant text := $q$insert into public.document_links (organization_id, document_id, job_id, created_by)
    values ('10631000-0000-4000-8000-000000000010', '10631000-0000-4000-8000-000000000%s',
      '10631000-0000-4000-8000-000000000050', '10631000-0000-4000-8000-000000000001') returning id::text$q$;
  unassigned constant text := $q$select public.register_supplier_invoice('10631000-0000-4000-8000-000000000001',
    '10631000-0000-4000-8000-000000000010', gen_random_uuid(), '10631000-0000-4000-8000-000000000%1$s',
    '10631000-0000-4000-8000-000000000010/%1$s', encode(sha256('%1$s'), 'hex'), 'structured',
    '{"kind":"invoice","invoice_number":"R %1$s"%2$s}')::text$q$;
  assign constant text := $q$select public.review_supplier_invoice('10631000-0000-4000-8000-000000000001',
    '10631000-0000-4000-8000-000000000010', (select i.id from public.supplier_invoices i
      where i.original_document_id = '10631000-0000-4000-8000-000000000%1$s'), %2$s, gen_random_uuid(), 'typed',
    '{"kind":"invoice","invoice_number":"R %1$s","supplier_name":"%3$s"%4$s}')::text$q$;
  answer text;
  invoice uuid;
  credit uuid;
  owed uuid;
  step text;
begin
  answer := pg_temp.race(format(register, 101, 'R 1'), format(register, 102, 'R 1'));
  if answer is distinct from 'ERROR:  supplier_invoice_duplicate' then
    raise exception 'two registrations of one number at once must leave one invoice: %', answer;
  end if;
  answer := pg_temp.race(format(register, 103, 'R 3'), format(link, 103));
  if answer is distinct from 'ERROR:  document_is_supplier_invoice' then
    raise exception 'a job link that met the registration must be refused: %', answer;
  end if;
  answer := pg_temp.race(format(link, 104), format(register, 104, 'R 4'));
  if answer is distinct from 'ERROR:  document_linked' then
    raise exception 'a registration that met the job link must be refused: %', answer;
  end if;
  -- Evidence passes its own check while the job link still shows, then waits for the registration.
  answer := pg_temp.race(format(register, 104, 'R 4'), $q$insert into public.work_artifact_revision_documents
      (id, organization_id, revision_id, document_id, relation, created_by)
    values (gen_random_uuid(), '10631000-0000-4000-8000-000000000010', '10631000-0000-4000-8000-000000000061',
      '10631000-0000-4000-8000-000000000104', 'supporting_evidence', '10631000-0000-4000-8000-000000000001')
    returning id::text$q$, $q$delete from public.document_links where document_id = '10631000-0000-4000-8000-000000000104'$q$);
  if answer is distinct from 'ERROR:  document_is_supplier_invoice' then
    raise exception 'evidence that met the registration must be refused: %', answer;
  end if;

  select id into strict invoice from dblink('supplier_first', $q$select id from public.supplier_invoices
    where original_document_id = '10631000-0000-4000-8000-000000000101'$q$) as registered(id uuid);
  answer := pg_temp.race(format(decide, invoice, 'approve'), format(decide, invoice, 'reject'));
  if answer is distinct from 'ERROR:  stale_version' then
    raise exception 'the second of two decisions must be refused: %', answer;
  end if;
  select string_agg(history.entry, ', ') into answer from dblink('supplier_first', format($q$
    select e.event_type || ' ' || i.state from public.supplier_invoice_events e
    join public.supplier_invoices i on i.id = e.supplier_invoice_id where i.id = %L order by e.version$q$, invoice))
    as history(entry text);
  if answer is distinct from 'registered approved, approved approved' then
    raise exception 'two decisions at once must leave the first alone: %', answer;
  end if;

  -- Two people record 50 of the 119 as paid, each from a page that shows 119. The second is refused and counts after a
  -- fresh read (werk-flow/werkflow-planning#1587).
  answer := pg_temp.race(format(enter, key, invoice, 'payment', 50, 119),
    format(enter, gen_random_uuid(), invoice, 'payment', 50, 119));
  if answer is distinct from 'ERROR:  open_amount_changed' then
    raise exception 'a payment from an outdated page must be refused: %', answer;
  end if;
  perform * from dblink('supplier_second', format(enter, gen_random_uuid(), invoice, 'payment', 50, 69)) as fresh(id text);
  -- One press sent twice at once: the second waits for the first and answers the same entry.
  step := format(enter, '10631000-0000-4000-8000-000000000902', invoice, 'payment', 119, 19);
  answer := pg_temp.race(step, step);
  if answer is distinct from (select id from dblink('supplier_first', $q$select id::text from public.invoice_payments
      where attempt_key = '10631000-0000-4000-8000-000000000902'$q$) as saved(id text)) then
    raise exception 'one key sent twice at once must answer the one payment: %', answer;
  end if;

  -- A page that showed nothing open and no credit is outdated too: the open amount is still 0, only the credit is new.
  perform * from dblink('supplier_second', format(enter, gen_random_uuid(), invoice, 'payment', 100, 0), false) as outdated(id text);
  answer := split_part(dblink_error_message('supplier_second'), E'\n', 1);
  if answer is distinct from 'ERROR:  open_amount_changed' then
    raise exception 'an overpaid invoice must refuse a payment from a page that shows no credit: %', answer;
  end if;

  -- 100 cents were paid too much, and two people record 70 as paid back: the second meets the credit the first left.
  answer := pg_temp.race(format(enter, gen_random_uuid(), invoice, 'refund', 70, -100),
    format(enter, gen_random_uuid(), invoice, 'refund', 70, -100));
  if answer is distinct from 'ERROR:  open_amount_changed' then
    raise exception 'a refund from an outdated page must be refused: %', answer;
  end if;
  perform * from dblink('supplier_second', format(enter, gen_random_uuid(), invoice, 'refund', 70, -30), false) as fresh(id text);
  answer := split_part(dblink_error_message('supplier_second'), E'\n', 1);
  if answer is distinct from 'ERROR:  refund_exceeds_credit' then
    raise exception 'two refunds must not both use one credit: %', answer;
  end if;
  -- The answer to the first payment was lost, and the balance has changed since.
  select again.id into answer from dblink('supplier_second', format(enter, key, invoice, 'payment', 50, 119)) as again(id text);
  if answer is distinct from (select id from dblink('supplier_first', format(
      'select id::text from public.invoice_payments where attempt_key = %L', key)) as saved(id text)) then
    raise exception 'a repeated key must answer the saved entry: %', answer;
  end if;

  -- A credit note of 119 and an invoice of 119. Two people set off 50, each from a page that shows both amounts in full.
  -- The second is refused and counts after a fresh read (werk-flow/werkflow-planning#1589).
  select id into strict credit from dblink('supplier_first',
    replace(format(register, 108, 'R 108'), '"kind":"invoice"', '"kind":"credit_note"')) as registered(id uuid);
  select id into strict owed from dblink('supplier_first', format(register, 109, 'R 109')) as registered(id uuid);
  perform * from dblink('supplier_first', format(decide, credit, 'approve')) as approved(version text);
  perform * from dblink('supplier_first', format(decide, owed, 'approve')) as approved(version text);
  answer := pg_temp.race(format(set_off, set_off_key, credit, owed, 50, 119, 119),
    format(set_off, gen_random_uuid(), credit, owed, 50, 119, 119));
  if answer is distinct from 'ERROR:  open_amount_changed' then
    raise exception 'a set-off from an outdated page must be refused: %', answer;
  end if;
  perform * from dblink('supplier_second', format(set_off, gen_random_uuid(), credit, owed, 50, 69, 69)) as fresh(id text);
  -- The answer to the first set-off was lost, and both amounts have changed since.
  select again.id into answer from dblink('supplier_second', format(set_off, set_off_key, credit, owed, 50, 119, 119))
    as again(id text);
  if answer is distinct from (select id from dblink('supplier_first', format(
      'select id::text from public.supplier_credit_set_offs where attempt_key = %L', set_off_key)) as saved(id text)) then
    raise exception 'a repeated set-off must answer the saved entry: %', answer;
  end if;
  -- One outdated amount is enough, the credit or what is open on the invoice. 19 are left on both.
  answer := pg_temp.race(format(enter, gen_random_uuid(), credit, 'refund', 4, -19),
    format(set_off, gen_random_uuid(), credit, owed, 10, 19, 19));
  if answer is distinct from 'ERROR:  open_amount_changed' then
    raise exception 'a set-off that met a refund of the credit must be refused: %', answer;
  end if;
  answer := pg_temp.race(format(enter, gen_random_uuid(), owed, 'payment', 4, 19),
    format(set_off, gen_random_uuid(), credit, owed, 10, 15, 19));
  if answer is distinct from 'ERROR:  open_amount_changed' then
    raise exception 'a set-off that met a payment of the invoice must be refused: %', answer;
  end if;
  -- One press sent twice at once: the second waits for the first and answers the same entry.
  step := format(set_off, '10631000-0000-4000-8000-000000000904', credit, owed, 15, 15, 15);
  answer := pg_temp.race(step, step);
  if answer is distinct from (select id from dblink('supplier_first', $q$select id::text from public.supplier_credit_set_offs
      where attempt_key = '10631000-0000-4000-8000-000000000904'$q$) as saved(id text)) then
    raise exception 'one set-off sent twice at once must answer the one entry: %', answer;
  end if;

  -- Two people assign one new supplier to two invoices at once, each in their own spelling.
  perform * from dblink('supplier_first', format(unassigned, 105, '')) as registered(id text);
  perform * from dblink('supplier_first', format(unassigned, 106, '')) as registered(id text);
  answer := pg_temp.race(format(assign, 105, 1, 'Neuer Handel', ''), format(assign, 106, 1, 'NEUER HANDEL', ''));
  if answer is distinct from '2' then
    raise exception 'the second of two people who assign one new supplier must be served: %', answer;
  end if;
  select string_agg(assigned.supplier, ', ') into answer from dblink('supplier_first', $q$
    select distinct s.name from public.supplier_invoice_revisions r join public.inventory_suppliers s on s.id = r.supplier_id
    where r.invoice_number in ('R 105', 'R 106') and s.organization_id = '10631000-0000-4000-8000-000000000010'$q$)
    as assigned(supplier text);
  if answer is distinct from 'Neuer Handel' then
    raise exception 'two people who assign one new supplier at once must end with one: %', answer;
  end if;
  -- An invoice that arrives while its seller's supplier is assigned gets the proposal all the same.
  answer := pg_temp.race(format(assign, 105, 2, 'Neuer Handel', ',"seller_vat_id":"DE123"'),
    format(unassigned, 107, ',"seller_vat_id":"de 123"'));
  select proposed.supplier into answer from dblink('supplier_first', format($q$select s.name || ' ' || r.supplier_proposed
    from public.supplier_invoice_revisions r join public.inventory_suppliers s on s.id = r.supplier_id
    where r.supplier_invoice_id = %L$q$, answer)) as proposed(supplier text);
  if answer is distinct from 'Neuer Handel true' then
    raise exception 'an invoice that met the assignment must get the proposal: %', answer;
  end if;

  -- Under another isolation level a wait would end with the old snapshot and miss what the first session left.
  foreach step in array array[format(register, 102, 'R 9'), format(link, 102), format(decide, invoice, 'reopen'),
    format(pay, invoice, 'payment', 1), format(enter, gen_random_uuid(), invoice, 'payment', 1, 0),
    format(set_off, gen_random_uuid(), credit, owed, 1, 0, 0)] loop
    perform dblink_exec('supplier_second', 'begin isolation level repeatable read');
    perform * from dblink('supplier_second', step, false) as refused(value text);
    answer := split_part(dblink_error_message('supplier_second'), E'\n', 1);
    perform dblink_exec('supplier_second', 'rollback');
    if answer is distinct from 'ERROR:  read_committed_required' then
      raise exception 'a write from an old snapshot must be refused: % answered %', step, answer;
    end if;
  end loop;

  -- The steps are callable without the entry functions, so each holds its actor's role by itself.
  foreach step in array array[
    format($q$select app_private.write_supplier_invoice_decision('10631000-0000-4000-8000-000000000002',
      '10631000-0000-4000-8000-000000000010', %L, 2, gen_random_uuid(), 'reopen', 'Grund')::text$q$, invoice),
    format($q$select app_private.write_supplier_invoice_version('10631000-0000-4000-8000-000000000002',
      '10631000-0000-4000-8000-000000000010', %L, 3, gen_random_uuid(), 'typed', '{"kind":"invoice"}')::text$q$, invoice)
  ] loop
    answer := pg_temp.race(step, $q$update public.organization_members set role = role
      where user_id = '10631000-0000-4000-8000-000000000002' returning role::text$q$);
    if answer is distinct from 'buero' then
      raise exception 'a change of the actor''s role must wait for the step: %', answer;
    end if;
  end loop;

  -- The invoice is to check again, at version 4. A payment that meets the dispute reads the state the dispute left.
  answer := pg_temp.race(format($q$select public.decide_supplier_invoice('10631000-0000-4000-8000-000000000001',
    '10631000-0000-4000-8000-000000000010', %L, 4, gen_random_uuid(), 'dispute', 'Grund')::text$q$, invoice),
    format(pay, invoice, 'payment', 1));
  if answer ~ '^[0-9a-f-]{36}$' is not true then
    raise exception 'a payment that met a dispute must read the disputed state: %', answer;
  end if;
end $$;

select dblink_exec('supplier_first', statement) from supplier_cleanup;
select dblink_disconnect('supplier_first');
select dblink_disconnect('supplier_second');
rollback;
