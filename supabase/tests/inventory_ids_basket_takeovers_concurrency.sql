-- Two concurrent takeovers of one IDS basket create one order
-- (werk-flow/werkflow-planning#944, migration 20271204110008_take_over_ids_baskets.sql).
-- The first session takes the basket over and keeps its transaction open. The
-- second session's takeover, with other decisions, waits on the basket's row
-- lock; once the first commits, it finds the basket taken over and answers the
-- first order. On a second basket a discard waits on a takeover the same way
-- and then refuses the closed basket. A takeover that waits on an archive of
-- its chosen article refuses under the basket's position once the archive
-- commits.
--
-- The sessions need committed rows, so this file writes one synthetic
-- organization through dblink connections and deletes it at the start (a run
-- that broke off) and at the end. Only the stack's superuser may open dblink
-- without password authentication; the main session only orchestrates and
-- rolls back. Made-up organization, wholesaler and article.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('ids_takeover_setup', 'dbname=postgres user=postgres');
select dblink_connect('ids_takeover_first', 'dbname=postgres user=postgres');
select dblink_connect('ids_takeover_second', 'dbname=postgres user=postgres');

create temporary table ids_takeover_cleanup (statement text) on commit drop;
insert into ids_takeover_cleanup values
  ('delete from public.organizations where id = ''c20c0000-0000-4000-8000-000000000110'''),
  ('delete from auth.users where id = ''c20c0000-0000-4000-8000-000000000101''');
select dblink_exec('ids_takeover_setup', statement) from ids_takeover_cleanup;

select dblink_exec('ids_takeover_setup', $setup$
do $$
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  ('c20c0000-0000-4000-8000-000000000101', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'ids-takeover-owner@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('c20c0000-0000-4000-8000-000000000110', 'Haustechnik Sonnenberg Übernahme',
   'c20c0000-0000-4000-8000-000000000101', 'IDSTKRC1');
  insert into public.inventory_suppliers (id, organization_id, name) values
  ('c20c0000-0000-4000-8000-000000000130', 'c20c0000-0000-4000-8000-000000000110', 'Großhandel Nordrohr');
  insert into public.inventory_items (id, organization_id, name, item_type, unit) values
  ('c20c0000-0000-4000-8000-000000000120', 'c20c0000-0000-4000-8000-000000000110',
   'Kupferrohr 15 mm', 'material', 'meter');
  insert into public.inventory_item_suppliers (organization_id, item_id, supplier_id, supplier_article_number)
  values ('c20c0000-0000-4000-8000-000000000110', 'c20c0000-0000-4000-8000-000000000120',
    'c20c0000-0000-4000-8000-000000000130', 'NR-1001');
  insert into public.inventory_locations (id, organization_id, name, location_type) values
  ('c20c0000-0000-4000-8000-000000000140', 'c20c0000-0000-4000-8000-000000000110', 'Hauptlager', 'storage');
  insert into public.inventory_ids_baskets (id, organization_id, wholesaler_key, supplier_id, location_id,
    opened_by, token_hash, expires_at, state, received_at, return_kind, return_flag_missing, header, lines,
    line_count)
  select basket.id, 'c20c0000-0000-4000-8000-000000000110', 'nordrohr',
    'c20c0000-0000-4000-8000-000000000130', 'c20c0000-0000-4000-8000-000000000140',
    'c20c0000-0000-4000-8000-000000000101', encode(pg_catalog.sha256(convert_to(basket.id::text, 'UTF8')), 'hex'),
    now() + interval '45 minutes', 'empfangen', now(), 'bestellt', false, '{"kommission":"Lager auffüllen"}',
    '[{"kind":"normal","articleNumber":"NR-1001","gtin":null,"quantity":"10","unitCode":"MTR","shortText":null,"netPrice":null,"priceBasis":null,"notice":null,"errorCode":null,"errorText":null,"technicalClarification":false,"hasRawMaterialSurcharge":false}]',
    1
  from (values ('c20c0000-0000-4000-8000-000000000180'::uuid), ('c20c0000-0000-4000-8000-000000000181'::uuid),
    ('c20c0000-0000-4000-8000-000000000182'::uuid))
    basket(id);
end $$
$setup$);

-- The race, in one block: on any failure it rolls the first session back,
-- cancels the second, deletes the synthetic organization and raises again, so
-- a failed run leaves no committed row behind.
do $race$
declare
  v_first uuid;
  v_second uuid;
  v_second_pid integer;
  v_orders integer;
begin
  perform dblink_exec('ids_takeover_first', 'begin');
  perform dblink_exec('ids_takeover_first', 'set local role service_role');
  select order_id into v_first from dblink('ids_takeover_first', $first$
    select public.take_over_ids_basket('c20c0000-0000-4000-8000-000000000110',
      'c20c0000-0000-4000-8000-000000000101', 'c20c0000-0000-4000-8000-000000000180',
      '[{"position":1,"choice":"reference"}]', '{"MTR":{"unit":"meter","label":"Meter"}}', 'line_total')
  $first$) as first(order_id uuid);
  if v_first is null then
    raise exception 'the first takeover answered no order';
  end if;

  select pid into v_second_pid from dblink('ids_takeover_second', 'select pg_backend_pid()') as second(pid integer);
  perform dblink_exec('ids_takeover_second', 'set role service_role');
  perform dblink_send_query('ids_takeover_second', $second$
    select public.take_over_ids_basket('c20c0000-0000-4000-8000-000000000110',
      'c20c0000-0000-4000-8000-000000000101', 'c20c0000-0000-4000-8000-000000000180',
      '[{"position":1,"choice":"without_article"}]', '{"MTR":{"unit":"meter","label":"Meter"}}', 'line_total')
  $second$);

  -- Wait for the fact being proved, without a sleep or a private deadline: the
  -- second takeover waits on the first one's lock of the basket.
  while not exists (select 1 from pg_locks lock where lock.pid = v_second_pid and not lock.granted) loop
    if dblink_is_busy('ids_takeover_second') = 0 then
      raise exception 'the second takeover never waited for the first one''s lock';
    end if;
  end loop;

  perform dblink_exec('ids_takeover_first', 'commit');

  select order_id into v_second from dblink_get_result('ids_takeover_second') as result(order_id uuid);
  perform * from dblink_get_result('ids_takeover_second') as result(order_id uuid);
  select orders into v_orders from dblink('ids_takeover_setup', $read$
    select count(*)::integer from public.inventory_purchase_orders
    where organization_id = 'c20c0000-0000-4000-8000-000000000110'
  $read$) as result(orders integer);
  if v_second is distinct from v_first or v_orders is distinct from 1 then
    raise exception 'two concurrent takeovers must create one order and both answer it, got % and % with % orders',
      v_first, v_second, v_orders;
  end if;
exception when others then
  perform dblink_cancel_query('ids_takeover_second');
  begin
    perform dblink_exec('ids_takeover_first', 'rollback');
  exception when others then null;
  end;
  perform dblink_exec('ids_takeover_setup', statement) from ids_takeover_cleanup;
  raise;
end $race$;

-- A discard that waited on a takeover finds the basket closed.
do $discard$
declare
  v_second text;
  v_second_pid integer;
  v_message text;
begin
  perform dblink_exec('ids_takeover_first', 'begin');
  perform dblink_exec('ids_takeover_first', 'set local role service_role');
  perform * from dblink('ids_takeover_first', $first$
    select public.take_over_ids_basket('c20c0000-0000-4000-8000-000000000110',
      'c20c0000-0000-4000-8000-000000000101', 'c20c0000-0000-4000-8000-000000000181',
      '[{"position":1,"choice":"reference"}]', '{"MTR":{"unit":"meter","label":"Meter"}}', 'line_total')
  $first$) as first(order_id uuid);

  select pid into v_second_pid from dblink('ids_takeover_second', 'select pg_backend_pid()') as second(pid integer);
  perform dblink_send_query('ids_takeover_second', $second$
    select public.discard_ids_basket('c20c0000-0000-4000-8000-000000000110',
      'c20c0000-0000-4000-8000-000000000101', 'c20c0000-0000-4000-8000-000000000181')::text
  $second$);

  while not exists (select 1 from pg_locks lock where lock.pid = v_second_pid and not lock.granted) loop
    if dblink_is_busy('ids_takeover_second') = 0 then
      raise exception 'the discard never waited for the takeover''s lock';
    end if;
  end loop;

  perform dblink_exec('ids_takeover_first', 'commit');
  perform * from dblink_get_result('ids_takeover_second', false) as result(done text);
  v_message := dblink_error_message('ids_takeover_second');
  perform * from dblink_get_result('ids_takeover_second', false) as result(done text);
  if v_message not like '%basket_closed%' then
    raise exception 'a discard that waited on a takeover must refuse the closed basket, got %', v_message;
  end if;
  select state into v_second from dblink('ids_takeover_setup', $read$
    select state from public.inventory_ids_baskets where id = 'c20c0000-0000-4000-8000-000000000181'
  $read$) as result(state text);
  if v_second is distinct from 'uebernommen' then
    raise exception 'a discard that waited on a takeover must leave the basket taken over, got %', v_second;
  end if;
exception when others then
  perform dblink_cancel_query('ids_takeover_second');
  begin
    perform dblink_exec('ids_takeover_first', 'rollback');
  exception when others then null;
  end;
  perform dblink_exec('ids_takeover_setup', statement) from ids_takeover_cleanup;
  raise;
end $discard$;

-- A takeover that chose an article while another session archives it waits for
-- the archive, then refuses under the basket's position.
do $archive$
declare
  v_second text;
  v_second_pid integer;
begin
  perform dblink_exec('ids_takeover_second', 'reset role');
  perform dblink_exec('ids_takeover_second', $function$
    create function pg_temp.ids_takeover_refusal() returns text language plpgsql as $body$
    declare
      v_message text;
      v_detail text;
    begin
      perform public.take_over_ids_basket('c20c0000-0000-4000-8000-000000000110',
        'c20c0000-0000-4000-8000-000000000101', 'c20c0000-0000-4000-8000-000000000182',
        '[{"position":1,"choice":"item","itemId":"c20c0000-0000-4000-8000-000000000120"}]',
        '{"MTR":{"unit":"meter","label":"Meter"}}', 'line_total');
      return 'taken over';
    exception when raise_exception then
      get stacked diagnostics v_message = message_text, v_detail = pg_exception_detail;
      return v_message || ':' || v_detail;
    end;
    $body$
  $function$);

  perform dblink_exec('ids_takeover_first', 'begin');
  perform dblink_exec('ids_takeover_first', $first$
    update public.inventory_items set is_active = false where id = 'c20c0000-0000-4000-8000-000000000120'
  $first$);

  select pid into v_second_pid from dblink('ids_takeover_second', 'select pg_backend_pid()') as second(pid integer);
  perform dblink_send_query('ids_takeover_second', 'select pg_temp.ids_takeover_refusal()');

  while not exists (select 1 from pg_locks lock where lock.pid = v_second_pid and not lock.granted) loop
    if dblink_is_busy('ids_takeover_second') = 0 then
      raise exception 'the takeover never waited for the archive''s lock';
    end if;
  end loop;

  perform dblink_exec('ids_takeover_first', 'commit');
  select refusal into v_second from dblink_get_result('ids_takeover_second') as result(refusal text);
  perform * from dblink_get_result('ids_takeover_second') as result(refusal text);
  if v_second is distinct from 'item_not_found:1' then
    raise exception 'a takeover that waited on an archive of its article must refuse under the basket''s position, got %',
      v_second;
  end if;
exception when others then
  perform dblink_cancel_query('ids_takeover_second');
  begin
    perform dblink_exec('ids_takeover_first', 'rollback');
  exception when others then null;
  end;
  perform dblink_exec('ids_takeover_setup', statement) from ids_takeover_cleanup;
  raise;
end $archive$;

select dblink_exec('ids_takeover_setup', statement) from ids_takeover_cleanup;
select dblink_disconnect('ids_takeover_second');
select dblink_disconnect('ids_takeover_first');
select dblink_disconnect('ids_takeover_setup');
rollback;
