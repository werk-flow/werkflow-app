-- Two offices ask for the next free number at once and get the same one. Saving decides: the second save waits for the
-- first, is refused with the number that is taken, and leaves none of its numbers. What a save takes is in
-- accounting_accounts.sql.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('numbers_first', 'dbname=postgres user=postgres');
select dblink_connect('numbers_second', 'dbname=postgres user=postgres');

create temporary table numbers_cleanup (statement text) on commit drop;
insert into numbers_cleanup values ($cleanup$
  delete from public.organizations where id = '13371000-0000-4000-8000-000000000010';
  delete from auth.users where id in ('13371000-0000-4000-8000-000000000001', '13371000-0000-4000-8000-000000000002');
$cleanup$);
select dblink_exec('numbers_first', statement) from numbers_cleanup;
select dblink_exec('numbers_first', $setup$
do $$
declare
  actor constant uuid := '13371000-0000-4000-8000-000000000001';
  org constant uuid := '13371000-0000-4000-8000-000000000010';
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select ('13371000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
    'authenticated', 'numbers-race-' || n || '@example.test', '', now(), '{}',
    '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now() from generate_series(1, 2) n;
  insert into public.organizations (id, name, admin_id, unique_code) values (org, 'Heizung West', actor, 'NUMRACE');
  insert into public.organization_members (organization_id, user_id, role)
  values (org, '13371000-0000-4000-8000-000000000002', 'buero');
  insert into public.clients (id, organization_id, name, client_type)
  select ('13371000-0000-4000-8000-00000000002' || n)::uuid, org, 'Kunde ' || n, 'gewerblich' from generate_series(1, 3) n;
  perform app_private.save_accounting_mapping(actor, org, 0, gen_random_uuid(), '{"chart":"SKR03","adviser_number":1001,
    "client_number":1,"account_length":4,"fiscal_year_start_month":1,"reversal_style":"general_reversal",
    "customer_invoices_from":"2026-01-01"}', '[]');
end $$
$setup$);

do $$
declare
  second_pid integer;
  first_proposal text;
  second_proposal text;
  propose constant text := $q$select app_private.propose_accounting_numbers('13371000-0000-4000-8000-00000000000%s',
    '13371000-0000-4000-8000-000000000010', array['13371000-0000-4000-8000-00000000002%s'::uuid]) #>> '{0,proposed_number}'$q$;
  save constant text := $q$select app_private.save_accounting_numbers('13371000-0000-4000-8000-00000000000%s',
    '13371000-0000-4000-8000-000000000010', gen_random_uuid(), %L)$q$;
begin
  perform dblink_exec('numbers_first', 'set role service_role');
  perform dblink_exec('numbers_second', 'set role service_role');
  select pid into strict second_pid from dblink('numbers_second', 'select pg_backend_pid()') as session(pid integer);
  select number into strict first_proposal from dblink('numbers_first', format(propose, 1, 1)) as given(number text);
  select number into strict second_proposal from dblink('numbers_second', format(propose, 2, 2)) as given(number text);
  if first_proposal is distinct from '10000' or second_proposal is distinct from '10000' then
    raise exception 'a proposal reserves nothing: % and %', first_proposal, second_proposal;
  end if;
  perform dblink_exec('numbers_first', 'begin');
  perform * from dblink('numbers_first', format(save, 1,
    '[{"client_id":"13371000-0000-4000-8000-000000000021","expected_version":0,"account_number":"10000"}]')) as saved(answer jsonb);
  -- The free number stands first, so a save in two steps would leave it.
  perform dblink_send_query('numbers_second', format(save, 2,
    '[{"client_id":"13371000-0000-4000-8000-000000000023","expected_version":0,"account_number":"10001"},
      {"client_id":"13371000-0000-4000-8000-000000000022","expected_version":0,"account_number":"10000"}]'));
  while cardinality(pg_blocking_pids(second_pid)) = 0 loop
    if dblink_is_busy('numbers_second') = 0 then
      raise exception 'the second save never waited for the first';
    end if;
  end loop;
  perform dblink_exec('numbers_first', 'commit');
  perform * from dblink_get_result('numbers_second', false) as saved(answer jsonb);
  if dblink_error_message('numbers_second') !~ 'account_number_taken[[:space:]]+DETAIL:[[:space:]]+\["10000"\]' then
    raise exception 'the second save must name the taken number: %', dblink_error_message('numbers_second');
  end if;
  perform * from dblink_get_result('numbers_second', false) as done(answer jsonb);
  if (select jsonb_agg(jsonb_build_array(client_id, account_number)) from public.accounting_partner_accounts
      where organization_id = '13371000-0000-4000-8000-000000000010')
    is distinct from '[["13371000-0000-4000-8000-000000000021", "10000"]]' then
    raise exception 'only the first save may leave numbers';
  end if;
end $$;

select dblink_exec('numbers_first', 'reset role');
select dblink_exec('numbers_first', statement) from numbers_cleanup;
select dblink_disconnect('numbers_first');
select dblink_disconnect('numbers_second');
rollback;
