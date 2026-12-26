-- A login's deletion against what gives the same person access at that moment
-- (werk-flow/werkflow-planning#347): an Admin's reactivation, an approved join
-- request and a new membership, the first two in both orders, against a
-- subscription they reserve or use, and against their own edit of their profile. The first session does its step without
-- committing, the second waits for it, and once the first commits, the second
-- is refused: a deleted login never has access or changes its kept name, and a
-- person with access never loses their login.
--
-- The sessions need committed rows, so this file writes one synthetic
-- organization through dblink connections and deletes it at the start (a run
-- that broke off) and at the end. Only the stack's superuser may open dblink
-- without password authentication; the main session only orchestrates and
-- rolls back.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('login_race_setup', 'dbname=postgres user=postgres');
select dblink_connect('login_race_first', 'dbname=postgres user=postgres');
select dblink_connect('login_race_second', 'dbname=postgres user=postgres');

create temporary table login_race_cleanup (statement text) on commit drop;
insert into login_race_cleanup values
  ('delete from public.werkflow_subscriptions where stripe_customer_id like ''cus_login_race%'''),
  ('delete from public.organizations where id = ''34710000-0000-4000-8000-000000000010'''),
  ('delete from auth.users where id::text like ''34710000-0000-4000-8000-00000000000_''');
select dblink_exec('login_race_setup', statement) from login_race_cleanup;

-- 1 owns the organization; 2 and 3 are former members; the others are no members.
-- 4 and 5 ask to join, 0 and 9 reserved a subscription.
select dblink_exec('login_race_setup', $setup$
do $$
declare
  v_org constant uuid := '34710000-0000-4000-8000-000000000010';
  v_member uuid;
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  )
  select ('34710000-0000-4000-8000-00000000000' || person)::uuid, '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'login-race-' || person || '@example.test', '', now(), '{}',
    '{"first_name":"Max","last_name":"Mustermann"}', now(), now()
  from generate_series(0, 9) as person;
  insert into public.organizations (id, name, admin_id, unique_code)
  values (v_org, 'Haustechnik Wettlauf', '34710000-0000-4000-8000-000000000001', 'LOGRACE');
  foreach v_member in array array[
    '34710000-0000-4000-8000-000000000002', '34710000-0000-4000-8000-000000000003']::uuid[]
  loop
    insert into public.organization_members (organization_id, user_id, role) values (v_org, v_member, 'employee');
    perform public.set_personnel_access_transition('34710000-0000-4000-8000-000000000001', v_org,
      (select id from public.employee_records where organization_id = v_org and user_id = v_member),
      0, 'end_access', clock_timestamp(), 'Test', gen_random_uuid(), repeat('a', 64));
  end loop;
  insert into public.organization_join_requests (id, organization_id, user_id) values
  ('34710000-0000-4000-8000-000000000024', v_org, '34710000-0000-4000-8000-000000000004'),
  ('34710000-0000-4000-8000-000000000025', v_org, '34710000-0000-4000-8000-000000000005');
  perform public.begin_werkflow_checkout('34710000-0000-4000-8000-000000000050',
    '34710000-0000-4000-8000-000000000000', false, 'cus_login_race_0');
  perform public.begin_werkflow_checkout('34710000-0000-4000-8000-000000000059',
    '34710000-0000-4000-8000-000000000009', false, 'cus_login_race_9');
  -- Ended after a failed debit: it still allows the organization, and Stripe bills nothing.
  update public.werkflow_subscriptions set stripe_subscription_id = 'sub_login_race_9', status = 'canceled',
    cancellation_reason = 'payment_failed' where stripe_customer_id = 'cus_login_race_9';
end $$
$setup$);

create temporary table login_race_second_pid on commit drop as
select pid from dblink('login_race_second', 'select pg_backend_pid()') as second(pid integer);

create function pg_temp.deletion_of(p_person integer) returns text language sql as $$
  select format($sql$update auth.users set email = 'hash-%1$s', phone = 'hash-%1$s', deleted_at = now()
    where id = '34710000-0000-4000-8000-00000000000%1$s'$sql$, p_person);
$$;
create function pg_temp.reactivation_of(p_person integer) returns text language sql as $$
  select format($sql$do $do$ begin perform public.set_personnel_access_transition(
    '34710000-0000-4000-8000-000000000001', '34710000-0000-4000-8000-000000000010',
    (select id from public.employee_records where user_id = '34710000-0000-4000-8000-00000000000%s'),
    1, 'reactivate', clock_timestamp(), 'Test', gen_random_uuid(), repeat('b', 64)); end $do$ $sql$, p_person);
$$;
create function pg_temp.approval_of(p_person integer) returns text language sql as $$
  select format($sql$do $do$ begin perform public.approve_organization_join_request(
    '34710000-0000-4000-8000-00000000002%s', '34710000-0000-4000-8000-000000000010',
    '34710000-0000-4000-8000-000000000001'); end $do$ $sql$, p_person);
$$;

