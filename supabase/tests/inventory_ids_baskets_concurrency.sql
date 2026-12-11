-- Two concurrent posts of one IDS Connect token store one basket
-- (werk-flow/werkflow-planning#829, migration 20271204110004_receive_ids_baskets.sql).
-- The first session claims the basket and keeps its transaction open. The
-- second session's post waits on that claim itself; once the first commits,
-- the second matches nothing and answers unbekannt, and the stored basket is
-- the first post's. On a second token the first post rolls back instead: the
-- waiting post then claims the basket itself and stores its own content once.
--
-- The sessions need committed rows, so this file writes one synthetic
-- organization through dblink connections and deletes it at the start (a run
-- that broke off) and at the end. Only the stack's superuser may open dblink
-- without password authentication; the main session only orchestrates and
-- rolls back. Made-up organization and wholesaler.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('ids_race_setup', 'dbname=postgres user=postgres');
select dblink_connect('ids_race_first', 'dbname=postgres user=postgres');
select dblink_connect('ids_race_second', 'dbname=postgres user=postgres');

create temporary table ids_race_cleanup (statement text) on commit drop;
insert into ids_race_cleanup values
  ('delete from public.organizations where id = ''c20b0000-0000-4000-8000-000000000010'''),
  ('delete from auth.users where id = ''c20b0000-0000-4000-8000-000000000001''');
select dblink_exec('ids_race_setup', statement) from ids_race_cleanup;

select dblink_exec('ids_race_setup', $setup$
do $$
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  ('c20b0000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'ids-race-owner@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('c20b0000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Warenkorb',
   'c20b0000-0000-4000-8000-000000000001', 'IDSRACE1');
  insert into public.inventory_suppliers (id, organization_id, name) values
  ('c20b0000-0000-4000-8000-000000000030', 'c20b0000-0000-4000-8000-000000000010', 'Großhandel Nordrohr');
  insert into public.inventory_locations (id, organization_id, name, location_type) values
  ('c20b0000-0000-4000-8000-000000000040', 'c20b0000-0000-4000-8000-000000000010', 'Hauptlager', 'storage');
  insert into public.inventory_ids_baskets (organization_id, wholesaler_key, supplier_id, location_id,
    opened_by, token_hash, expires_at) values
  ('c20b0000-0000-4000-8000-000000000010', 'nordrohr', 'c20b0000-0000-4000-8000-000000000030',
   'c20b0000-0000-4000-8000-000000000040', 'c20b0000-0000-4000-8000-000000000001',
   encode(pg_catalog.sha256(convert_to('race-token', 'UTF8')), 'hex'), now() + interval '45 minutes'),
  ('c20b0000-0000-4000-8000-000000000010', 'nordrohr', 'c20b0000-0000-4000-8000-000000000030',
   'c20b0000-0000-4000-8000-000000000040', 'c20b0000-0000-4000-8000-000000000001',
   encode(pg_catalog.sha256(convert_to('rollback-token', 'UTF8')), 'hex'), now() + interval '45 minutes');
end $$
$setup$);

-- The race, in one block: on any failure it rolls the first session back,
-- cancels the second, deletes the synthetic organization and raises again, so
-- a failed run leaves no committed row behind.
do $race$
declare
  v_first text;
  v_second text;
  v_second_pid integer;
  v_stored record;
begin
  -- The first post claims the basket and keeps its transaction open.
  perform dblink_exec('ids_race_first', 'begin');
  perform dblink_exec('ids_race_first', 'set local role service_role');
  select outcome into v_first from dblink('ids_race_first', $first$
    select public.receive_ids_basket(
      encode(pg_catalog.sha256(convert_to('race-token', 'UTF8')), 'hex'), 'warenkorb', false,
      '{"kommission":"Erste Rückgabe"}', '[{"articleNumber":"NR-1001","quantity":"10","unitCode":"MTR"}]', null
    )->>'outcome'
  $first$) as first(outcome text);
  if v_first is distinct from 'empfangen' then
    raise exception 'the first post answered %', v_first;
  end if;

  select pid into v_second_pid from dblink('ids_race_second', 'select pg_backend_pid()') as second(pid integer);
  perform dblink_exec('ids_race_second', 'set role service_role');
  perform dblink_send_query('ids_race_second', $second$
    select public.receive_ids_basket(
      encode(pg_catalog.sha256(convert_to('race-token', 'UTF8')), 'hex'), 'bestellt', false,
      '{"kommission":"Zweite Rückgabe"}', '[{"articleNumber":"NR-2002","quantity":"4","unitCode":"PCE"}]', null
    )->>'outcome'
  $second$);

  -- Wait for the fact being proved, without a sleep or a private deadline: the
  -- second post waits on the first one's claim of the row.
  while not exists (select 1 from pg_locks lock where lock.pid = v_second_pid and not lock.granted) loop
    if dblink_is_busy('ids_race_second') = 0 then
      raise exception 'the second post never waited for the first one''s claim';
    end if;
  end loop;

  perform dblink_exec('ids_race_first', 'commit');

  select outcome into v_second from dblink_get_result('ids_race_second') as result(outcome text);
  perform * from dblink_get_result('ids_race_second') as result(outcome text);
  if v_second is distinct from 'unbekannt' then
    raise exception 'a concurrent second post of one token answered %', v_second;
  end if;
  select * into v_stored from dblink('ids_race_setup', $read$
    select count(*)::integer, min(state), min(header->>'kommission'), min(return_kind)
    from public.inventory_ids_baskets
    where organization_id = 'c20b0000-0000-4000-8000-000000000010'
      and token_hash = encode(pg_catalog.sha256(convert_to('race-token', 'UTF8')), 'hex')
  $read$) as basket(baskets integer, state text, kommission text, return_kind text);
  if (v_stored.baskets, v_stored.state, v_stored.kommission, v_stored.return_kind)
    is distinct from (1, 'empfangen'::text, 'Erste Rückgabe'::text, 'warenkorb'::text) then
    raise exception 'two concurrent posts must store the first basket once, got %', v_stored;
  end if;
exception when others then
  perform dblink_cancel_query('ids_race_second');
  begin
    perform dblink_exec('ids_race_first', 'rollback');
  exception when others then null;
  end;
  perform dblink_exec('ids_race_setup', statement) from ids_race_cleanup;
  raise;
end $race$;

-- The rollback: the first post claims the second token's basket and rolls
-- back. The waiting post must find the basket still offen, check its expiry
-- again under the row lock, and store its own content.
do $rollback$
declare
  v_first text;
  v_second text;
  v_second_pid integer;
  v_stored record;
begin
  perform dblink_exec('ids_race_first', 'begin');
  perform dblink_exec('ids_race_first', 'set local role service_role');
  select outcome into v_first from dblink('ids_race_first', $first$
    select public.receive_ids_basket(
      encode(pg_catalog.sha256(convert_to('rollback-token', 'UTF8')), 'hex'), 'warenkorb', false,
      '{"kommission":"Verworfene Rückgabe"}', '[{"articleNumber":"NR-3003","quantity":"2","unitCode":"PCE"}]', null
    )->>'outcome'
  $first$) as first(outcome text);
  if v_first is distinct from 'empfangen' then
    raise exception 'the first post answered %', v_first;
  end if;

  select pid into v_second_pid from dblink('ids_race_second', 'select pg_backend_pid()') as second(pid integer);
  perform dblink_send_query('ids_race_second', $second$
    select public.receive_ids_basket(
      encode(pg_catalog.sha256(convert_to('rollback-token', 'UTF8')), 'hex'), 'bestellt', false,
      '{"kommission":"Gültige Rückgabe"}', '[{"articleNumber":"NR-4004","quantity":"6","unitCode":"MTR"}]', null
    )->>'outcome'
  $second$);

  while not exists (select 1 from pg_locks lock where lock.pid = v_second_pid and not lock.granted) loop
    if dblink_is_busy('ids_race_second') = 0 then
      raise exception 'the second post never waited for the first one''s claim';
    end if;
  end loop;

  perform dblink_exec('ids_race_first', 'rollback');

  select outcome into v_second from dblink_get_result('ids_race_second') as result(outcome text);
  perform * from dblink_get_result('ids_race_second') as result(outcome text);
  if v_second is distinct from 'empfangen' then
    raise exception 'a post that waited on a rolled-back claim answered %', v_second;
  end if;
  select * into v_stored from dblink('ids_race_setup', $read$
    select count(*)::integer, min(state), min(header->>'kommission'), min(return_kind)
    from public.inventory_ids_baskets
    where organization_id = 'c20b0000-0000-4000-8000-000000000010'
      and token_hash = encode(pg_catalog.sha256(convert_to('rollback-token', 'UTF8')), 'hex')
  $read$) as basket(baskets integer, state text, kommission text, return_kind text);
  if (v_stored.baskets, v_stored.state, v_stored.kommission, v_stored.return_kind)
    is distinct from (1, 'empfangen'::text, 'Gültige Rückgabe'::text, 'bestellt'::text) then
    raise exception 'after a rolled-back claim the waiting post must store its basket once, got %', v_stored;
  end if;
exception when others then
  perform dblink_cancel_query('ids_race_second');
  begin
    perform dblink_exec('ids_race_first', 'rollback');
  exception when others then null;
  end;
  perform dblink_exec('ids_race_setup', statement) from ids_race_cleanup;
  raise;
end $rollback$;

select dblink_exec('ids_race_setup', statement) from ids_race_cleanup;
select dblink_disconnect('ids_race_second');
select dblink_disconnect('ids_race_first');
select dblink_disconnect('ids_race_setup');
rollback;
