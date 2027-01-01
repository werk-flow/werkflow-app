-- Two sessions on an invoice's orders and expected credits at once (werk-flow/werkflow-planning#1066). The second
-- call of each pair reaches the first one's lock before the first commits, then answers from what it left.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('credit_first', 'dbname=postgres user=postgres');
select dblink_connect('credit_second', 'dbname=postgres user=postgres');

create temporary table credit_cleanup (statement text) on commit drop;
insert into credit_cleanup values ($cleanup$
  delete from public.organizations where id = '10662000-0000-4000-8000-000000000010';
  delete from auth.users where id in ('10662000-0000-4000-8000-000000000001', '10662000-0000-4000-8000-000000000002');
$cleanup$);
select dblink_exec('credit_first', statement) from credit_cleanup;
-- The schema of the registration is about to change, so the search path finds it.
select dblink_exec('credit_first', 'set search_path = app_private, public');
-- Documents 101 to 105 are invoices with an expected credit of 100 each, 106 to 110 credit notes of 100. All
-- are approved, so at version 2. Document 111 is an invoice for all ten ordered of one article. Documents 113 to
-- 115 are invoices with an expected credit of 100, 116 to 119 credit notes of 100 that nobody checked.
select dblink_exec('credit_first', $setup$
do $$
declare
  actor constant uuid := '10662000-0000-4000-8000-000000000001';
  org constant uuid := '10662000-0000-4000-8000-000000000010';
  invoice uuid;
  document integer;
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', id || '@example.test', '', now(),
    '{}', '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()
  from unnest(array[actor, '10662000-0000-4000-8000-000000000002']::uuid[]) as person(id);
  insert into public.organizations (id, name, admin_id, unique_code) values (org, 'Heizung West', actor, 'GUTRACE');
  insert into public.organization_members (organization_id, user_id, role)
  values (org, '10662000-0000-4000-8000-000000000002', 'buero');
  insert into public.inventory_suppliers (id, organization_id, name)
  values ('10662000-0000-4000-8000-000000000020', org, 'Rohrhandel Muster');
  insert into public.inventory_locations (id, organization_id, name, location_type)
  values ('10662000-0000-4000-8000-000000000030', org, 'Hauptlager', 'storage');
  insert into public.inventory_purchase_orders (id, organization_id, supplier_id, location_id, state, operation_id, request,
    created_by, supplier_order_number)
  values ('10662000-0000-4000-8000-000000000040', org, '10662000-0000-4000-8000-000000000020',
    '10662000-0000-4000-8000-000000000030', 'bestellt', gen_random_uuid(), '{}', actor, 'AB 1');
  insert into public.inventory_purchase_order_lines (organization_id, order_id, position, supplier_article_number, short_text,
    quantity, unit_text)
  values (org, '10662000-0000-4000-8000-000000000040', 1, 'SO-1', 'Sonderteil', 10, 'Kolli');
  insert into public.documents (id, organization_id, storage_path, original_file_name, display_name, size_bytes, uploaded_by)
  select ('10662000-0000-4000-8000-000000000' || n)::uuid, org, org || '/' || n, 'beleg.pdf', 'Beleg ' || n, 10, actor
  from generate_series(101, 119) n;
  foreach document in array array[101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 113, 114, 115, 116,
    117, 118, 119] loop
    invoice := register_supplier_invoice(actor, org, gen_random_uuid(), ('10662000-0000-4000-8000-000000000' || document)::uuid,
      org || '/' || document, encode(sha256(document::text::bytea), 'hex'), 'typed', jsonb_build_object('kind',
        case when document between 106 and 110 or document > 115 then 'credit_note' else 'invoice' end, 'supplier_id', '10662000-0000-4000-8000-000000000020',
        'invoice_number', 'R ' || document, 'net_cents', 100, 'tax_cents', 0, 'gross_cents', 100,
        'taxes', '[{"tax_category":"O","net_cents":100,"tax_cents":0}]'::jsonb));
    if document > 115 then
      continue;
    elsif document between 106 and 110 then
      perform public.decide_supplier_invoice(actor, org, invoice, 1, gen_random_uuid(), 'approve');
    else
      perform public.expect_supplier_credit(actor, org, gen_random_uuid(), invoice, 1, 100, 'Preis', true);
    end if;
  end loop;
end $$
$setup$);
select dblink_exec('credit_first', $setup$
create function pg_temp.bill(n integer, quantity integer, corrected uuid default null) returns text language plpgsql as $$
declare
  actor constant uuid := '10662000-0000-4000-8000-000000000001';
  org constant uuid := '10662000-0000-4000-8000-000000000010';
  stated constant jsonb := jsonb_build_object('kind', 'invoice', 'supplier_id', '10662000-0000-4000-8000-000000000020',
    'invoice_number', 'R ' || n, 'order_number', 'AB 1', 'net_cents', 100, 'tax_cents', 0, 'gross_cents', 100,
    'taxes', '[{"tax_category":"O","net_cents":100,"tax_cents":0}]'::jsonb, 'lines', jsonb_build_array(jsonb_build_object(
      'name', 'Sonderteil', 'article_number', 'SO-1', 'quantity', quantity, 'unit', 'Kolli')));
begin
  if corrected is not null then
    return public.review_supplier_invoice(actor, org, corrected, 1, gen_random_uuid(), 'typed', stated);
  end if;
  return register_supplier_invoice(actor, org, gen_random_uuid(), ('10662000-0000-4000-8000-000000000' || n)::uuid,
    org || '/' || n, encode(sha256(n::text::bytea), 'hex'), 'typed', stated);
end $$
$setup$);
-- Moves six of the ten to a second invoice. The lock stops a comparison where it reads the lines.
select dblink_exec('credit_first', $setup$
create function pg_temp.split_bill() returns text language plpgsql as $$
begin
  perform pg_temp.bill(111, 4, (select id from public.supplier_invoices
    where original_document_id = '10662000-0000-4000-8000-000000000111'));
  perform pg_temp.bill(112, 6);
  lock table public.supplier_invoice_lines in access exclusive mode;
  return 'split';
end $$
$setup$);
select * from dblink('credit_first', 'select pg_temp.bill(111, 10)') as billed(id text);

