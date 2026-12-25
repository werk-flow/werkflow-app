-- The office reviews per billing step what of a work is billable, and the
-- next step sees what remains
-- (migration 20271001090000_review_billable_work_per_billing_step.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('39200000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'billing-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('39200000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'billing-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('39200000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'billing-employee@example.test', '', now(), '{}',
 '{"first_name":"Lena","last_name":"Monteurin"}', now(), now()),
('39200000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'billing-outsider@example.test', '', now(), '{}',
 '{"first_name":"Otto","last_name":"Fremd"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('39200000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Abrechnung', '39200000-0000-4000-8000-000000000001', 'BILLSTEP'),
('39200000-0000-4000-8000-000000000011', 'Fremde Haustechnik Abrechnung', '39200000-0000-4000-8000-000000000004', 'BILLSTPO');
insert into public.organization_members (organization_id, user_id, role) values
('39200000-0000-4000-8000-000000000010', '39200000-0000-4000-8000-000000000002', 'buero'),
('39200000-0000-4000-8000-000000000010', '39200000-0000-4000-8000-000000000003', 'employee');

insert into public.clients (id, organization_id, name, client_type, address) values
('39200000-0000-4000-8000-000000000020', '39200000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin');
-- 40 a boiler, 41 a pipe; 42 the Lager.
insert into public.inventory_items (id, organization_id, name, item_type, unit, internal_sku, is_active) values
('39200000-0000-4000-8000-000000000040', '39200000-0000-4000-8000-000000000010', 'Gas-Brennwerttherme 25 kW',
 'material', 'piece', 'GBT-25', true),
('39200000-0000-4000-8000-000000000041', '39200000-0000-4000-8000-000000000010', 'Kupferrohr 15 mm',
 'material', 'meter', 'KR-15', true);
-- The pipe's purchase price: 8 € per meter, so every use keeps that cost.
insert into public.inventory_item_prices (organization_id, item_id, kind, unit, amount_cents, price_quantity, valid_from, source) values
('39200000-0000-4000-8000-000000000010', '39200000-0000-4000-8000-000000000041',
 'purchase', 'meter', 800, 1, (now() at time zone 'Europe/Berlin')::date - 30, 'manual');
insert into public.inventory_locations (id, organization_id, name, location_type) values
('39200000-0000-4000-8000-000000000042', '39200000-0000-4000-8000-000000000010', 'Hauptlager', 'storage');
-- A job without an order.
insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by) values
('39200000-0000-4000-8000-000000000050', '39200000-0000-4000-8000-000000000010', 'Wartung ohne Auftrag',
 'B-50', '39200000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '39200000-0000-4000-8000-000000000001');

create function pg_temp.expect_refusal(p_label text, p_statement text, p_refusal text) returns void
language plpgsql as $$
begin
  begin
    execute p_statement;
  exception when others then
    if sqlerrm is distinct from p_refusal and sqlstate is distinct from p_refusal then
      raise exception '% refused with % (%) instead of %', p_label, sqlerrm, sqlstate, p_refusal;
    end if;
    return;
  end;
  raise exception '% was not refused', p_label;
end;
$$;
grant execute on function pg_temp.expect_refusal(text, text, text) to service_role, authenticated;

create temporary table ids (name text primary key, id uuid not null);
grant select, insert on ids to service_role, authenticated;
create function pg_temp.id(p_name text) returns uuid language sql as $$
  select id from ids where name = p_name;
$$;
grant execute on function pg_temp.id(text) to service_role, authenticated;

create function pg_temp.priced(p_name text, p_quantity text, p_unit text, p_cents integer, p_amount integer,
  p_item uuid) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('kind', 'free', 'name', p_name, 'description', '',
    'quantity', p_quantity, 'unit', p_unit, 'unitLabel', case p_unit when 'meter' then 'm' else 'Stk.' end,
    'unitPriceCents', p_cents, 'priceQuantity', 1, 'taxRateBasisPoints', 1900, 'amountCents', p_amount,
    'source', case when p_item is not null then jsonb_build_object('kind', 'article', 'id', p_item) end,
    'purchaseCost', case when p_item is not null then jsonb_build_object('amountCents', 1000, 'priceQuantity', 1) end,
    'positionType', jsonb_build_object('kind', 'normal')));
$$;
grant execute on function pg_temp.priced(text, text, text, integer, integer, uuid) to service_role;

-- 1.1 the boiler, 1.2 12,5 m pipe, 1.3 a credit for the old boiler; 2.1 the Montage. 5.746,25 € net.
create function pg_temp.content() returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('title', 'Wärmeerzeuger', 'netCents', 494625, 'positions', jsonb_build_array(
      pg_temp.priced('Gas-Brennwerttherme 25 kW', '1', 'piece', 489000, 489000, '39200000-0000-4000-8000-000000000040'),
      pg_temp.priced('Kupferrohr 15 mm', '12.5', 'meter', 1250, 15625, '39200000-0000-4000-8000-000000000041'),
      pg_temp.priced('Gutschrift Altgerät', '-1', 'piece', 10000, -10000, null))),
    jsonb_build_object('title', 'Montage', 'netCents', 80000, 'positions', jsonb_build_array(
      pg_temp.priced('Montagepauschale', '1', 'piece', 80000, 80000, null))));
$$;
grant execute on function pg_temp.content() to service_role;

-- A billing step of the converted job as Büro under a fresh key, unless named.
create function pg_temp.save(p_positions jsonb, p_expected integer, p_key uuid default gen_random_uuid(),
  p_corrects uuid default null, p_actor uuid default '39200000-0000-4000-8000-000000000002',
  p_organization uuid default '39200000-0000-4000-8000-000000000010', p_work uuid default null)
returns jsonb language sql as $$
  select public.save_billing_step(p_actor, p_organization, 'job', coalesce(p_work, pg_temp.id('job')),
    p_expected, p_key, p_corrects, p_positions);
$$;
grant execute on function pg_temp.save(jsonb, integer, uuid, uuid, uuid, uuid, uuid) to service_role;

-- A position of the order line numbered p_number at the line's own price.
create function pg_temp.ordered(p_number text, p_quantity text, p_decision text default 'billable',
  p_reason text default null) returns jsonb language sql as $$
  select jsonb_build_object('sourceKind', 'auftragsumfang', 'sourceId', line.id, 'quantity', p_quantity,
    'decision', p_decision, 'reason', p_reason, 'unitPriceCents', line.unit_price_cents,
    'priceQuantity', line.price_quantity, 'taxRateBasisPoints', line.tax_rate_basis_points,
    'amountCents', 0)
  from public.order_lines line
  join public.orders work_order on work_order.id = line.order_id
  where work_order.job_id = pg_temp.id('job') and line.number = p_number;
$$;
grant execute on function pg_temp.ordered(text, text, text, text) to service_role;

-- A position of the used pipe at 15 € per meter; a cost basis of p_cost cents per meter, which a
-- correction names and a new step's position may name in vain.
create function pg_temp.material(p_quantity text, p_decision text default 'billable', p_reason text default null,
  p_cost bigint default null) returns jsonb language sql as $$
  select jsonb_build_object('sourceKind', 'material', 'sourceId', pg_temp.id('pipe'), 'quantity', p_quantity,
    'decision', p_decision, 'reason', p_reason, 'unitPriceCents', 1500, 'priceQuantity', 1,
    'taxRateBasisPoints', 1900, 'amountCents', 0, 'costAmountCents', p_cost,
    'costPriceQuantity', case when p_cost is not null then 1 end, 'unitLabel', 'm');
$$;
grant execute on function pg_temp.material(text, text, text, bigint) to service_role;

set local role service_role;
-- The accepted offer becomes a job; its boiler and pipe are planned as its material.
do $$
declare
  v_offer uuid := public.create_offer('39200000-0000-4000-8000-000000000002', '39200000-0000-4000-8000-000000000010',
    gen_random_uuid(), 'Heizung Hofweg 1', '39200000-0000-4000-8000-000000000020', null, null, null, null);
  v_document uuid := gen_random_uuid();
  v_answer jsonb;
begin
  perform public.save_offer_content('39200000-0000-4000-8000-000000000002',
    '39200000-0000-4000-8000-000000000010', v_offer, 1, gen_random_uuid(), pg_temp.content(),
    '{"netCents": 574625, "taxCents": 109179, "grossCents": 683804, "positionTypes": true}');
  perform public.send_offer('39200000-0000-4000-8000-000000000002', '39200000-0000-4000-8000-000000000010',
    v_offer, 1, 2, gen_random_uuid(), 'post', (now() at time zone 'Europe/Berlin')::date,
    'Hausverwaltung Lindenhof GmbH', 'Hofweg 1, 10117 Berlin', '{"site": null, "positionTypes": true}', v_document,
    '39200000-0000-4000-8000-000000000010/' || v_document || '/Angebot.pdf', 'Angebot.pdf', 2048, repeat('b', 64));
  perform public.accept_offer('39200000-0000-4000-8000-000000000002', '39200000-0000-4000-8000-000000000010',
    v_offer, 2, gen_random_uuid(), 1, 'Erika Musterfrau', (now() at time zone 'Europe/Berlin')::date,
    'unterschrift', '', '{}', '{"netCents": 574625, "taxCents": 109179, "grossCents": 683804}');
  v_answer := public.convert_offer_to_work('39200000-0000-4000-8000-000000000002',
    '39200000-0000-4000-8000-000000000010', v_offer, 3, gen_random_uuid(), 'job', 'Heizung Hofweg 1');
  insert into ids values ('job', (v_answer ->> 'workId')::uuid);
  insert into ids select 'pipe', line.id from public.job_material_lines line
  where line.organization_id = '39200000-0000-4000-8000-000000000010' and line.job_id = pg_temp.id('job')
    and line.item_id = '39200000-0000-4000-8000-000000000041';
end;
$$;

-- 13 m pipe taken, 10 m and 3 m used, the first use corrected by 0,5 m: 12,5 m used. The take no
-- longer moves the billable quantity, which only a billing step writes.
do $$
declare
  v_first uuid;
  v_line public.job_material_lines;
begin
  perform public.record_inventory_movement('39200000-0000-4000-8000-000000000010',
    '39200000-0000-4000-8000-000000000002', '39200000-0000-4000-8000-000000000041',
    '39200000-0000-4000-8000-000000000042', 'initial_count', 20);
  perform public.record_inventory_movement('39200000-0000-4000-8000-000000000010',
    '39200000-0000-4000-8000-000000000002', '39200000-0000-4000-8000-000000000041',
    '39200000-0000-4000-8000-000000000042', 'job_take', -13, pg_temp.id('job'), null, pg_temp.id('pipe'));
  perform public.record_job_material_use('39200000-0000-4000-8000-000000000010',
    '39200000-0000-4000-8000-000000000002', pg_temp.id('pipe'), 10);
  perform public.record_job_material_use('39200000-0000-4000-8000-000000000010',
    '39200000-0000-4000-8000-000000000002', pg_temp.id('pipe'), 3);
  select event.id into v_first from public.job_material_use_events event
  where event.organization_id = '39200000-0000-4000-8000-000000000010'
    and event.job_material_line_id = pg_temp.id('pipe') and event.quantity = 10;
  perform public.record_job_material_use('39200000-0000-4000-8000-000000000010',
    '39200000-0000-4000-8000-000000000002', pg_temp.id('pipe'), -0.5, 'Verschnitt doppelt gezählt', v_first);
  select * into v_line from public.job_material_lines where id = pg_temp.id('pipe');
  if v_line.taken_quantity is distinct from 13.000 or v_line.used_quantity is distinct from 12.500
    or v_line.billable_quantity is distinct from 0.000 then
    raise exception 'a take must leave the billable quantity to the billing steps, the line is %', to_jsonb(v_line);
  end if;
end;
$$;

-- Step 1: the boiler, 5 of 12,5 m ordered pipe, the credit, 10 m used pipe billable and 2,5 m
-- excluded with its cost. The step leaves the job's row alone: its updated_at ages and orders the
-- job's Übergabe (lib/attention/handover-tasks.ts).
do $$
declare
  v_job_row tid := (select ctid from public.jobs where id = pg_temp.id('job'));
  v_answer jsonb := pg_temp.save(jsonb_build_array(pg_temp.ordered('1.1', '1'), pg_temp.ordered('1.2', '5'),
    pg_temp.ordered('1.3', '-1'), pg_temp.material('10', 'billable', null, 800),
    pg_temp.material('2.5', 'excluded', 'Gewährleistung', 800)), 0, '39200000-0000-4000-8000-000000000101');
  v_step public.billing_steps;
  v_positions text[];
begin
  insert into ids values ('step1', (v_answer ->> 'stepId')::uuid);
  select * into v_step from public.billing_steps where id = pg_temp.id('step1');
  if v_answer ->> 'number' is distinct from '1' or v_answer ->> 'replay' is distinct from 'false'
    or v_step.job_id is distinct from pg_temp.id('job') or v_step.project_id is not null
    or v_step.created_by is distinct from '39200000-0000-4000-8000-000000000002'
    or v_step.corrects_step_id is not null then
    raise exception 'the first step answered % and was written as %', v_answer, to_jsonb(v_step);
  end if;
  if (select ctid from public.jobs where id = pg_temp.id('job')) is distinct from v_job_row then
    raise exception 'a step must leave its job''s row, whose updated_at ages its Übergabe, alone';
  end if;
  select array_agg(position.position || ' ' || position.name || ' ' || position.quantity || ' '
      || position.unit_label || ' ' || position.decision || ' ' || coalesce(position.exclusion_reason, '-') || ' '
      || position.unit_price_cents order by position.position)
  into v_positions
  from public.billing_step_positions position where position.step_id = pg_temp.id('step1');
  if v_positions is distinct from array['1 Gas-Brennwerttherme 25 kW 1.000 Stk. billable - 489000',
      '2 Kupferrohr 15 mm 5.000 m billable - 1250', '3 Gutschrift Altgerät -1.000 Stk. billable - 10000',
      '4 Kupferrohr 15 mm 10.000 m billable - 1500', '5 Kupferrohr 15 mm 2.500 m excluded Gewährleistung 1500'] then
    raise exception 'the first step''s positions must take their text and unit from their sources, not %', v_positions;
  end if;
end;
$$;

-- An excluded item keeps its cost basis: 8 € per meter, as its use kept it.
do $$
begin
  if (select position.cost_amount_cents || ' ' || position.cost_price_quantity
      from public.billing_step_positions position
      where position.step_id = pg_temp.id('step1') and position.decision = 'excluded') is distinct from '800 1' then
    raise exception 'an excluded item must keep its cost basis';
  end if;
end;
$$;

-- The reviewed material reaches its line: 10 m handed on as billable.
do $$
declare
  v_line public.job_material_lines;
begin
  select * into v_line from public.job_material_lines where id = pg_temp.id('pipe');
  if v_line.billable_quantity is distinct from 10.000 or v_line.is_billable is distinct from true then
    raise exception 'the step must write the billable material to its line, the line is %', to_jsonb(v_line);
  end if;
end;
$$;

-- What remains equals ordered (or used) minus handed on.
do $$
declare
  v_review jsonb := public.get_billing_review('39200000-0000-4000-8000-000000000010', 'job', pg_temp.id('job'));
  v_pipe jsonb;
  v_material jsonb;
begin
  select line into v_pipe from jsonb_array_elements(v_review -> 'orders' -> 0 -> 'lines') line
  where line ->> 'number' = '1.2';
  select item into v_material from jsonb_array_elements(v_review -> 'material') item
  where (item ->> 'lineId')::uuid = pg_temp.id('pipe');
  if (v_pipe ->> 'quantity')::numeric - (v_pipe ->> 'billable')::numeric - (v_pipe ->> 'excluded')::numeric
      is distinct from 7.5
    or (v_material ->> 'billable')::numeric + (v_material ->> 'excluded')::numeric is distinct from 12.5
    or jsonb_array_length(v_review -> 'orders' -> 0 -> 'lines') is distinct from 4
    or jsonb_array_length(v_review -> 'steps') is distinct from 1
    or v_review -> 'steps' -> 0 -> 'positions' -> 4 ->> 'costAmountCents' is distinct from '800'
    or v_review -> 'steps' -> 0 -> 'positions' -> 4 ->> 'costPriceQuantity' is distinct from '1'
    or v_review -> 'steps' -> 0 -> 'positions' -> 4 ? 'costCents'
    or v_review -> 'steps' -> 0 -> 'createdBy' ->> 'firstName' is distinct from 'Max' then
    raise exception 'the review must show what remains, it read %', v_review;
  end if;
end;
$$;

-- A repeated press answers the first step and writes nothing, also from a page that shows the step
-- already and with another quantity that would fit into what remains.
do $$
declare
  v_expected integer;
  v_answer jsonb;
begin
  foreach v_expected in array array[0, 1] loop
    v_answer := pg_temp.save(jsonb_build_array(pg_temp.ordered('1.2', '1')), v_expected,
      '39200000-0000-4000-8000-000000000101');
    if v_answer ->> 'replay' is distinct from 'true' or (v_answer ->> 'stepId')::uuid is distinct from pg_temp.id('step1')
      or (select count(*) from public.billing_steps where job_id = pg_temp.id('job')) <> 1 then
      raise exception 'a repeated press must answer the first step, it answered %', v_answer;
    end if;
  end loop;
end;
$$;

select pg_temp.expect_refusal('a step from a page that missed the first one',
  'select pg_temp.save(jsonb_build_array(pg_temp.ordered(''1.2'', ''1'')), 0)', 'billing_changed');
select pg_temp.expect_refusal('more ordered pipe than remains',
  'select pg_temp.save(jsonb_build_array(pg_temp.ordered(''1.2'', ''7.501'')), 1)', 'quantity_exceeds_remaining');
select pg_temp.expect_refusal('a boiler handed on twice',
  'select pg_temp.save(jsonb_build_array(pg_temp.ordered(''1.1'', ''0.001'')), 1)', 'quantity_exceeds_remaining');
select pg_temp.expect_refusal('a credit handed on twice',
  'select pg_temp.save(jsonb_build_array(pg_temp.ordered(''1.3'', ''-0.001'')), 1)', 'quantity_exceeds_remaining');
select pg_temp.expect_refusal('more used pipe than remains',
  'select pg_temp.save(jsonb_build_array(pg_temp.material(''0.001'')), 1)', 'quantity_exceeds_remaining');
select pg_temp.expect_refusal('a negative quantity outside a correction',
  'select pg_temp.save(jsonb_build_array(pg_temp.ordered(''2.1'', ''-1'')), 1)', 'quantity_exceeds_remaining');
select pg_temp.expect_refusal('two positions that together exceed what remains',
  'select pg_temp.save(jsonb_build_array(pg_temp.ordered(''1.2'', ''4''), pg_temp.ordered(''1.2'', ''4'', ''excluded'', ''Gewährleistung'')), 1)',
  'quantity_exceeds_remaining');
select pg_temp.expect_refusal('a source decided twice in one step',
  'select pg_temp.save(jsonb_build_array(pg_temp.ordered(''1.2'', ''1''), pg_temp.ordered(''1.2'', ''1'')), 1)',
  '23505');
select pg_temp.expect_refusal('an order line at another price',
  'select pg_temp.save(jsonb_build_array(pg_temp.ordered(''1.2'', ''1'') || ''{"unitPriceCents": 1}''), 1)',
  'source_not_found');
-- A step of the organization's other job, the one without an order, as a fixture row.
with step as (
  insert into public.billing_steps (organization_id, job_id, number, attempt_key, created_by)
  values ('39200000-0000-4000-8000-000000000010', '39200000-0000-4000-8000-000000000050', 1, gen_random_uuid(),
    '39200000-0000-4000-8000-000000000002')
  returning id)
insert into ids select 'other_step', step.id from step;
select pg_temp.expect_refusal('a correction of a step of another work',
  format('select pg_temp.save(jsonb_build_array(pg_temp.ordered(''1.2'', ''-1'')), 1, gen_random_uuid(), %L)',
    pg_temp.id('other_step')), 'step_not_found');
select pg_temp.expect_refusal('a correction of a step that does not exist',
  format('select pg_temp.save(jsonb_build_array(pg_temp.ordered(''1.2'', ''-1'')), 1, gen_random_uuid(), %L)',
    gen_random_uuid()), 'step_not_found');
select pg_temp.expect_refusal('a step of work without an order',
  'select pg_temp.save(jsonb_build_array(pg_temp.ordered(''1.2'', ''1'')), 0, gen_random_uuid(), null,
    ''39200000-0000-4000-8000-000000000002'', ''39200000-0000-4000-8000-000000000010'',
    ''39200000-0000-4000-8000-000000000050'')', 'work_without_order');
select pg_temp.expect_refusal('a project id that names a job',
  'select public.save_billing_step(''39200000-0000-4000-8000-000000000002'',
    ''39200000-0000-4000-8000-000000000010'', ''project'', ''39200000-0000-4000-8000-000000000050'', 0,
    gen_random_uuid(), null, jsonb_build_array(pg_temp.ordered(''1.2'', ''1'')))', 'work_not_found');
select pg_temp.expect_refusal('an employee''s step',
  'select pg_temp.save(jsonb_build_array(pg_temp.ordered(''1.2'', ''1'')), 1, gen_random_uuid(), null,
    ''39200000-0000-4000-8000-000000000003'')', 'not_authorized');
select pg_temp.expect_refusal('a step by a foreign organization''s admin',
  'select pg_temp.save(jsonb_build_array(pg_temp.ordered(''1.2'', ''1'')), 1, gen_random_uuid(), null,
    ''39200000-0000-4000-8000-000000000004'')', 'not_authorized');
select pg_temp.expect_refusal('a step on another organization''s work',
  'select pg_temp.save(jsonb_build_array(pg_temp.ordered(''1.2'', ''1'')), 1, gen_random_uuid(), null,
    ''39200000-0000-4000-8000-000000000004'', ''39200000-0000-4000-8000-000000000011'')', 'work_not_found');

-- Step 2: the rest of the ordered pipe, and the Montage excluded as Gewährleistung. Order lines alone
-- change no published row of their own, so the step touches its organization's billing review
-- signal in the same call: the table is on the Realtime publication, and another session's open
-- review reads again (werk-flow/werkflow-planning#800). This proves the database signal, not its
-- delivery to a browser. The job's row stays as it was: its updated_at is the fallback completion
-- day that ages the job's Übergabe and the order of the Übergabe tasks (lib/attention/handover-tasks.ts).
do $$
declare
  v_before tid := (select ctid from public.jobs where id = pg_temp.id('job'));
  -- Step 1 created the signal row; this step must write a new version of it.
  v_signal_before tid := (select ctid from public.billing_review_signals
    where organization_id = '39200000-0000-4000-8000-000000000010');
  v_answer jsonb := pg_temp.save(jsonb_build_array(pg_temp.ordered('1.2', '7.5'),
    pg_temp.ordered('2.1', '1', 'excluded', 'Gewährleistung')), 1);
  v_signal public.billing_review_signals;
begin
  insert into ids values ('step2', (v_answer ->> 'stepId')::uuid);
  if v_answer ->> 'number' is distinct from '2' then
    raise exception 'the second step answered %', v_answer;
  end if;
  if (select ctid from public.jobs where id = pg_temp.id('job')) is distinct from v_before then
    raise exception 'a step must leave its job''s row, whose updated_at ages its Übergabe, alone';
  end if;
  select * into v_signal from public.billing_review_signals
  where organization_id = '39200000-0000-4000-8000-000000000010';
  if v_signal_before is null or (select ctid from public.billing_review_signals
      where organization_id = '39200000-0000-4000-8000-000000000010') is not distinct from v_signal_before
    or v_signal.updated_at is distinct from now() then
    raise exception 'a step of order lines alone must touch its organization''s billing review signal, it holds %',
      to_jsonb(v_signal);
  end if;
  -- The answer names the signal and its stamp, so the saving tab knows its own echo.
  if (v_answer ->> 'signalId')::uuid is distinct from v_signal.id
    or (v_answer ->> 'updatedAt')::timestamptz is distinct from v_signal.updated_at then
    raise exception 'a step must answer its signal and stamp, it answered %', v_answer;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
    and schemaname = 'public' and tablename = 'billing_review_signals') then
    raise exception 'billing_review_signals must be on the Realtime publication the open review listens to';
  end if;
end;
$$;

-- A correction is a new step naming the one it corrects: it hands back 2 m of step 1's ordered pipe,
-- which remain again; it cannot hand back what its step never held.
select pg_temp.expect_refusal('a correction of a source its step never held',
  format('select pg_temp.save(jsonb_build_array(pg_temp.ordered(''1.1'', ''-1'')), 2, gen_random_uuid(), %L)',
    pg_temp.id('step2')), 'quantity_exceeds_remaining');
select pg_temp.expect_refusal('a correction that hands back more than was handed on',
  format('select pg_temp.save(jsonb_build_array(pg_temp.ordered(''1.1'', ''-2'')), 2, gen_random_uuid(), %L)',
    pg_temp.id('step1')), 'quantity_exceeds_remaining');
do $$
declare
  v_answer jsonb := pg_temp.save(jsonb_build_array(pg_temp.ordered('1.2', '-2')), 2, gen_random_uuid(),
    pg_temp.id('step1'));
begin
  if (select step.corrects_step_id from public.billing_steps step where step.id = (v_answer ->> 'stepId')::uuid)
      is distinct from pg_temp.id('step1')
    or (select total.available - total.billable - total.excluded
        from app_private.billing_source_totals('39200000-0000-4000-8000-000000000010',
          array[(pg_temp.ordered('1.2', '0') ->> 'sourceId')::uuid], '{}') total) is distinct from 2.000 then
    raise exception 'a correction must name its step and leave 2 m of ordered pipe, it answered %', v_answer;
  end if;
end;
$$;

-- A correction is bound by its own step: step 1 handed on 5 m ordered pipe and its correction 2 m
-- back, so 4 m more are refused although step 2's 7,5 m keep the source's total above 0. It hands
-- back only, and only at the corrected position's price.
select pg_temp.expect_refusal('a correction beyond what its step still holds',
  format('select pg_temp.save(jsonb_build_array(pg_temp.ordered(''1.2'', ''-4'')), 3, gen_random_uuid(), %L)',
    pg_temp.id('step1')), 'quantity_exceeds_remaining');
select pg_temp.expect_refusal('a correction that hands on',
  format('select pg_temp.save(jsonb_build_array(pg_temp.ordered(''1.2'', ''1'')), 3, gen_random_uuid(), %L)',
    pg_temp.id('step2')), 'quantity_exceeds_remaining');
select pg_temp.expect_refusal('a correction at another price',
  format('select pg_temp.save(jsonb_build_array(pg_temp.material(''-1'', ''billable'', null, 800)
    || ''{"unitPriceCents": 1600}''), 3, gen_random_uuid(), %L)', pg_temp.id('step1')),
  'quantity_exceeds_remaining');
select pg_temp.expect_refusal('a correction at another cost basis',
  format('select pg_temp.save(jsonb_build_array(pg_temp.material(''-1'', ''billable'', null, 950)),
    3, gen_random_uuid(), %L)', pg_temp.id('step1')), 'quantity_exceeds_remaining');

-- A later correction event lowers the used pipe to 11,5 m: no new step hands on more, a correction
-- of step 1 hands 1 m back, and the line keeps what remains billable.
do $$
declare
  v_second uuid;
  v_answer jsonb;
begin
  select event.id into v_second from public.job_material_use_events event
  where event.organization_id = '39200000-0000-4000-8000-000000000010'
    and event.job_material_line_id = pg_temp.id('pipe') and event.quantity = 3;
  perform public.record_job_material_use('39200000-0000-4000-8000-000000000010',
    '39200000-0000-4000-8000-000000000002', pg_temp.id('pipe'), -1, 'Rest zurück ins Lager', v_second);
  v_answer := pg_temp.save(jsonb_build_array(pg_temp.material('-1', 'billable', null, 800)), 3, gen_random_uuid(),
    pg_temp.id('step1'));
  if (select line.billable_quantity from public.job_material_lines line where line.id = pg_temp.id('pipe'))
      is distinct from 9.000 then
    raise exception 'the correction must leave 9 m billable on the line';
  end if;
end;
$$;
select pg_temp.expect_refusal('a correction of a correction',
  format('select pg_temp.save(jsonb_build_array(pg_temp.ordered(''1.2'', ''1'')), 4, gen_random_uuid(), %L)',
    (select step.id from public.billing_steps step
     where step.job_id = pg_temp.id('job') and step.corrects_step_id is not null order by step.number limit 1)),
  'step_is_correction');
select pg_temp.expect_refusal('used pipe beyond the corrected use',
  'select pg_temp.save(jsonb_build_array(pg_temp.material(''0.001'')), 4)', 'quantity_exceeds_remaining');

-- 0,5 m more is used a second later, at a purchase price risen to 9,50 € per meter: the event as
-- record_job_material_use writes it, stamped later than this transaction's other uses. A step whose page
-- still read the old cost keeps the newest use's: the database reads it with what remains, under the
-- line's lock.
reset role;
insert into public.job_material_use_events (organization_id, job_id, job_material_line_id, item_id, unit, quantity,
  cost_amount_cents, cost_price_quantity, actor_id, created_at)
values ('39200000-0000-4000-8000-000000000010', pg_temp.id('job'), pg_temp.id('pipe'),
  '39200000-0000-4000-8000-000000000041', 'meter', 0.5, 950, 1, '39200000-0000-4000-8000-000000000002',
  now() + interval '1 second');
set local role service_role;
do $$
declare
  v_answer jsonb := pg_temp.save(jsonb_build_array(pg_temp.material('0.5', 'billable', null, 800)), 4);
  v_position public.billing_step_positions;
begin
  select * into v_position from public.billing_step_positions position
  where position.step_id = (v_answer ->> 'stepId')::uuid;
  if v_position.cost_amount_cents is distinct from 950 or v_position.cost_price_quantity is distinct from 1 then
    raise exception 'a new step must keep its line''s newest use''s cost basis, not the page''s, it kept %',
      to_jsonb(v_position);
  end if;
end;
$$;

-- A step and its positions never change.
select pg_temp.expect_refusal('the server''s change of a step',
  format('update public.billing_steps set number = 9 where id = %L', pg_temp.id('step1')), '42501');
select pg_temp.expect_refusal('the server''s change of a position',
  format('update public.billing_step_positions set quantity = 9 where step_id = %L', pg_temp.id('step1')), '42501');
select pg_temp.expect_refusal('the server''s deletion of a step',
  format('delete from public.billing_steps where id = %L', pg_temp.id('step1')), '42501');
reset role;
-- Step 2 has no correction, so no foreign key holds it: only the ledger guard refuses.
select pg_temp.expect_refusal('an owner''s deletion of a step',
  format('delete from public.billing_steps where id = %L', pg_temp.id('step2')),
  'event_ledger_history_immutable');
select pg_temp.expect_refusal('an owner''s change of a step',
  format('update public.billing_steps set number = 9 where id = %L', pg_temp.id('step1')),
  'event_ledger_history_immutable');
select pg_temp.expect_refusal('an owner''s change of a position',
  format('update public.billing_step_positions set quantity = 9 where step_id = %L', pg_temp.id('step1')),
  'event_ledger_history_immutable');
select pg_temp.expect_refusal('an owner''s deletion of a position',
  format('delete from public.billing_step_positions where step_id = %L', pg_temp.id('step1')),
  'event_ledger_history_immutable');

-- No signed-in role reads a step, a position or its cost, and none calls a function.
do $$
declare
  v_granted text;
begin
  select string_agg(table_name || '.' || column_name, ', ') into v_granted
  from information_schema.columns
  where table_schema = 'public' and table_name in ('billing_steps', 'billing_step_positions')
    and (has_column_privilege('authenticated', format('public.%I', table_name), column_name, 'SELECT')
      or has_column_privilege('anon', format('public.%I', table_name), column_name, 'SELECT'));
  if v_granted is not null then
    raise exception 'a signed-in role may select %', v_granted;
  end if;
end;
$$;
select set_config('request.jwt.claims',
  json_build_object('sub', '39200000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);
set local role authenticated;
select pg_temp.expect_refusal('the employee''s read of steps', 'select * from public.billing_steps', '42501');
select pg_temp.expect_refusal('the employee''s read of a cost', 'select cost_amount_cents from public.billing_step_positions',
  '42501');
select pg_temp.expect_refusal('the employee''s review read',
  format('select public.get_billing_review(''39200000-0000-4000-8000-000000000010'', ''job'', %L)',
    pg_temp.id('job')), '42501');
select pg_temp.expect_refusal('the employee''s step',
  format('select public.save_billing_step(''39200000-0000-4000-8000-000000000003'', ''39200000-0000-4000-8000-000000000010'', ''job'',
    %L, 4, gen_random_uuid(), null, ''[{}]'')', pg_temp.id('job')), '42501');
-- The billing review signal reaches the office only: the employee hears no step.
do $$
begin
  if exists (select 1 from public.billing_review_signals) then
    raise exception 'the employee must not read the billing review signal';
  end if;
end;
$$;
reset role;
-- Büro reads its organization's signal and writes none; anon reads nothing.
select set_config('request.jwt.claims',
  json_build_object('sub', '39200000-0000-4000-8000-000000000002', 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.billing_review_signals
      where organization_id = '39200000-0000-4000-8000-000000000010') is distinct from 1::bigint then
    raise exception 'Büro must read its organization''s billing review signal';
  end if;
end;
$$;
select pg_temp.expect_refusal('Büro''s write of the billing review signal',
  'update public.billing_review_signals set updated_at = now()', '42501');
reset role;
do $$
begin
  if has_table_privilege('anon', 'public.billing_review_signals', 'SELECT') then
    raise exception 'anon must not read the billing review signal';
  end if;
end;
$$;
select set_config('request.jwt.claims',
  json_build_object('sub', '39200000-0000-4000-8000-000000000004', 'role', 'authenticated')::text, true);
set local role authenticated;
select pg_temp.expect_refusal('a foreign organization''s admin''s read of steps', 'select * from public.billing_steps', '42501');
select pg_temp.expect_refusal('a foreign organization''s admin''s read of a cost', 'select cost_amount_cents from public.billing_step_positions',
  '42501');
select pg_temp.expect_refusal('a foreign organization''s admin''s review read',
  format('select public.get_billing_review(''39200000-0000-4000-8000-000000000010'', ''job'', %L)',
    pg_temp.id('job')), '42501');
select pg_temp.expect_refusal('a foreign organization''s admin''s step',
  format('select public.save_billing_step(''39200000-0000-4000-8000-000000000004'', ''39200000-0000-4000-8000-000000000010'', ''job'',
    %L, 4, gen_random_uuid(), null, ''[{}]'')', pg_temp.id('job')), '42501');
do $$
begin
  if exists (select 1 from public.billing_review_signals
             where organization_id = '39200000-0000-4000-8000-000000000010') then
    raise exception 'a foreign organization''s admin must not read the billing review signal';
  end if;
end;
$$;
reset role;

-- The organization's teardown takes every step and position, a correction and the step it names included.
do $$
begin
  perform set_config('app.deleting_organization_ids', '39200000-0000-4000-8000-000000000010', true);
  delete from public.organizations where id = '39200000-0000-4000-8000-000000000010';
  if exists (select 1 from public.billing_steps where organization_id = '39200000-0000-4000-8000-000000000010')
    or exists (
      select 1 from public.billing_step_positions where organization_id = '39200000-0000-4000-8000-000000000010')
  then
    raise exception 'the organization''s teardown must take its billing steps and positions';
  end if;
end;
$$;

rollback;
