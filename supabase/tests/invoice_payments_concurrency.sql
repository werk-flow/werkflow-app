-- The first session holds the invoice against cancellation. The second payment
-- reaches that same invoice before the first transaction commits, and two refunds
-- then meet at one credit. Each second entry is refused, because its page showed
-- another amount, and counts once the office has read the new one
-- (werk-flow/werkflow-planning#1587).
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('payment_first', 'dbname=postgres user=postgres');
select dblink_connect('payment_second', 'dbname=postgres user=postgres');

create temporary table payment_cleanup (statement text) on commit drop;
insert into payment_cleanup values ($cleanup$
  delete from public.organizations where id = '10621000-0000-4000-8000-000000000010';
  delete from auth.users where id in ('10621000-0000-4000-8000-000000000001', '10621000-0000-4000-8000-000000000002');
$cleanup$);
select dblink_exec('payment_first', statement) from payment_cleanup;
select dblink_exec('payment_first', $setup$
do $$
declare
  actor constant uuid := '10621000-0000-4000-8000-000000000001';
  office constant uuid := '10621000-0000-4000-8000-000000000002';
  org constant uuid := '10621000-0000-4000-8000-000000000010';
  customer constant uuid := '10621000-0000-4000-8000-000000000020';
  invoice constant uuid := '10621000-0000-4000-8000-000000000101';
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (actor,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',
    'payment-race@example.test','',now(),'{}','{"first_name":"Erika","last_name":"Musterfrau"}',now(),now()),
    (office,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',
    'payment-race-office@example.test','',now(),'{}','{"first_name":"Max","last_name":"Mustermann"}',now(),now());
  insert into public.organizations (id,name,admin_id,unique_code) values (org,'Heizung West',actor,'PAYRACE');
  insert into public.organization_members (organization_id,user_id,role) values (org,office,'buero');
  insert into public.clients (id,organization_id,name,client_type,address)
  values (customer,org,'Hausverwaltung Eiche','gewerblich','Hofweg 1, 10117 Berlin');
  insert into public.invoices (id,organization_id,client_id,recipient_client_id,service_start,service_end,
    line_net_cents,tax_cents,gross_cents,created_by,updated_by)
  values (invoice,org,customer,customer,'2037-01-01','2037-01-01',10000,1900,11900,actor,actor);
  insert into public.invoice_lines (organization_id,invoice_id,position,name,quantity,unit,unit_price_cents,
    tax_category,tax_rate_basis_points,net_cents)
  values (org,invoice,1,'Heizung',1,'flat_rate',10000,'S',1900,10000);
  perform public.issue_invoice(actor,org,invoice,1,gen_random_uuid(),
    '{"organizationName":"Heizung West","profile":{},"files":{},"buyer":{}}',
    public.get_invoice_next_number(org,invoice) ->> 'nextInvoiceNumber',
    (clock_timestamp() at time zone 'Europe/Berlin')::date);
end $$
$setup$);

do $$
declare
  second_pid integer;
  first_key constant uuid := '10621000-0000-4000-8000-000000000901';
  first_entry uuid;
  repeated uuid;
  payment text := $pay$select public.record_open_item_payment('10621000-0000-4000-8000-000000000001',
    '10621000-0000-4000-8000-000000000010',%L,'10621000-0000-4000-8000-000000000101',null,
    'payment',%s,'2037-01-15',%s)$pay$;
  detail jsonb;
begin
  perform dblink_exec('payment_first','begin');
  perform dblink_exec('payment_first','set local role service_role');
  perform dblink_exec('payment_second','set role service_role');
  select pid into strict second_pid from dblink('payment_second','select pg_backend_pid()') as session(pid integer);
  select id into strict first_entry from dblink('payment_first',format(payment,first_key,3000,11900)) as first(id uuid);
  perform dblink_send_query('payment_second',format(payment,gen_random_uuid(),9000,11900));
  while cardinality(pg_blocking_pids(second_pid)) = 0 loop
    if dblink_is_busy('payment_second') = 0 then
      raise exception 'second payment never waited for the first invoice lock';
    end if;
  end loop;
  perform dblink_exec('payment_first','commit');
  perform * from dblink_get_result('payment_second',false) as second(id uuid);
  if dblink_error_message('payment_second') !~ 'open_amount_changed' then
    raise exception 'a payment from an outdated page must be refused: %', dblink_error_message('payment_second');
  end if;
  perform * from dblink_get_result('payment_second',false) as done(id uuid);
  perform * from dblink('payment_second',format(payment,gen_random_uuid(),9000,8900)) as fresh(id uuid);
  -- The first answer was lost, and the open amount has changed twice since.
  select id into strict repeated from dblink('payment_second',format(payment,first_key,3000,11900)) as again(id uuid);
  if repeated is distinct from first_entry then
    raise exception 'a repeated key must answer the saved entry: %', repeated;
  end if;
  select result into strict detail from dblink('payment_second',$read$
    select public.get_invoice_payments('10621000-0000-4000-8000-000000000001',
      '10621000-0000-4000-8000-000000000010','10621000-0000-4000-8000-000000000101')
  $read$) as answer(result jsonb);
  if (detail @> '{"paid_cents":12000,"open_cents":0,"credit_cents":100}') is distinct from true
    or jsonb_array_length(detail -> 'facts') is distinct from 2 then
    raise exception 'the second payment must count after a fresh read, and the repeat must add none: %', detail;
  end if;
end $$;

-- The credit is 100. Two people each pay 70 back at the same time.
do $$
declare
  second_pid integer;
  entry text := $entry$select public.record_open_item_payment(%L,
    '10621000-0000-4000-8000-000000000010',gen_random_uuid(),'10621000-0000-4000-8000-000000000101',null,
    'refund',%s,'2037-01-15',%s)$entry$;
  admin_id constant uuid := '10621000-0000-4000-8000-000000000001';
  office constant uuid := '10621000-0000-4000-8000-000000000002';
  detail jsonb;
begin
  perform dblink_exec('payment_first','set role service_role');
  select pid into strict second_pid from dblink('payment_second','select pg_backend_pid()') as session(pid integer);
  perform dblink_exec('payment_first','begin');
  perform * from dblink('payment_first',format(entry,admin_id,70,-100)) as first(id uuid);
  perform dblink_send_query('payment_second',format(entry,office,70,-100));
  while cardinality(pg_blocking_pids(second_pid)) = 0 loop
    if dblink_is_busy('payment_second') = 0 then
      raise exception 'second refund never waited for the first invoice lock';
    end if;
  end loop;
  perform dblink_exec('payment_first','commit');
  perform dblink_exec('payment_first','reset role');
  perform * from dblink_get_result('payment_second',false) as second(id uuid);
  if dblink_error_message('payment_second') !~ 'open_amount_changed' then
    raise exception 'a refund from an outdated page must be refused: %', dblink_error_message('payment_second');
  end if;
  perform * from dblink_get_result('payment_second',false) as done(id uuid);
  perform * from dblink('payment_second',format(entry,office,70,-30),false) as fresh(id uuid);
  if dblink_error_message('payment_second') !~ 'refund_exceeds_credit' then
    raise exception 'the second refund must meet the credit the first left: %', dblink_error_message('payment_second');
  end if;
  select result into strict detail from dblink('payment_second',$read$
    select public.get_invoice_payments('10621000-0000-4000-8000-000000000001',
      '10621000-0000-4000-8000-000000000010','10621000-0000-4000-8000-000000000101')
  $read$) as answer(result jsonb);
  if (detail @> '{"paid_cents":12000,"refunded_cents":70,"credit_cents":30}') is distinct from true then
    raise exception 'one refund must leave a credit of 30: %', detail;
  end if;
end $$;

-- Two independent attempts to take back the same refund. Only one can restore the full credit.
do $$
declare
  second_pid integer;
  undo text := $undo$select public.reverse_invoice_payment(%L,'10621000-0000-4000-8000-000000000010',
    (select id from public.invoice_payments where invoice_id = '10621000-0000-4000-8000-000000000101'
      and kind = 'refund' and reverses_payment_id is null),gen_random_uuid(),'2037-01-16','Fehler')$undo$;
  detail jsonb;
begin
  select pid into strict second_pid from dblink('payment_second','select pg_backend_pid()') as session(pid integer);
  perform dblink_exec('payment_first','begin');
  perform dblink_exec('payment_first','set local role service_role');
  perform * from dblink('payment_first',format(undo,'10621000-0000-4000-8000-000000000001')) as first(id uuid);
  perform dblink_send_query('payment_second',format(undo,'10621000-0000-4000-8000-000000000002'));
  while cardinality(pg_blocking_pids(second_pid)) = 0 loop
    if dblink_is_busy('payment_second') = 0 then raise exception 'second undo never waited'; end if;
  end loop;
  perform dblink_exec('payment_first','commit');
  perform * from dblink_get_result('payment_second',false) as second(id uuid);
  if dblink_error_message('payment_second') !~ 'payment_not_reversible' then
    raise exception 'second undo must be refused: %', dblink_error_message('payment_second');
  end if;
  perform * from dblink_get_result('payment_second',false) as done(id uuid);
  select result into strict detail from dblink('payment_second',$read$
    select public.get_invoice_payments('10621000-0000-4000-8000-000000000001',
      '10621000-0000-4000-8000-000000000010','10621000-0000-4000-8000-000000000101')
  $read$) as answer(result jsonb);
  if (detail @> '{"refunded_cents":0,"credit_cents":100}') is distinct from true
    or jsonb_array_length(detail -> 'facts') is distinct from 4 then
    raise exception 'the refund must be reversed once: %', detail;
  end if;
end $$;

select dblink_exec('payment_first', statement) from payment_cleanup;
select dblink_disconnect('payment_first');
select dblink_disconnect('payment_second');
rollback;