-- Runs `held` in the first session's open transaction, sends `waiting` in the second, runs `meanwhile` in the first and
-- commits it once the second waits for it, and answers how the second ended: its value, or its refusal.
create function pg_temp.race(held text, waiting text, meanwhile text default 'select null') returns text language plpgsql as $$
declare
  second_pid integer;
  answer text;
begin
  select pid into strict second_pid from dblink('credit_second', 'select pg_backend_pid()') as session(pid integer);
  perform dblink_exec('credit_first', 'begin');
  perform * from dblink('credit_first', held) as first(value text);
  perform dblink_send_query('credit_second', waiting);
  while cardinality(pg_blocking_pids(second_pid)) = 0 loop
    if dblink_is_busy('credit_second') = 0 then
      raise exception 'the second session never waited for the first: %', waiting;
    end if;
  end loop;
  perform * from dblink('credit_first', meanwhile) as also(value text);
  perform dblink_exec('credit_first', 'commit');
  select value into answer from dblink_get_result('credit_second', false) as second(value text);
  if answer is null then answer := split_part(dblink_error_message('credit_second'), E'\n', 1); end if;
  perform * from dblink_get_result('credit_second', false) as done(value text);
  return answer;
end $$;

create function pg_temp.document(n integer) returns text language sql as $$
  select format('(select id from public.supplier_invoices where original_document_id = %L)',
    '10662000-0000-4000-8000-000000000' || n);
$$;
create function pg_temp.credit(n integer) returns text language sql as $$
  select format('(select id from public.supplier_expected_credits where supplier_invoice_id = %s)', pg_temp.document(n));
$$;
create function pg_temp.entry(n integer) returns text language sql as $$
  select format('(select id from public.supplier_expected_credit_entries where reverses_id is null
    and expected_credit_id = %s)', pg_temp.credit(n));
$$;
-- A call of `name` by the Admin, or by the Büro member whose role another session changes.
create function pg_temp.call(name text, arguments text, person text default '1') returns text language sql as $$
  select format('select %I.%I(%L, %L, gen_random_uuid(), %s)::text',
    case when name in ('link_supplier_invoice_order', 'expect_supplier_credit', 'settle_expected_supplier_credit') then 'public' else 'app_private' end, name,
    '10662000-0000-4000-8000-00000000000' || person, '10662000-0000-4000-8000-000000000010', arguments);
$$;
create function pg_temp.settle(credit integer, note integer) returns text language sql as $$
  select pg_temp.call('settle_expected_supplier_credit', format('%s, ''received'', 100, %s, 2', pg_temp.credit(credit),
    pg_temp.document(note)));
