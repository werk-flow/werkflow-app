-- Two sessions on the same open items at once (werk-flow/werkflow-planning#1333). The second call of each pair reaches
-- the first one's lock before the first commits, then answers from what it left.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('item_first', 'dbname=postgres user=postgres');
select dblink_connect('item_second', 'dbname=postgres user=postgres');

create temporary table item_cleanup (statement text) on commit drop;
insert into item_cleanup values ($cleanup$
  delete from public.organizations where id = '13333000-0000-4000-8000-000000000010';
  delete from auth.users where id = '13333000-0000-4000-8000-000000000001';
$cleanup$);
select dblink_exec('item_first', statement) from item_cleanup;
-- Documents 101 to 105 are invoices of 100, 106 to 109 credit notes of 100, all of one supplier and approved.
select dblink_exec('item_first', $setup$
do $$
declare
  actor constant uuid := '13333000-0000-4000-8000-000000000001';
  org constant uuid := '13333000-0000-4000-8000-000000000010';
  invoice uuid;
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (actor, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'item-race@example.test', '',
    now(), '{}', '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values (org, 'Heizung West', actor, 'POSTRACE');
  insert into public.inventory_suppliers (id, organization_id, name)
  values ('13333000-0000-4000-8000-000000000020', org, 'Rohrhandel Muster');
  insert into public.documents (id, organization_id, storage_path, original_file_name, display_name, size_bytes, uploaded_by)
  select ('13333000-0000-4000-8000-000000000' || n)::uuid, org, org || '/' || n, 'beleg.pdf', 'Beleg ' || n, 10, actor
  from generate_series(101, 109) n;
  for n in 101 .. 109 loop
    invoice := public.register_supplier_invoice(actor, org, gen_random_uuid(),
      ('13333000-0000-4000-8000-000000000' || n)::uuid, org || '/' || n, encode(sha256(n::text::bytea), 'hex'), 'typed',
      jsonb_build_object('kind', case when n > 105 then 'credit_note' else 'invoice' end,
        'supplier_id', '13333000-0000-4000-8000-000000000020', 'invoice_number', 'R ' || n, 'net_cents', 100,
        'tax_cents', 0, 'gross_cents', 100, 'taxes', '[{"tax_category":"O","net_cents":100,"tax_cents":0}]'::jsonb));
    perform public.decide_supplier_invoice(actor, org, invoice, 1, gen_random_uuid(), 'approve');
  end loop;
end $$
$setup$);

-- Runs `held` in the first session's open transaction, sends `waiting` in the second, runs `meanwhile` in the first and
-- commits it once the second waits for it, and answers how the second ended: its value, or its refusal.
create function pg_temp.race(held text, waiting text, meanwhile text default 'select null') returns text language plpgsql as $$
declare
  second_pid integer;
  answer text;
begin
  select pid into strict second_pid from dblink('item_second', 'select pg_backend_pid()') as session(pid integer);
  perform dblink_exec('item_first', 'begin');
  perform * from dblink('item_first', held) as first(value text);
  perform dblink_send_query('item_second', waiting);
  while cardinality(pg_blocking_pids(second_pid)) = 0 loop
    if dblink_is_busy('item_second') = 0 then
      raise exception 'the second session never waited for the first: %', waiting;
    end if;
  end loop;
  perform * from dblink('item_first', meanwhile) as also(value text);
  perform dblink_exec('item_first', 'commit');
  select value into answer from dblink_get_result('item_second', false) as second(value text);
  if answer is null then answer := split_part(dblink_error_message('item_second'), E'\n', 1); end if;
  perform * from dblink_get_result('item_second', false) as done(value text);
  return answer;
end $$;
create function pg_temp.document(n integer) returns text language sql as $$
  select format('(select id from public.supplier_invoices where original_document_id = %L)',
    '13333000-0000-4000-8000-000000000' || n);
$$;
create function pg_temp.step(name text, arguments text, key uuid default gen_random_uuid()) returns text language sql as $$
  select format('select %I.%I(%L, %L, %L, %s)::text',
    case when name in ('record_payment_with_rest', 'set_off_supplier_credit', 'set_off_shown_supplier_credit') then 'public' else 'app_private' end, name, '13333000-0000-4000-8000-000000000001',
    '13333000-0000-4000-8000-000000000010', key, arguments);
$$;
create function pg_temp.set_off(credit integer, invoice integer, key uuid default gen_random_uuid()) returns text language sql as $$
  select pg_temp.step('set_off_supplier_credit', format('%s, %s, 100', pg_temp.document(credit), pg_temp.document(invoice)), key);
$$;
create function pg_temp.reverse_set_off(credit integer, page integer) returns text language sql as $$
  select format($q$select public.reverse_supplier_credit_set_off('13333000-0000-4000-8000-000000000001',
    '13333000-0000-4000-8000-000000000010', gen_random_uuid(), %s,
    (select id from public.supplier_credit_set_offs where credit_note_id = %s and reverses_id is null),
    'Wrong invoice')::text$q$, pg_temp.document(page), pg_temp.document(credit));
$$;
create function pg_temp.pay_with_rest(invoice integer) returns text language sql as $$
  select pg_temp.step('record_payment_with_rest', format('null, %s, 98, ''2037-01-15'', 100, ''skonto''', pg_temp.document(invoice)));
$$;

do $$
declare
  key constant uuid := '13333000-0000-4000-8000-000000000901';
  first_set_off constant text := format('select id::text from public.supplier_credit_set_offs where attempt_key = %L', key);
  take_back text;
  step text;
  answer text;
begin
  answer := pg_temp.race(pg_temp.set_off(106, 101, key), pg_temp.set_off(106, 101, key));
  if answer is distinct from (select id from dblink('item_first', first_set_off) as found(id text)) then
    raise exception 'one key sent twice at once must answer the one set-off: %', answer;
  end if;
  answer := pg_temp.race(pg_temp.set_off(107, 102), pg_temp.set_off(107, 103));
  if answer is distinct from 'ERROR:  set_off_exceeds_open' then
    raise exception 'one credit note must not close two invoices at once: %', answer;
  end if;
  answer := pg_temp.race(pg_temp.pay_with_rest(103), pg_temp.set_off(108, 103));
  if answer is distinct from 'ERROR:  set_off_exceeds_open' then
    raise exception 'a set-off must see the payment before it: %', answer;
  end if;
  answer := pg_temp.race(pg_temp.set_off(108, 104), pg_temp.pay_with_rest(104));
  if answer is distinct from 'ERROR:  open_amount_changed' then
    raise exception 'a payment with Skonto must see the set-off before it: %', answer;
  end if;
  answer := pg_temp.race(pg_temp.set_off(109, 105), format('select public.decide_supplier_invoice(%L, %L, %s, 2,
    gen_random_uuid(), ''reopen'', ''Grund'')::text', '13333000-0000-4000-8000-000000000001',
    '13333000-0000-4000-8000-000000000010', pg_temp.document(109)));
  if answer is distinct from 'ERROR:  supplier_invoice_set_off' then
    raise exception 'a credit note must not be reopened during its set-off: %', answer;
  end if;
  take_back := pg_temp.step('reverse_supplier_credit_set_off', format('(%s)::uuid, ''Irrtum''', first_set_off));
  answer := pg_temp.race(take_back, pg_temp.step('reverse_supplier_credit_set_off',
    format('(%s)::uuid, ''Irrtum''', first_set_off)));
  if answer is distinct from 'ERROR:  set_off_not_found' then
    raise exception 'a set-off must be taken back once: %', answer;
  end if;
  if (select seen.balances from dblink('item_first', $q$select string_agg((balance.open_cents - balance.credit_cents)::text, ' '
      order by balance.invoice_number) from app_private.supplier_invoice_balances(
        '13333000-0000-4000-8000-000000000010', null, null) balance$q$) as seen(balances text))
    is distinct from '100 0 0 0 0 -100 0 0 0' then
    raise exception 'each race must leave what its first session wrote';
  end if;

  -- An expected credit is settled in this order too. In the other one the two calls could wait for each other.
  -- The office's set-off locks both before the writer does; here its page is outdated, so the documents stay as they are.
  foreach step in array array[pg_temp.step('set_off_shown_supplier_credit', format('%s, %s, 100, 1, 1',
    pg_temp.document(106), pg_temp.document(101))), pg_temp.set_off(106, 101)] loop
    begin
      answer := pg_temp.race(format('select id::text from public.supplier_invoices where id = %s for update', pg_temp.document(101)),
        step, format('select id::text from public.supplier_invoices where id = %s for update nowait', pg_temp.document(106)));
    exception when lock_not_available then
      raise exception 'a set-off must wait for the invoice before it locks the credit note: %', step;
    end;
  end loop;
  if answer like 'ERROR:%' then raise exception 'a set-off must go on once the invoice is free: %', answer; end if;

  -- Both pages name the same original. The second request has its own key.
  answer := pg_temp.race(pg_temp.reverse_set_off(107, 102), pg_temp.reverse_set_off(107, 107));
  if answer is distinct from 'ERROR:  set_off_not_found' then
    raise exception 'only one page may reverse the same set-off: %', answer;
  end if;
  answer := pg_temp.race(pg_temp.reverse_set_off(109, 105), format('select public.decide_supplier_invoice(%L, %L, %s, 2,
    gen_random_uuid(), ''reopen'', ''Review'')::text', '13333000-0000-4000-8000-000000000001',
    '13333000-0000-4000-8000-000000000010', pg_temp.document(109)));
  if answer is distinct from '3' then
    raise exception 'reopening must see the committed reversal after waiting: %', answer;
  end if;

  -- Under another isolation level a wait would end with the old snapshot and miss what the first session left.
  -- The check of an issued invoice alone would let the payment through to "invoice_not_found".
  foreach step in array array[pg_temp.set_off(106, 101), pg_temp.step('record_payment_with_rest',
    'gen_random_uuid(), null, 98, ''2037-01-15'', 100, ''skonto''')] loop
    perform dblink_exec('item_second', 'begin isolation level repeatable read');
    perform * from dblink('item_second', step, false) as refused(value text);
    answer := split_part(dblink_error_message('item_second'), E'\n', 1);
    perform dblink_exec('item_second', 'rollback');
    if answer is distinct from 'ERROR:  read_committed_required' then
      raise exception 'a call from an old snapshot must be refused: % for %', answer, step;
    end if;
  end loop;
end $$;

select dblink_exec('item_first', statement) from item_cleanup;
select dblink_disconnect('item_first');
select dblink_disconnect('item_second');
rollback;
