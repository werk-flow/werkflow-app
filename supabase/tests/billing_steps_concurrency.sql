-- Two billing steps at the same time never hand on more than remains
-- (werk-flow/werkflow-planning#392). A job of a project and the project each
-- hold an order, and both reviews show the job's used pipe. The first step,
-- on the job, holds its transaction open; the second, on the project, waits
-- for the organization's lock and, once the first commits, is refused. A use
-- correction that holds the material line makes a step wait and then count
-- the lower use; a use at a new purchase price makes it wait and then keep
-- that use's cost. A time write that holds the organization's time revision
-- makes a time step wait and then refuse the hours the server read before it
-- (werk-flow/werkflow-planning#662).
--
-- The sessions need committed rows, so this file writes one synthetic
-- organization through dblink connections and deletes it at the start (a run
-- that broke off) and at the end. The main session only orchestrates and rolls back.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('billing_race_setup', 'dbname=postgres user=postgres');
select dblink_connect('billing_race_first', 'dbname=postgres user=postgres');
select dblink_connect('billing_race_second', 'dbname=postgres user=postgres');

create temporary table billing_race_cleanup (statement text) on commit drop;
insert into billing_race_cleanup values
  ($cleanup$do $$ begin
    perform set_config('app.deleting_organization_ids', '39210000-0000-4000-8000-000000000010', true);
    delete from public.organizations where id = '39210000-0000-4000-8000-000000000010';
  end $$;$cleanup$),
  ('delete from auth.users where id in (''39210000-0000-4000-8000-000000000001'', ''39210000-0000-4000-8000-000000000002'')');
select dblink_exec('billing_race_setup', statement) from billing_race_cleanup;

-- The project from one accepted offer, its job 50 from another, and 10 m pipe used on the job.
select dblink_exec('billing_race_setup', $setup$
do $$
declare
  v_offer uuid;
  v_document uuid;
  v_project uuid;
  v_target text;
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  ('39210000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'billing-race-admin@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now()),
  ('39210000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'billing-race-office@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Max","last_name":"Mustermann"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('39210000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Abrechnungsrennen',
   '39210000-0000-4000-8000-000000000001', 'BILLRACE');
  insert into public.organization_members (organization_id, user_id, role) values
  ('39210000-0000-4000-8000-000000000010', '39210000-0000-4000-8000-000000000002', 'buero')
  on conflict do nothing;
  insert into public.clients (id, organization_id, name, client_type) values
  ('39210000-0000-4000-8000-000000000020', '39210000-0000-4000-8000-000000000010', 'WEG Lindenstraße 5', 'gewerblich');
  insert into public.inventory_items (id, organization_id, name, item_type, unit, internal_sku, is_active) values
  ('39210000-0000-4000-8000-000000000041', '39210000-0000-4000-8000-000000000010', 'Kupferrohr 15 mm',
   'material', 'meter', 'KR-15', true);
  insert into public.inventory_locations (id, organization_id, name, location_type) values
  ('39210000-0000-4000-8000-000000000042', '39210000-0000-4000-8000-000000000010', 'Hauptlager', 'storage');
  foreach v_target in array array['project', 'job'] loop
    if v_target = 'job' then
      insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by, project_id)
      values ('39210000-0000-4000-8000-000000000050', '39210000-0000-4000-8000-000000000010', 'Heizung 1. OG',
        'B-RACE-50', '39210000-0000-4000-8000-000000000020', 'nicht_bearbeitet',
        '39210000-0000-4000-8000-000000000001', v_project);
    end if;
    v_document := gen_random_uuid();
    v_offer := public.create_offer('39210000-0000-4000-8000-000000000002', '39210000-0000-4000-8000-000000000010',
      gen_random_uuid(), 'Heizung Lindenstraße', '39210000-0000-4000-8000-000000000020', null, null,
      case when v_target = 'job' then 'job' end,
      case when v_target = 'job' then '39210000-0000-4000-8000-000000000050'::uuid end);
    perform public.save_offer_content('39210000-0000-4000-8000-000000000002', '39210000-0000-4000-8000-000000000010',
      v_offer, 1, gen_random_uuid(), jsonb_build_array(jsonb_build_object('title', 'Montage', 'netCents', 80000,
        'positions', jsonb_build_array(jsonb_build_object('kind', 'free', 'name', 'Montagepauschale',
          'description', '', 'quantity', '1', 'unit', 'piece', 'unitLabel', 'Stk.', 'unitPriceCents', 80000,
          'priceQuantity', 1, 'taxRateBasisPoints', 1900, 'amountCents', 80000,
          'positionType', jsonb_build_object('kind', 'normal'))))),
      '{"netCents": 80000, "taxCents": 15200, "grossCents": 95200, "positionTypes": true}');
    perform public.send_offer('39210000-0000-4000-8000-000000000002', '39210000-0000-4000-8000-000000000010',
      v_offer, 1, 2, gen_random_uuid(), 'post', (now() at time zone 'Europe/Berlin')::date, 'WEG Lindenstraße 5',
      null, '{"site": null, "positionTypes": true}', v_document,
      '39210000-0000-4000-8000-000000000010/' || v_document || '/Angebot.pdf', 'Angebot.pdf', 2048, repeat('b', 64));
    perform public.accept_offer('39210000-0000-4000-8000-000000000002', '39210000-0000-4000-8000-000000000010',
      v_offer, 2, gen_random_uuid(), 1, 'Erika Musterfrau', (now() at time zone 'Europe/Berlin')::date, 'email',
      '', '{}', '{"netCents": 80000, "taxCents": 15200, "grossCents": 95200}');
    if v_target = 'project' then
      v_project := (public.convert_offer_to_work('39210000-0000-4000-8000-000000000002',
        '39210000-0000-4000-8000-000000000010', v_offer, 3, gen_random_uuid(), 'project', 'Neubau Lindenstraße')
        ->> 'workId')::uuid;
    else
      perform public.convert_offer_to_work('39210000-0000-4000-8000-000000000002',
        '39210000-0000-4000-8000-000000000010', v_offer, 3, gen_random_uuid(), 'offer_work', '');
    end if;
  end loop;
  insert into public.job_material_lines (id, organization_id, job_id, project_id, item_id, planned_quantity, created_by)
  values ('39210000-0000-4000-8000-000000000060', '39210000-0000-4000-8000-000000000010',
    '39210000-0000-4000-8000-000000000050', v_project, '39210000-0000-4000-8000-000000000041', 10,
    '39210000-0000-4000-8000-000000000001');
  perform public.record_inventory_movement('39210000-0000-4000-8000-000000000010',
    '39210000-0000-4000-8000-000000000002', '39210000-0000-4000-8000-000000000041',
    '39210000-0000-4000-8000-000000000042', 'initial_count', 20);
  perform public.record_inventory_movement('39210000-0000-4000-8000-000000000010',
    '39210000-0000-4000-8000-000000000002', '39210000-0000-4000-8000-000000000041',
    '39210000-0000-4000-8000-000000000042', 'job_take', -10, '39210000-0000-4000-8000-000000000050', v_project,
    '39210000-0000-4000-8000-000000000060');
  perform public.record_job_material_use('39210000-0000-4000-8000-000000000010',
    '39210000-0000-4000-8000-000000000002', '39210000-0000-4000-8000-000000000060', 10);
end $$
$setup$);

create temporary table billing_race_project on commit drop as
select * from dblink('billing_race_setup', $read$
  select project_id from public.jobs where id = '39210000-0000-4000-8000-000000000050'
$read$) as project(id uuid);
-- p_quantity of the used pipe as a billable step of the job or the project (8 m by default).
create function pg_temp.step(p_kind text, p_work uuid, p_key text, p_expected integer default 0,
  p_quantity text default '8') returns text language sql as $$
  select format('select public.save_billing_step(''39210000-0000-4000-8000-000000000002'',
    ''39210000-0000-4000-8000-000000000010'', %L, %L, %s, %L, null, %L)::text', p_kind, p_work, p_expected, p_key,
    jsonb_build_array(jsonb_build_object('sourceKind', 'material',
      'sourceId', '39210000-0000-4000-8000-000000000060', 'quantity', p_quantity, 'decision', 'billable',
      'unitPriceCents', 1500, 'priceQuantity', 1, 'taxRateBasisPoints', 1900, 'amountCents', 12000,
      'unitLabel', 'm')));
