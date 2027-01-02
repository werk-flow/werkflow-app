-- A scheduled suspension that falls due while a stock or order write waits for
-- its lock (werk-flow/werkflow-planning#846, migration
-- 20271204110012_check_inventory_access_after_locks.sql). The first session
-- holds the row a write needs, for an order its change signal, the last row it
-- takes. Once the write waits, the Büro member's scheduled suspension falls due
-- and the first session commits. The write then gets its lock and must refuse:
-- its own transaction began before the suspension, so the transaction's start
-- time would still let it through.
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
select dblink_connect('access_setup', 'dbname=postgres user=postgres');
select dblink_connect('access_first', 'dbname=postgres user=postgres');
select dblink_connect('access_second', 'dbname=postgres user=postgres');

create temporary table access_cleanup (statement text) on commit drop;
insert into access_cleanup values
  ($cleanup$do $$ begin
    perform set_config('app.deleting_organization_ids', '84600000-0000-4000-8000-000000000010', true);
    delete from public.organizations where id = '84600000-0000-4000-8000-000000000010';
  end $$;$cleanup$),
  ('delete from auth.users where id in (''84600000-0000-4000-8000-000000000001'', ''84600000-0000-4000-8000-000000000002'')');
select dblink_exec('access_setup', statement) from access_cleanup;

select dblink_exec('access_setup', $setup$
do $$
declare
  v_org constant uuid := '84600000-0000-4000-8000-000000000010';
  v_admin constant uuid := '84600000-0000-4000-8000-000000000001';
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select user_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(),
    '{}', '{}', now(), now()
  from (values (v_admin, 'access-race-admin@example.test'),
    ('84600000-0000-4000-8000-000000000002'::uuid, 'access-race-buero@example.test')) account(user_id, email);
  insert into public.organizations (id, name, admin_id, unique_code)
  values (v_org, 'Haustechnik Sonnenberg Zugang', v_admin, 'ACCRACE');
  insert into public.organization_members (organization_id, user_id, role)
  values (v_org, '84600000-0000-4000-8000-000000000002', 'buero');
  insert into public.clients (id, organization_id, name)
  values ('84600000-0000-4000-8000-000000000070', v_org, 'Delta');
  perform public.create_client_contact_once(v_org, '84600000-0000-4000-8000-000000000002',
    '84600000-0000-4000-8000-000000000071', '84600000-0000-4000-8000-000000000070', '{"name":"Delta","is_primary":true}');
  perform public.create_client_site_once(v_org, '84600000-0000-4000-8000-000000000002',
    '84600000-0000-4000-8000-000000000072', '84600000-0000-4000-8000-000000000070', '{"name":"Delta","is_primary":true}');
  perform public.create_client_follow_up_once(v_org, '84600000-0000-4000-8000-000000000002',
    '84600000-0000-4000-8000-000000000075', '84600000-0000-4000-8000-000000000070',
      '{"title":"Delta","owner_user_id":"84600000-0000-4000-8000-000000000001","due_at":"2037-09-01T08:00:00Z"}');
  insert into public.inventory_suppliers (id, organization_id, name)
  values ('84600000-0000-4000-8000-000000000060', v_org, 'Großhandel Nordrohr');
  insert into public.inventory_items (id, organization_id, name, item_type, unit)
  values ('84600000-0000-4000-8000-000000000020', v_org, 'Pressfitting 15 mm', 'material', 'piece');
  insert into public.inventory_locations (id, organization_id, name, location_type)
  values ('84600000-0000-4000-8000-000000000030', v_org, 'Hauptlager', 'storage'),
    ('84600000-0000-4000-8000-000000000031', v_org, 'Fahrzeug 1', 'vehicle');
  perform public.record_inventory_movement(v_org, v_admin, '84600000-0000-4000-8000-000000000020',
    '84600000-0000-4000-8000-000000000030', 'initial_count', 10);
  insert into public.jobs (id, organization_id, title, created_by)
  values ('84600000-0000-4000-8000-000000000050', v_org, 'Bad Erdgeschoss', v_admin);
  perform public.plan_job_material(v_org, v_admin, '84600000-0000-4000-8000-000000000050', null,
    '84600000-0000-4000-8000-000000000020', 4);
  -- One order to receive and one to cancel.
  perform public.create_purchase_order(v_org, v_admin, operation_id,
    '84600000-0000-4000-8000-000000000060', null, null, '84600000-0000-4000-8000-000000000030', 'bestellt',
    null, null, jsonb_build_array(jsonb_build_object('itemId', '84600000-0000-4000-8000-000000000020',
      'quantity', 10, 'unitText', 'Stück', 'unit', 'piece')))
  from unnest(array['84600000-0000-4000-8000-0000000000a1', '84600000-0000-4000-8000-0000000000a2']::uuid[]) operation_id;
end $$
$setup$);
select dblink_exec('access_second', $helper$
create function pg_temp.attempt(command text) returns text language plpgsql as $$
begin execute command; return 'written'; exception when others then return sqlerrm; end $$;
$helper$);