-- Runs both steps and checks how the waiting one ends; `p_then` is the rest of the first step, once the
-- second waits. The waiting step either waits or ends without waiting; the runner bounds the file, so no
-- deadline of its own.
create function pg_temp.race(p_label text, p_first text, p_second text, p_refusal text,
  p_then text default null) returns void
language plpgsql as $$
declare
  v_pid integer := (select pid from login_race_second_pid);
  v_error text;
begin
  perform dblink_exec('login_race_first', 'begin');
  perform dblink_exec('login_race_first', p_first);
  perform dblink_send_query('login_race_second', p_second);
  while cardinality(pg_blocking_pids(v_pid)) = 0 and dblink_is_busy('login_race_second') = 1 loop
  end loop;
  if cardinality(pg_blocking_pids(v_pid)) = 0 then
    raise exception '%: the second step never waited for the first', p_label;
  end if;
  if p_then is not null then perform dblink_exec('login_race_first', p_then); end if;
  perform dblink_exec('login_race_first', 'commit');
  perform * from dblink_get_result('login_race_second', false) as result(done text);
  v_error := dblink_error_message('login_race_second');
  perform * from dblink_get_result('login_race_second', false) as result(done text);
  if v_error not like '%' || p_refusal || '%' then
    raise exception '%: the second step answered "%"', p_label, v_error;
  end if;
end;
$$;

select pg_temp.race('deletion, then reactivation',
  pg_temp.deletion_of(2), pg_temp.reactivation_of(2), 'membership_required');
select pg_temp.race('reactivation, then deletion',
  pg_temp.reactivation_of(3), pg_temp.deletion_of(3), 'login_deletion_refused');
select pg_temp.race('deletion, then approval',
  pg_temp.deletion_of(4), pg_temp.approval_of(4), 'join_request_not_found');
select pg_temp.race('approval, then deletion',
  pg_temp.approval_of(5), pg_temp.deletion_of(5), 'login_deletion_refused');
select pg_temp.race('deletion, then a new membership', pg_temp.deletion_of(6),
  $$insert into public.organization_members (organization_id, user_id, role)
    values ('34710000-0000-4000-8000-000000000010', '34710000-0000-4000-8000-000000000006', 'employee')$$,
  'login_deleted');
select pg_temp.race('deletion, then a reserved subscription', pg_temp.deletion_of(8),
  $$do $do$ begin perform public.begin_werkflow_checkout('34710000-0000-4000-8000-000000000058',
    '34710000-0000-4000-8000-000000000008', false, 'cus_login_race'); end $do$ $$, 'login_deleted');
-- Stripe's signal about a cancellation holds the reservation for a moment. The deletion waits, then goes through.
select pg_temp.race('billing signal, then deletion',
  $$do $do$ begin perform 1 from public.werkflow_subscriptions
    where reserved_by = '34710000-0000-4000-8000-000000000000' for update; end $do$ $$,
  pg_temp.deletion_of(0), 'OK');
-- An organization's creation that meets a deletion under way must not hold the reservation while it waits
-- for the login: the deletion needs both.
select pg_temp.race('deletion under way, then creation of an organization',
  $$do $do$ begin perform 1 from auth.users where id = '34710000-0000-4000-8000-000000000009' for update; end $do$ $$,
  $$do $do$ begin perform public.create_organization_from_subscription(
    '34710000-0000-4000-8000-000000000009', 'Haustechnik Zweiter Wettlauf', 'LOGRAC2'); end $do$ $$,
  'subscription_required', pg_temp.deletion_of(9));
-- The edit waits for the profile's row; a policy that looked before the wait would let it through.
select pg_temp.race('deletion, then an edit of the profile', pg_temp.deletion_of(7),
  $$do $do$
    declare v_rows integer;
    begin
      perform set_config('request.jwt.claims',
        '{"sub":"34710000-0000-4000-8000-000000000007","role":"authenticated"}', true);
      set local role authenticated;
      update public.profiles set first_name = 'Spaet' where id = '34710000-0000-4000-8000-000000000007';
      get diagnostics v_rows = row_count;
      if v_rows = 0 then raise exception 'edit_refused'; end if;
    end $do$ $$, 'edit_refused');

do $$
declare
  v_state text;
begin
  select state into v_state from dblink('login_race_setup', $read$
    select string_agg(right(login.id::text, 1) || case when login.deleted_at is null then ' live' else ' deleted' end
      || case when app_private.p1_24_has_effective_access('34710000-0000-4000-8000-000000000010', login.id)
        then ' access' else ' none' end, ', ' order by login.id)
    from auth.users login where login.id::text like '34710000-0000-4000-8000-00000000000_'
  $read$) as logins(state text);
  if v_state is distinct from
    '0 deleted none, 1 live access, 2 deleted none, 3 live access, 4 deleted none, 5 live access, 6 deleted none, 7 deleted none, 8 deleted none, 9 deleted none' then
    raise exception 'the races ended with: %', v_state;
  end if;
end $$;

select dblink_exec('login_race_setup', statement) from login_race_cleanup;
select dblink_disconnect('login_race_second');
select dblink_disconnect('login_race_first');
select dblink_disconnect('login_race_setup');
rollback;