$$;
create temporary table billing_race_second_pid on commit drop as
select pid from dblink('billing_race_second', 'select pg_backend_pid()') as second(pid integer);
select dblink_exec('billing_race_second', 'set role service_role');

select dblink_exec('billing_race_first', 'begin');
select dblink_exec('billing_race_first', 'set local role service_role');
select * from dblink('billing_race_first',
  pg_temp.step('job', '39210000-0000-4000-8000-000000000050', '39210000-0000-4000-8000-000000000201'))
  as first(answer text);
select dblink_send_query('billing_race_second',
  pg_temp.step('project', (select id from billing_race_project), '39210000-0000-4000-8000-000000000202'));

do $$
declare
  v_pid integer := (select pid from billing_race_second_pid);
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
begin
  while cardinality(pg_blocking_pids(v_pid)) = 0 loop
    if clock_timestamp() > v_deadline then
      raise exception 'the project''s step never waited for the job''s step';
    end if;
  end loop;
end $$;

select dblink_exec('billing_race_first', 'commit');

do $$
declare
  v_handed text;
begin
  perform * from dblink_get_result('billing_race_second', false) as result(answer text);
  if dblink_error_message('billing_race_second') !~ 'quantity_exceeds_remaining' then
    raise exception 'the project''s step ended with % instead of quantity_exceeds_remaining',
      dblink_error_message('billing_race_second');
  end if;
  perform * from dblink_get_result('billing_race_second', false) as result(answer text);
  select handed into v_handed from dblink('billing_race_setup', $read$
    select count(*) || ' ' || coalesce(sum(quantity), 0) from public.billing_step_positions
    where organization_id = '39210000-0000-4000-8000-000000000010'
      and material_line_id = '39210000-0000-4000-8000-000000000060'
  $read$) as counted(handed text);
  if v_handed is distinct from '1 8.000' then
    raise exception 'two steps at the same time handed on %, expected one position of 8 m', v_handed;
  end if;