-- Each write, with the row it waits for.
create temporary table access_cases (name text, held text, call text) on commit drop;
insert into access_cases
select written.name, written.held,
  format(written.call, '84600000-0000-4000-8000-000000000010', '84600000-0000-4000-8000-000000000002', ids.line_id, ids.order_id,
    ids.order_line_id)
from dblink('access_setup', $read$
  select (select id from public.job_material_lines where job_id = '84600000-0000-4000-8000-000000000050'),
    purchase_order.id, line.id
  from public.inventory_purchase_orders purchase_order
  join public.inventory_purchase_order_lines line on line.order_id = purchase_order.id
  where purchase_order.operation_id = '84600000-0000-4000-8000-0000000000a1'
$read$) as ids(line_id uuid, order_id uuid, order_line_id uuid)
cross join (values
  -- A first save waits on the former primary, a repeat on its saved row.
  ('create_client_contact_once',
    'select id from public.client_contacts where id = ''84600000-0000-4000-8000-000000000071'' for update',
    $call$select public.create_client_contact_once(%1$L, %2$L, '84600000-0000-4000-8000-000000000073',
      '84600000-0000-4000-8000-000000000070', '{"name":"Delta","is_primary":true}')$call$),
  ('create_client_contact_once repeated',
    'select id from public.client_contacts where id = ''84600000-0000-4000-8000-000000000071'' for update',
    $call$select public.create_client_contact_once(%1$L, %2$L, '84600000-0000-4000-8000-000000000071',
      '84600000-0000-4000-8000-000000000070', '{"name":"Delta","is_primary":true}')$call$),
  ('create_client_site_once',
    'select id from public.client_sites where id = ''84600000-0000-4000-8000-000000000072'' for update',
    $call$select public.create_client_site_once(%1$L, %2$L, '84600000-0000-4000-8000-000000000074',
      '84600000-0000-4000-8000-000000000070', '{"name":"Delta","is_primary":true}')$call$),
  ('create_client_site_once repeated',
    'select id from public.client_sites where id = ''84600000-0000-4000-8000-000000000072'' for update',
    $call$select public.create_client_site_once(%1$L, %2$L, '84600000-0000-4000-8000-000000000072',
      '84600000-0000-4000-8000-000000000070', '{"name":"Delta","is_primary":true}')$call$),
  ('create_client_follow_up_once',
    'select id from public.clients where id = ''84600000-0000-4000-8000-000000000070'' for update',
    $call$select public.create_client_follow_up_once(%1$L, %2$L, '84600000-0000-4000-8000-000000000076',
      '84600000-0000-4000-8000-000000000070',
      '{"title":"Delta","owner_user_id":"84600000-0000-4000-8000-000000000001","due_at":"2037-09-01T08:00:00Z"}')$call$),
  ('create_client_follow_up_once repeated',
    'select id from public.client_follow_ups where id = ''84600000-0000-4000-8000-000000000075'' for update',
    $call$select public.create_client_follow_up_once(%1$L, %2$L, '84600000-0000-4000-8000-000000000075',
      '84600000-0000-4000-8000-000000000070',
      '{"title":"Delta","owner_user_id":"84600000-0000-4000-8000-000000000001","due_at":"2037-09-01T08:00:00Z"}')$call$),
  ('create_instruction_item_once',
    'select id from public.jobs where id = ''84600000-0000-4000-8000-000000000050'' for update',
    $call$select public.create_instruction_item_once(%1$L, %2$L, '84600000-0000-4000-8000-0000000000c1',
      '84600000-0000-4000-8000-000000000050', null, 'Druck prüfen', null)$call$),
  -- The repeat waits for the first save's claim.
  ('create_instruction_item_once repeated',
    $held$select public.create_instruction_item_once('84600000-0000-4000-8000-000000000010',
      '84600000-0000-4000-8000-000000000002', '84600000-0000-4000-8000-0000000000c2',
      '84600000-0000-4000-8000-000000000050', null, 'Druck prüfen', null)$held$,
    $call$select public.create_instruction_item_once(%1$L, %2$L, '84600000-0000-4000-8000-0000000000c2',
      '84600000-0000-4000-8000-000000000050', null, 'Druck prüfen', null)$call$),
  ('transfer_inventory_stock',
    'select id from public.inventory_locations where id = ''84600000-0000-4000-8000-000000000031'' for update',
    $call$select public.transfer_inventory_stock(%1$L, %2$L, '84600000-0000-4000-8000-000000000020',
      '84600000-0000-4000-8000-000000000030', '84600000-0000-4000-8000-000000000031', 1, null,
      '84600000-0000-4000-8000-0000000000b1')$call$),
  ('set_job_material_reservation',
    'select id from public.job_material_lines where job_id = ''84600000-0000-4000-8000-000000000050'' for update',
    $call$select public.set_job_material_reservation(%1$L, %2$L, %3$L, '84600000-0000-4000-8000-000000000020',
      '84600000-0000-4000-8000-000000000030', 2)$call$),
  ('update_job_material_line',
    'select id from public.job_material_lines where job_id = ''84600000-0000-4000-8000-000000000050'' for update',
    $call$select public.update_job_material_line(%1$L, %2$L, %3$L, '{"notes":"Keller","_expected":{"notes":null}}')$call$),
  ('remove_job_material_line',
    'select id from public.job_material_lines where job_id = ''84600000-0000-4000-8000-000000000050'' for update',
    'select public.remove_job_material_line(%1$L, %2$L, %3$L)'),
  ('create_purchase_order',
    'select organization_id from public.inventory_page_signals
      where organization_id = ''84600000-0000-4000-8000-000000000010'' for update',
    $call$select public.create_purchase_order(%1$L, %2$L, '84600000-0000-4000-8000-0000000000b2',
      '84600000-0000-4000-8000-000000000060', null, null, '84600000-0000-4000-8000-000000000031', 'bestellt',
      null, null, '[{"shortText": "Dichtband", "quantity": 1, "unitText": "Rolle"}]')$call$),
  ('book_goods_receipt',
    'select organization_id from public.inventory_page_signals
      where organization_id = ''84600000-0000-4000-8000-000000000010'' for update',
    $call$select public.book_goods_receipt(%1$L, %2$L, %4$L, '84600000-0000-4000-8000-0000000000b3',
      jsonb_build_array(jsonb_build_object('orderLineId', %5$L, 'quantity', 1, 'unit', 'piece')),
      jsonb_build_array(jsonb_build_object('orderLineId', %5$L, 'receivedBaseQuantity', 0)))$call$),
  ('cancel_purchase_order',
    'select organization_id from public.inventory_page_signals
      where organization_id = ''84600000-0000-4000-8000-000000000010'' for update',
    $call$select public.cancel_purchase_order(%1$L, %2$L, (select id from public.inventory_purchase_orders
      where operation_id = '84600000-0000-4000-8000-0000000000a2'))$call$)
) written(name, held, call);