$$;
-- Approves the unchecked note and assigns it, in one call.
create function pg_temp.assign(note integer, credit integer, key uuid default gen_random_uuid()) returns text language sql as $$
  select format('select public.assign_supplier_credit_note(%L, %L, %L, %s, 1, %s, 100, 100, 100, true)::text',
    '10662000-0000-4000-8000-000000000001', '10662000-0000-4000-8000-000000000010', key, pg_temp.document(note),
    pg_temp.credit(credit));
$$;
create function pg_temp.reopen(n integer) returns text language sql as $$
  select format('select public.decide_supplier_invoice(%L, %L, %s, 2, gen_random_uuid(), ''reopen'', ''Grund'')::text',
    '10662000-0000-4000-8000-000000000001', '10662000-0000-4000-8000-000000000010', pg_temp.document(n));
$$;

do $$
declare
  link constant text := pg_temp.call('link_supplier_invoice_order', pg_temp.document(101)
    || ', ''10662000-0000-4000-8000-000000000040''');
  take_back constant text := pg_temp.call('reverse_expected_supplier_credit_entry', pg_temp.entry(103) || ', ''Irrtum''');
  key constant uuid := '10662000-0000-4000-8000-000000000901';
  answer text;
  step text;
begin
  answer := pg_temp.race(link, link);
  if answer is distinct from 'ERROR:  order_already_linked' then
    raise exception 'two links to one order at once must leave one: %', answer;
  end if;
  answer := pg_temp.race(pg_temp.settle(101, 106), pg_temp.settle(101, 107));
  if answer is distinct from 'ERROR:  expected_credit_changed' then
    raise exception 'two credit notes at once must settle one expected credit once: %', answer;
  end if;
  answer := pg_temp.race(pg_temp.settle(102, 107), pg_temp.settle(103, 107));
  if answer is distinct from 'ERROR:  credit_note_used_up' then
    raise exception 'one credit note must not settle two expected credits at once: %', answer;
  end if;
  answer := pg_temp.race(pg_temp.settle(103, 108), pg_temp.reopen(108));
  if answer is distinct from 'ERROR:  credit_note_in_use' then
    raise exception 'a credit note that settles must not be reopened: %', answer;
  end if;
  answer := pg_temp.race(pg_temp.reopen(109), pg_temp.settle(104, 109));
  if answer is distinct from 'ERROR:  stale_version' then
    raise exception 'a credit note being reopened must settle nothing: %', answer;
  end if;
  answer := pg_temp.race(take_back, take_back);
  if answer is distinct from 'ERROR:  entry_not_found' then
    raise exception 'a settlement must be taken back once: %', answer;
  end if;
  -- The first gives the credit up. The invoice then has nothing expected, so the second reopens it.
  answer := pg_temp.race(pg_temp.call('settle_expected_supplier_credit', pg_temp.credit(105)
    || ', ''given_up'', 100, p_reason => ''Kulanz'''), pg_temp.reopen(105));
  if answer is distinct from '3' then
    raise exception 'a reopening must see the credit given up before it: %', answer;
  end if;
  -- Ten are billed before the split and after it, so a comparison that meets it never sees sixteen.
  answer := pg_temp.race('select pg_temp.split_bill()', format($q$select string_agg(invoiced_quantity || ' ' || findings::text, ' ')
    from app_private.compare_supplier_invoice(%L, %L, %s, '{}')$q$, '10662000-0000-4000-8000-000000000001',
    '10662000-0000-4000-8000-000000000010', pg_temp.document(111)));
  if answer is distinct from '10 {received_quantity_unknown,price_unknown}' then
    raise exception 'a comparison must read all invoices at one moment: %', answer;
  end if;
  if (select seen.balances from dblink('credit_first', $q$select string_agg(balance.open_cents::text, ' ' order by
      invoice.original_document_id) from app_private.expected_supplier_credit_balances(
        '10662000-0000-4000-8000-000000000010') balance
      join public.supplier_invoices invoice on invoice.id = balance.supplier_invoice_id$q$) as seen(balances text))
    is distinct from '0 0 100 100 0 100 100 100' then
    raise exception 'each race must leave what its first session wrote';
  end if;

  -- The invoice is locked before the credit note, as a settlement and a set-off do it: the note is still free while the
  -- call waits. The other order could deadlock.
  begin
    answer := pg_temp.race(format('select id::text from public.supplier_invoices where id = %s for update', pg_temp.document(113)),
      pg_temp.assign(116, 113),
      format('select id::text from public.supplier_invoices where id = %s for update nowait', pg_temp.document(116)));
  exception when lock_not_available then
    raise exception 'an assignment must wait for the invoice before it locks the credit note';
  end;
  if answer like 'ERROR:%' then raise exception 'an assignment must go on once the invoice is free: %', answer; end if;
  answer := pg_temp.race(pg_temp.assign(117, 114, key), pg_temp.assign(117, 114, key));
  if answer is distinct from (select id from dblink('credit_first', format(
      'select id::text from public.supplier_expected_credit_entries where attempt_key = %L', key)) as found(id text)) then
    raise exception 'one assignment sent twice at once must answer the one settlement: %', answer;
  end if;
  answer := pg_temp.race(pg_temp.assign(118, 115), pg_temp.assign(119, 115));
  if answer is distinct from 'ERROR:  expected_credit_changed' then
    raise exception 'two credit notes at once must not both settle one expected credit: %', answer;
  end if;
  if (select seen.state from dblink('credit_first', format('select state || version from public.supplier_invoices
      where id = %s', pg_temp.document(119))) as seen(state text)) is distinct from 'to_check1' then
    raise exception 'the refused call must leave its credit note unapproved';
  end if;
  if (select seen.set_offs from dblink('credit_first', $q$select string_agg(entry.amount_cents::text, ' ')
      from public.supplier_credit_set_offs entry
      where entry.organization_id = '10662000-0000-4000-8000-000000000010'$q$) as seen(set_offs text))
    is distinct from '100 100 100' then
    raise exception 'three assignments must leave one set-off each';
  end if;

  -- The review saw a full set-off. A payment gets the same invoice lock first.
  answer := pg_temp.race(format($q$select record_supplier_invoice_payment(
    '10662000-0000-4000-8000-000000000001', '10662000-0000-4000-8000-000000000010', %s,
    gen_random_uuid(), 'payment', 50, (clock_timestamp() at time zone 'Europe/Berlin')::date)::text$q$,
    pg_temp.document(104)), pg_temp.assign(119, 104));
  if answer is distinct from 'ERROR:  open_amount_changed' then
    raise exception 'an assignment racing a payment must refuse the old set-off: %', answer;
  end if;
  if (select seen.state from dblink('credit_first', format('select state from public.supplier_invoices
      where id = %s', pg_temp.document(119))) as seen(state text)) is distinct from 'to_check' then
    raise exception 'a payment that changes the set-off must leave the note unapproved';
  end if;

  -- Under another isolation level a wait would end with the old snapshot and miss what the first session left.
  foreach step in array array[link, pg_temp.settle(104, 110), pg_temp.assign(110, 104),
    pg_temp.call('expect_supplier_credit', pg_temp.document(105) || ', 3, 1, ''x''')] loop
    perform dblink_exec('credit_second', 'begin isolation level repeatable read');
    perform * from dblink('credit_second', step, false) as refused(value text);
    answer := split_part(dblink_error_message('credit_second'), E'\n', 1);
    perform dblink_exec('credit_second', 'rollback');
    if answer is distinct from 'ERROR:  read_committed_required' then
      raise exception 'a write from an old snapshot must be refused: % answered %', step, answer;
    end if;
  end loop;

  -- The steps are callable without the entry functions, so each holds its actor's role by itself.
  foreach step in array array[
    pg_temp.call('write_supplier_invoice_order', pg_temp.document(102) || ', ''10662000-0000-4000-8000-000000000040''', '2'),
    pg_temp.call('write_expected_supplier_credit_entry', pg_temp.credit(104)
      || ', ''given_up'', 100, null, null, ''Kulanz''', '2'),
    pg_temp.call('write_supplier_credit_assignment', format('%s, 2, %s, 100, 100, 100, false', pg_temp.document(108), pg_temp.credit(103)),
      '2'),
    pg_temp.call('write_expected_supplier_credit', pg_temp.document(104) || ', 2, 100, ''Preis''', '2')
  ] loop
    answer := pg_temp.race(step, $q$update public.organization_members set role = role
      where user_id = '10662000-0000-4000-8000-000000000002' returning role::text$q$);
    if answer is distinct from 'buero' then
      raise exception 'a change of the actor''s role must wait for the step: %', answer;
    end if;
  end loop;
end $$;

select dblink_exec('credit_first', statement) from credit_cleanup;
select dblink_disconnect('credit_first');
select dblink_disconnect('credit_second');
rollback;