end $$;

-- A use correction and a step at the same time: the correction lowers the used pipe to 9 m and
-- holds its transaction open; the job's next step of 2 m waits for the material line, then sees
-- 1 m left and is refused.
create temporary table billing_race_use on commit drop as
select * from dblink('billing_race_setup', $read$
  select id from public.job_material_use_events
  where organization_id = '39210000-0000-4000-8000-000000000010'
    and job_material_line_id = '39210000-0000-4000-8000-000000000060' and quantity = 10
$read$) as use_event(id uuid);
select dblink_exec('billing_race_first', 'begin');
select * from dblink('billing_race_first', format(
  'select public.record_job_material_use(''39210000-0000-4000-8000-000000000010'',
    ''39210000-0000-4000-8000-000000000002'', ''39210000-0000-4000-8000-000000000060'', -1,
    ''Ein Meter zurück ins Lager'', %L)::text', (select id from billing_race_use))) as first(answer text);
select dblink_send_query('billing_race_second',
  pg_temp.step('job', '39210000-0000-4000-8000-000000000050', '39210000-0000-4000-8000-000000000203', 1, '2'));

do $$
declare
  v_pid integer := (select pid from billing_race_second_pid);
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
begin
  while cardinality(pg_blocking_pids(v_pid)) = 0 loop
    if clock_timestamp() > v_deadline then
      raise exception 'the step never waited for the use correction';
    end if;
  end loop;
end $$;

select dblink_exec('billing_race_first', 'commit');

do $$
begin
  perform * from dblink_get_result('billing_race_second', false) as result(answer text);
  if dblink_error_message('billing_race_second') !~ 'quantity_exceeds_remaining' then
    raise exception 'the step after the use correction ended with % instead of quantity_exceeds_remaining',
      dblink_error_message('billing_race_second');
  end if;
  perform * from dblink_get_result('billing_race_second', false) as result(answer text);
end $$;

-- A use at a new purchase price and a step at the same time: the page read the pipe without a cost,
-- the purchase price rose to 9,50 € per meter, and a use of 1 m holds the material line. The job's
-- step of 1 m, which names the old cost, waits for the line and keeps the cost of the use it waited for.
select dblink_exec('billing_race_setup', $price$
  insert into public.inventory_item_prices (organization_id, item_id, kind, unit, amount_cents, price_quantity,
    valid_from, source)
  values ('39210000-0000-4000-8000-000000000010', '39210000-0000-4000-8000-000000000041', 'purchase', 'meter',
    950, 1, (now() at time zone 'Europe/Berlin')::date, 'manual')
$price$);
select dblink_exec('billing_race_first', 'begin');
select * from dblink('billing_race_first', $use$
  select public.record_job_material_use('39210000-0000-4000-8000-000000000010',
    '39210000-0000-4000-8000-000000000002', '39210000-0000-4000-8000-000000000060', 1)::text
$use$) as first(answer text);
select dblink_send_query('billing_race_second', replace(
  pg_temp.step('job', '39210000-0000-4000-8000-000000000050', '39210000-0000-4000-8000-000000000204', 1, '1'),
  '"unitLabel"', '"costAmountCents": 800, "costPriceQuantity": 1, "unitLabel"'));

do $$
declare
  v_pid integer := (select pid from billing_race_second_pid);
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
begin
  while cardinality(pg_blocking_pids(v_pid)) = 0 loop
    if clock_timestamp() > v_deadline then
      raise exception 'the step never waited for the use';
    end if;
  end loop;
end $$;

select dblink_exec('billing_race_first', 'commit');

do $$
declare
  v_cost text;
begin
  perform * from dblink_get_result('billing_race_second', false) as result(answer text);
  if dblink_error_message('billing_race_second') is distinct from 'OK' then
    raise exception 'the step after the use ended with %', dblink_error_message('billing_race_second');
  end if;
  perform * from dblink_get_result('billing_race_second', false) as result(answer text);
  select kept into v_cost from dblink('billing_race_setup', $read$
    select position.cost_amount_cents || ' ' || position.cost_price_quantity
    from public.billing_step_positions position
    join public.billing_steps step on step.id = position.step_id
    where step.organization_id = '39210000-0000-4000-8000-000000000010'
      and step.attempt_key = '39210000-0000-4000-8000-000000000204'
  $read$) as kept(kept text);
  if v_cost is distinct from '950 1' then
    raise exception 'the step must keep the cost of the use it waited for, 9,50 € per meter, it kept %', v_cost;
  end if;
end $$;

-- A Zeitkorrektur between the server's read and the save: the server read the organization's
-- time revision and the approved 2 h, then a time write holds its transaction open. The job's
-- time step waits for it, then sees the revision moved and is refused: it never freezes hours
-- that are no longer the approved ones.
create function pg_temp.record_time() returns text language sql as $$
  select $write$insert into public.time_entries (user_id, organization_id, entry_type, timestamp, is_manual, status)
    values ('39210000-0000-4000-8000-000000000002', '39210000-0000-4000-8000-000000000010', 'clock_in',
      now() - interval '40 days' + random() * interval '1 hour', true, 'approved')$write$;
$$;
select dblink_exec('billing_race_setup', pg_temp.record_time());
create temporary table billing_race_time on commit drop as
select * from dblink('billing_race_setup', $read$
  select revision from public.time_timeline_revisions where organization_id = '39210000-0000-4000-8000-000000000010'
$read$) as time_revision(revision bigint);
select dblink_exec('billing_race_first', 'begin');
select dblink_exec('billing_race_first', pg_temp.record_time());
select dblink_send_query('billing_race_second', format(
  'select public.save_billing_step(''39210000-0000-4000-8000-000000000002'',
    ''39210000-0000-4000-8000-000000000010'', ''job'', ''39210000-0000-4000-8000-000000000050'', 2, %L, null, %L,
    %s)::text', '39210000-0000-4000-8000-000000000205',
  jsonb_build_array(jsonb_build_object('sourceKind', 'time',
    'sourceId', '39210000-0000-4000-8000-000000000050:39210000-0000-4000-8000-000000000002',
    'name', 'Arbeitszeit', 'quantity', '2', 'available', '2', 'decision', 'billable', 'unitPriceCents', 6800,
    'priceQuantity', 1, 'taxRateBasisPoints', 1900, 'amountCents', 13600, 'unitLabel', 'Std')),
  (select revision from billing_race_time)));

do $$
declare
  v_pid integer := (select pid from billing_race_second_pid);
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
begin
  while cardinality(pg_blocking_pids(v_pid)) = 0 loop
    if clock_timestamp() > v_deadline then
      raise exception 'the time step never waited for the time write';
    end if;
  end loop;
end $$;

select dblink_exec('billing_race_first', 'commit');

do $$
begin
  perform * from dblink_get_result('billing_race_second', false) as result(answer text);
  if dblink_error_message('billing_race_second') !~ 'time_changed' then
    raise exception 'the time step after the time write ended with % instead of time_changed',
      dblink_error_message('billing_race_second');
  end if;
  perform * from dblink_get_result('billing_race_second', false) as result(answer text);
end $$;

select dblink_exec('billing_race_setup', statement) from billing_race_cleanup;
select dblink_disconnect('billing_race_second');
select dblink_disconnect('billing_race_first');
select dblink_disconnect('billing_race_setup');
rollback;
