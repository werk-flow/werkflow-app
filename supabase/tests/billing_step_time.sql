-- Approved time and travel join the billing step: a step's time positions
-- never change; a Zeitkorrektur after a step leaves the difference as
-- remaining, positive or negative, and a negative one becomes a credit; a step
-- checks the approved hours it carries against the organization's time
-- revision under its lock; employee and a foreign organization read nothing
-- (migration 20271001160000_bill_approved_time_and_travel_per_billing_step.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('39300000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'billing-time-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('39300000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'billing-time-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('39300000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'billing-time-employee@example.test', '', now(), '{}',
 '{"first_name":"Lena","last_name":"Monteurin"}', now(), now()),
('39300000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'billing-time-outsider@example.test', '', now(), '{}',
 '{"first_name":"Otto","last_name":"Fremd"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('39300000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Zeitabrechnung',
 '39300000-0000-4000-8000-000000000001', 'BILLTIME'),
('39300000-0000-4000-8000-000000000011', 'Fremde Haustechnik Zeitabrechnung',
 '39300000-0000-4000-8000-000000000004', 'BILLTIMO');
insert into public.organization_members (organization_id, user_id, role) values
('39300000-0000-4000-8000-000000000010', '39300000-0000-4000-8000-000000000002', 'buero'),
('39300000-0000-4000-8000-000000000010', '39300000-0000-4000-8000-000000000003', 'employee');
insert into public.clients (id, organization_id, name, client_type, address) values
('39300000-0000-4000-8000-000000000020', '39300000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin');
-- 30 the Monteurstunde at 68 € with a cost rate of 42 €; 31 the Fahrzeit at 55 € without one.
insert into public.leistungen (id, organization_id, leistung_number, name, kind, unit, tax_rate_basis_points) values
('39300000-0000-4000-8000-000000000030', '39300000-0000-4000-8000-000000000010', 'L-1', 'Monteurstunde',
 'arbeit', 'hour', 1900),
('39300000-0000-4000-8000-000000000031', '39300000-0000-4000-8000-000000000010', 'L-2', 'Fahrzeit',
 'anfahrt', 'hour', 1900);
insert into public.leistung_price_versions (organization_id, leistung_id, valid_from, sale_price_cents,
  cost_rate_cents) values
('39300000-0000-4000-8000-000000000010', '39300000-0000-4000-8000-000000000030',
 (now() at time zone 'Europe/Berlin')::date - 30, 6800, 4200),
('39300000-0000-4000-8000-000000000010', '39300000-0000-4000-8000-000000000031',
 (now() at time zone 'Europe/Berlin')::date - 30, 5500, null);
-- 50 a job of the organization without an order; 51 a job of the foreign organization.
insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by) values
('39300000-0000-4000-8000-000000000050', '39300000-0000-4000-8000-000000000010', 'Wartung ohne Auftrag',
 'B-50', '39300000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '39300000-0000-4000-8000-000000000001');
insert into public.clients (id, organization_id, name, client_type) values
('39300000-0000-4000-8000-000000000021', '39300000-0000-4000-8000-000000000011', 'Fremdkunde', 'privat');
insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by) values
('39300000-0000-4000-8000-000000000051', '39300000-0000-4000-8000-000000000011', 'Fremder Auftrag',
 'F-51', '39300000-0000-4000-8000-000000000021', 'nicht_bearbeitet', '39300000-0000-4000-8000-000000000004');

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

create temporary table ids (name text primary key, id uuid not null);
create function pg_temp.id(p_name text) returns uuid language sql as $$
  select id from ids where name = p_name;
$$;

-- What the server read of the organization's time before it read the approved hours.
create function pg_temp.revision() returns bigint language sql as $$
  select coalesce((select revision from public.time_timeline_revisions
    where organization_id = '39300000-0000-4000-8000-000000000010'), 0);
$$;

-- Lena's approved p_kind on p_job as a position: p_available hours approved, p_quantity handed on at
-- p_cents per hour, priced by the Leistung p_rate.
create function pg_temp.timed(p_quantity text, p_available text, p_decision text default 'billable',
  p_reason text default null, p_kind text default 'time', p_cents integer default 6800,
  p_rate uuid default '39300000-0000-4000-8000-000000000030', p_job uuid default null,
  p_cost bigint default null) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('sourceKind', p_kind,
    'sourceId', coalesce(p_job, pg_temp.id('job')) || ':39300000-0000-4000-8000-000000000003',
    'name', case p_kind when 'time' then 'Arbeitszeit' else 'Fahrtzeit' end, 'quantity', p_quantity,
    'available', p_available, 'decision', p_decision, 'reason', p_reason, 'unitPriceCents', p_cents,
    'priceQuantity', 1, 'taxRateBasisPoints', 1900, 'amountCents', case when p_decision = 'billable' then round(p_quantity::numeric * p_cents) else 0 end, 'rateLeistungId', p_rate,
    'costAmountCents', p_cost, 'costPriceQuantity', case when p_cost is not null then 1 end, 'unitLabel', 'Std'));
$$;

-- A step of the converted job as Büro under a fresh key, at the time revision the server read.
create function pg_temp.save(p_positions jsonb, p_expected integer, p_revision bigint default pg_temp.revision(),
  p_corrects uuid default null, p_actor uuid default '39300000-0000-4000-8000-000000000002',
  p_key uuid default gen_random_uuid())
returns jsonb language sql as $$
  select public.save_billing_step(p_actor, '39300000-0000-4000-8000-000000000010', 'job', pg_temp.id('job'),
    p_expected, p_key, p_corrects, p_positions, p_revision);
$$;

-- Recorded time of Lena changes: an approved entry of an earlier day, as a Zeitkorrektur's
-- application advances the same revision.
create function pg_temp.record_time() returns void language sql as $$
  insert into public.time_entries (user_id, organization_id, entry_type, timestamp, is_manual, status)
  values ('39300000-0000-4000-8000-000000000003', '39300000-0000-4000-8000-000000000010', 'clock_in',
    now() - interval '40 days' + (random() * interval '1 hour'), true, 'approved');
$$;
grant execute on all functions in schema pg_temp to service_role, authenticated;
grant select, insert on ids to service_role;
grant select on ids to authenticated;
select pg_temp.record_time();

set local role service_role;
-- The accepted offer becomes a job.
do $$
declare
  v_offer uuid := public.create_offer('39300000-0000-4000-8000-000000000002', '39300000-0000-4000-8000-000000000010',
    gen_random_uuid(), 'Heizung Hofweg 1', '39300000-0000-4000-8000-000000000020', null, null, null, null);
  v_document uuid := gen_random_uuid();
begin
  perform public.save_offer_content('39300000-0000-4000-8000-000000000002',
    '39300000-0000-4000-8000-000000000010', v_offer, 1, gen_random_uuid(), jsonb_build_array(
      jsonb_build_object('title', 'Montage', 'netCents', 80000, 'positions', jsonb_build_array(
        jsonb_build_object('kind', 'free', 'name', 'Montagepauschale', 'description', '', 'quantity', '1',
          'unit', 'piece', 'unitLabel', 'Stk.', 'unitPriceCents', 80000, 'priceQuantity', 1,
          'taxRateBasisPoints', 1900, 'amountCents', 80000, 'positionType', jsonb_build_object('kind', 'normal'))))),
    '{"netCents": 80000, "taxCents": 15200, "grossCents": 95200, "positionTypes": true}');
  perform public.send_offer('39300000-0000-4000-8000-000000000002', '39300000-0000-4000-8000-000000000010',
    v_offer, 1, 2, gen_random_uuid(), 'post', (now() at time zone 'Europe/Berlin')::date,
    'Hausverwaltung Lindenhof GmbH', 'Hofweg 1, 10117 Berlin', '{"site": null, "positionTypes": true}', v_document,
    '39300000-0000-4000-8000-000000000010/' || v_document || '/Angebot.pdf', 'Angebot.pdf', 2048, repeat('b', 64));
  perform public.accept_offer('39300000-0000-4000-8000-000000000002', '39300000-0000-4000-8000-000000000010',
    v_offer, 2, gen_random_uuid(), 1, 'Erika Musterfrau', (now() at time zone 'Europe/Berlin')::date,
    'unterschrift', '', '{}', '{"netCents": 80000, "taxCents": 15200, "grossCents": 95200}');
  insert into ids values ('job', (public.convert_offer_to_work('39300000-0000-4000-8000-000000000002',
    '39300000-0000-4000-8000-000000000010', v_offer, 3, gen_random_uuid(), 'job', 'Heizung Hofweg 1')
    ->> 'workId')::uuid);
end;
$$;

-- Step 1: 4,5 h approved time billable at 68 € and 1,25 h travel excluded as Anfahrt pauschal.
-- The time position keeps its Leistung's cost rate of today; the travel none, its Leistung has none.
do $$
declare
  v_step jsonb := pg_temp.save(jsonb_build_array(pg_temp.timed('4.5', '4.5'),
    pg_temp.timed('1.25', '1.25', 'excluded', 'Anfahrt pauschal', 'travel', 5500,
      '39300000-0000-4000-8000-000000000031')), 0);
  v_kept text;
begin
  insert into ids values ('step1', (v_step ->> 'stepId')::uuid);
  select string_agg(format('%s %s %s %s %s %s %s', position.source_kind, position.name, position.quantity,
      position.unit, position.decision, coalesce(position.cost_amount_cents::text, '-'), position.source_key),
      ' | ' order by position.position)
    into v_kept
  from public.billing_step_positions position where position.step_id = (v_step ->> 'stepId')::uuid;
  if v_kept is distinct from format(
    'time Arbeitszeit 4.500 hour billable 4200 time:%1$s:39300000-0000-4000-8000-000000000003 | travel Fahrtzeit 1.250 hour excluded - travel:%1$s:39300000-0000-4000-8000-000000000003',
    pg_temp.id('job'))
  then
    raise exception 'step 1 kept %', v_kept;
  end if;
end;
$$;

-- The step checked its hours against the time revision the server read: a step that read before a
-- change of recorded time is refused, also without a revision; an order line needs none.
reset role;
do $$
declare
  v_revision bigint := pg_temp.revision();
begin
  perform pg_temp.record_time();
  set local role service_role;
  perform pg_temp.expect_refusal('a step after a change of recorded time',
    format('select pg_temp.save(%L, 1, %s)', jsonb_build_array(pg_temp.timed('0.5', '5')), v_revision),
    'time_changed');
end;
$$;
select pg_temp.expect_refusal('a time step without a revision',
  format('select pg_temp.save(%L, 1, null)', jsonb_build_array(pg_temp.timed('0.5', '5'))), 'time_changed');

-- The approved hours a position carries are its source's own: one total per source, never negative.
select pg_temp.expect_refusal('a time position without its approved hours',
  format('select pg_temp.save(%L, 1)', jsonb_build_array(pg_temp.timed('0.5', '5') - 'available')),
  'invalid_input');
select pg_temp.expect_refusal('negative approved hours',
  format('select pg_temp.save(%L, 1)', jsonb_build_array(pg_temp.timed('0.5', '-1'))), 'invalid_input');
select pg_temp.expect_refusal('two approved totals of one source',
  format('select pg_temp.save(%L, 1)', jsonb_build_array(pg_temp.timed('0.5', '5'),
    pg_temp.timed('0.1', '5.5', 'excluded', 'Gewährleistung'))), 'invalid_input');
-- Time of a job of no work of the step, of another organization, or without a name is not a source.
select pg_temp.expect_refusal('time of a job outside the work',
  format('select pg_temp.save(%L, 1)', jsonb_build_array(pg_temp.timed('0.5', '1', p_job =>
    '39300000-0000-4000-8000-000000000050'))), 'source_not_found');
select pg_temp.expect_refusal('time of another organization''s job',
  format('select pg_temp.save(%L, 1)', jsonb_build_array(pg_temp.timed('0.5', '1', p_job =>
    '39300000-0000-4000-8000-000000000051'))), 'source_not_found');
select pg_temp.expect_refusal('time without a name',
  format('select pg_temp.save(%L, 1)', jsonb_build_array(pg_temp.timed('0.5', '5') || '{"name": " "}')),
  'source_not_found');

-- A Zeitkorrektur lowers Lena's approved time to 4 h. Step 1 stays as it was; 0,5 h remain to be
-- credited: more time, a larger credit and an excluded credit of billed time are refused.
select pg_temp.expect_refusal('more time after a lowering Zeitkorrektur',
  format('select pg_temp.save(%L, 1)', jsonb_build_array(pg_temp.timed('0.5', '4'))), 'quantity_exceeds_remaining');
select pg_temp.expect_refusal('a credit beyond the lowered time',
  format('select pg_temp.save(%L, 1)', jsonb_build_array(pg_temp.timed('-1', '4'))), 'quantity_exceeds_remaining');
select pg_temp.expect_refusal('an excluded credit of billed time',
  format('select pg_temp.save(%L, 1)', jsonb_build_array(pg_temp.timed('-0.5', '4', 'excluded', 'Zeitkorrektur'))),
  'quantity_exceeds_remaining');
do $$
declare
  v_step jsonb := pg_temp.save(jsonb_build_array(pg_temp.timed('-0.5', '4') || '{"amountCents": -3400}'), 1);
  v_kept text;
begin
  insert into ids values ('step2', (v_step ->> 'stepId')::uuid);
  select string_agg(position.quantity || ' ' || position.amount_cents, ' | ' order by step.number)
    into v_kept
  from public.billing_step_positions position
  join public.billing_steps step on step.id = position.step_id
  where step.job_id = pg_temp.id('job') and position.source_kind = 'time';
  if v_kept is distinct from '4.500 30600 | -0.500 -3400' then
    raise exception 'step 1 must stay at 4,5 h and step 2 credit 0,5 h, they hold %', v_kept;
  end if;
end;
$$;

-- A later Zeitkorrektur raises the approved time to 5 h: 1 h remains, no more, and only in its sign.
select pg_temp.expect_refusal('more than the raised time',
  format('select pg_temp.save(%L, 2)', jsonb_build_array(pg_temp.timed('1.5', '5'))), 'quantity_exceeds_remaining');
select pg_temp.expect_refusal('a credit after a raising Zeitkorrektur',
  format('select pg_temp.save(%L, 2)', jsonb_build_array(pg_temp.timed('-0.5', '5'))), 'quantity_exceeds_remaining');
-- Step 3 bills the hour: 0,75 h at a new 90 € and 0,25 h excluded.
select pg_temp.save(jsonb_build_array(pg_temp.timed('0.75', '5', p_cents => 9000), pg_temp.timed('0.25', '5',
  'excluded', 'Gewährleistung')), 2, p_key => '39300000-0000-4000-8000-000000000903');
insert into ids select 'step3', id from public.billing_steps where attempt_key = '39300000-0000-4000-8000-000000000903';

-- The review shows what every step handed on of each time source, the newest billed price, and
-- each position's source as job and person.
do $$
declare
  v_review jsonb := public.get_billing_review('39300000-0000-4000-8000-000000000010', 'job', pg_temp.id('job'));
  v_expected jsonb := jsonb_build_array(
    jsonb_build_object('kind', 'time', 'jobId', pg_temp.id('job'), 'userId', '39300000-0000-4000-8000-000000000003',
      'billable', '4.750', 'excluded', '0.250',
      'lastPrice', jsonb_build_object('unitPriceCents', 9000, 'priceQuantity', 1, 'taxRateBasisPoints', 1900,
        'held', '0.750')),
    jsonb_build_object('kind', 'travel', 'jobId', pg_temp.id('job'),
      'userId', '39300000-0000-4000-8000-000000000003', 'billable', '0', 'excluded', '1.250', 'lastPrice', null));
begin
  if v_review -> 'time' is distinct from v_expected then
    raise exception 'the review''s time totals are %', v_review -> 'time';
  end if;
  if v_review -> 'timeJobs' is distinct from jsonb_build_array(jsonb_build_object('id', pg_temp.id('job'),
    'number', (select job_number from public.jobs where id = pg_temp.id('job')), 'title', 'Heizung Hofweg 1'))
  then
    raise exception 'the review''s time jobs are %', v_review -> 'timeJobs';
  end if;
  if v_review #>> '{steps,0,positions,0,sourceId}'
    is distinct from pg_temp.id('job') || ':39300000-0000-4000-8000-000000000003'
  then
    raise exception 'a time position names its source as %', v_review #>> '{steps,0,positions,0,sourceId}';
  end if;
end;
$$;

-- A correction hands time back at the frozen price and cost, needs no time revision, and refuses
-- another cost. Once step 3's 90 € hour is returned in full, a credit is priced at the 68 € step 1
-- still holds.
select pg_temp.expect_refusal('a time correction at another cost',
  format('select pg_temp.save(%L, 3, null, %L)', jsonb_build_array(pg_temp.timed('-1', '0', p_cost => 4000)),
    pg_temp.id('step1')), 'quantity_exceeds_remaining');
select pg_temp.save(jsonb_build_array(pg_temp.timed('-0.75', '0', p_cents => 9000, p_cost => 4200)), 3, null,
  pg_temp.id('step3'));
select pg_temp.save(jsonb_build_array(pg_temp.timed('-1', '0', p_cost => 4200)), 4, null, pg_temp.id('step1'));
do $$
begin
  if public.get_billing_review('39300000-0000-4000-8000-000000000010', 'job', pg_temp.id('job'))
    #> '{time,0,lastPrice,unitPriceCents}' is distinct from '6800'::jsonb
  then
    raise exception 'a credit must be priced at what a step still holds, not at a returned 90 €';
  end if;
end;
$$;

-- A Zeitkorrektur takes all of Lena's time back: 3 h billed and 0,25 h excluded remain as a credit
-- of 3,25 h. A billable credit of all of it would bill below zero and is refused; each decision
-- takes back its own.
select pg_temp.expect_refusal('a billable credit beyond what was billed',
  format('select pg_temp.save(%L, 5)', jsonb_build_array(pg_temp.timed('-3.25', '0'))), 'quantity_exceeds_remaining');
select pg_temp.save(jsonb_build_array(pg_temp.timed('-3', '0'), pg_temp.timed('-0.25', '0', 'excluded',
  'Zeitkorrektur')), 5);
-- Step 1 still holds 3,5 h, but the credit took all billed time back: a correction of step 1 would
-- bill below zero and is refused.
select pg_temp.expect_refusal('a correction after a credit took the time back',
  format('select pg_temp.save(%L, 6, null, %L)', jsonb_build_array(pg_temp.timed('-1', '0', p_cost => 4200)),
    pg_temp.id('step1')), 'quantity_exceeds_remaining');

-- Travel billed at two prices: 0,5 h at 55 € and 0,5 h at 40 €, beside the 1,25 h excluded. A
-- Zeitkorrektur leaves 1,75 h, so 0,5 h is a credit. A credit at a price never billed is refused; at
-- 40 € it takes that price's hours back, and a correction of the 40 € step can then not take them
-- back again, although the travel's billed total would stay at 0,5 h.
create function pg_temp.travel(p_quantity text, p_available text, p_cents integer) returns jsonb language sql as $$
  select pg_temp.timed(p_quantity, p_available, p_kind => 'travel', p_cents => p_cents,
    p_rate => '39300000-0000-4000-8000-000000000031');
$$;
grant execute on function pg_temp.travel(text, text, integer) to service_role;
select pg_temp.save(jsonb_build_array(pg_temp.travel('0.5', '2.25', 5500)), 6);
select pg_temp.save(jsonb_build_array(pg_temp.travel('0.5', '2.25', 4000)), 7,
  p_key => '39300000-0000-4000-8000-000000000908');
insert into ids select 'travel40', id from public.billing_steps where attempt_key = '39300000-0000-4000-8000-000000000908';
select pg_temp.expect_refusal('a credit at a price never billed',
  format('select pg_temp.save(%L, 8)', jsonb_build_array(pg_temp.travel('-0.5', '1.75', 3000))),
  'quantity_exceeds_remaining');
select pg_temp.save(jsonb_build_array(pg_temp.travel('-0.5', '1.75', 4000)), 8);
select pg_temp.expect_refusal('a correction of hours a credit took back already',
  format('select pg_temp.save(%L, 9, null, %L)', jsonb_build_array(pg_temp.travel('-0.5', '0', 4000)),
    pg_temp.id('travel40')), 'quantity_exceeds_remaining');

-- Two credits from the same cents snapshot must not return 14 ct of the 13 ct billed,
-- even when their hours reach exactly zero.
select pg_temp.save(jsonb_build_array(pg_temp.timed('0.008', '0.008', p_cents => 1600)
  || '{"amountCents": 13}'), 9);
select pg_temp.save(jsonb_build_array(pg_temp.timed('-0.004', '0', p_cents => 1600)
  || '{"amountCents": -7}'), 10);
select pg_temp.expect_refusal('a second stale credit must not take cents below zero',
  format('select pg_temp.save(%L, 11)', jsonb_build_array(pg_temp.timed('-0.004', '0', p_cents => 1600)
    || '{"amountCents": -7}')), 'quantity_exceeds_remaining');

-- A step's time positions never change, for the server or the database owner.
select pg_temp.expect_refusal('the server''s change of a time position',
  format('update public.billing_step_positions set quantity = 9 where step_id = %L', pg_temp.id('step1')), '42501');
reset role;
select pg_temp.expect_refusal('an owner''s change of a time position',
  format('update public.billing_step_positions set time_user_id = null where step_id = %L', pg_temp.id('step1')),
  'event_ledger_history_immutable');

-- No signed-in role reads the time sources of a step or takes the time revision's lock.
do $$
begin
  if has_column_privilege('authenticated', 'public.billing_step_positions', 'time_user_id', 'SELECT')
    or has_column_privilege('anon', 'public.billing_step_positions', 'time_user_id', 'SELECT')
    or has_function_privilege('authenticated', 'app_private.lock_time_timeline_revision(uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'app_private.lock_time_timeline_revision(uuid)', 'EXECUTE')
  then
    raise exception 'a signed-in role may read a time source or lock the time revision';
  end if;
end;
$$;
select set_config('request.jwt.claims',
  json_build_object('sub', '39300000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);
set local role authenticated;
select pg_temp.expect_refusal('the employee''s read of their billed time',
  'select time_user_id from public.billing_step_positions', '42501');
select pg_temp.expect_refusal('the employee''s review read',
  format('select public.get_billing_review(''39300000-0000-4000-8000-000000000010'', ''job'', %L)',
    pg_temp.id('job')), '42501');
reset role;
select set_config('request.jwt.claims',
  json_build_object('sub', '39300000-0000-4000-8000-000000000004', 'role', 'authenticated')::text, true);
set local role authenticated;
select pg_temp.expect_refusal('a foreign organization''s admin''s review read',
  format('select public.get_billing_review(''39300000-0000-4000-8000-000000000010'', ''job'', %L)',
    pg_temp.id('job')), '42501');
select pg_temp.expect_refusal('a foreign organization''s admin''s time step',
  format('select public.save_billing_step(''39300000-0000-4000-8000-000000000004'', ''39300000-0000-4000-8000-000000000010'', ''job'',
    %L, 5, gen_random_uuid(), null, %L, 0)', pg_temp.id('job'), jsonb_build_array(pg_temp.timed('0', '0'))),
  '42501');
reset role;
-- The foreign organization's office reaches no step of this one through its own membership.
set local role service_role;
select pg_temp.expect_refusal('a foreign organization''s admin''s step on this organization''s job',
  format('select public.save_billing_step(''39300000-0000-4000-8000-000000000004'', ''39300000-0000-4000-8000-000000000010'', ''job'',
    %L, 5, gen_random_uuid(), null, %L, %s)', pg_temp.id('job'),
    jsonb_build_array(pg_temp.timed('0.5', '5')), pg_temp.revision()), 'not_authorized');
reset role;

-- The organization's teardown takes every time position with its steps and jobs.
do $$
begin
  perform set_config('app.deleting_organization_ids', '39300000-0000-4000-8000-000000000010', true);
  delete from public.organizations where id = '39300000-0000-4000-8000-000000000010';
  if exists (
    select 1 from public.billing_step_positions where organization_id = '39300000-0000-4000-8000-000000000010')
  then
    raise exception 'the organization''s teardown must take its time positions';
  end if;
end;
$$;

rollback;