do $$
declare
  v_first integer := (select pid from dblink('access_first', 'select pg_backend_pid()') as first(pid integer));
  v_second integer := (select pid from dblink('access_second', 'select pg_backend_pid()') as second(pid integer));
  v_case record;
  v_answer text;
  v_written text[] := '{}';
begin
  for v_case in select * from access_cases loop
    perform dblink_exec('access_first', 'begin');
    perform * from dblink('access_first', v_case.held) as held(answer text);
    perform dblink_send_query('access_second', format('select pg_temp.attempt(%L)', v_case.call));
    -- The runner bounds the file, so no deadline of its own.
    while not v_first = any(pg_blocking_pids(v_second)) loop
      if dblink_is_busy('access_second') = 0 then
        raise exception '% never waited for the held row: %', v_case.name,
          (select answer from dblink_get_result('access_second') as result(answer text));
      end if;
    end loop;
    perform dblink_exec('access_first', $suspend$
      insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at,
        scheduled_state, scheduled_for)
      select organization_id, id, 'active', now(), 'suspended', clock_timestamp() from public.employee_records
      where organization_id = '84600000-0000-4000-8000-000000000010'
        and user_id = '84600000-0000-4000-8000-000000000002'
    $suspend$);
    perform dblink_exec('access_first', 'commit');
    select answer into v_answer from dblink_get_result('access_second') as result(answer text);
    perform * from dblink_get_result('access_second') as done(answer text);
    if v_answer is distinct from 'not_authorized' then
      v_written := v_written || format('%s: %s', v_case.name, v_answer);
    end if;
    perform dblink_exec('access_setup', 'delete from public.personnel_access_lifecycles
      where organization_id = ''84600000-0000-4000-8000-000000000010''');
  end loop;
  if cardinality(v_written) > 0 then
    raise exception 'a write went on after the suspension fell due during its wait: %', v_written;
  end if;
end $$;

select dblink_exec('access_setup', statement) from access_cleanup;
select dblink_disconnect('access_second');
select dblink_disconnect('access_first');
select dblink_disconnect('access_setup');
rollback;
