-- Work with only an Abrechnungsgrundlage has a billing review: a job without
-- an order steps on its charging basis; its Festpreis is billed at most once
-- in total, also in parts, of every version, each part one Pauschale at its
-- amount; a correction hands a part back whole; time on work „nach Aufwand“
-- steps as on ordered work, and a step reviewed at a version replaced since
-- is refused; work with neither, and a Festpreis an order of
-- the work or its project superseded, take no new step (migration
-- 20271105120000_bill_work_by_its_charging_basis.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('39450000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'billing-basis-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('39450000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'billing-basis-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('39450000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'billing-basis-employee@example.test', '', now(), '{}',
 '{"first_name":"Lena","last_name":"Monteurin"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('39450000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Grundlage',
 '39450000-0000-4000-8000-000000000001', 'BILLBASE');
insert into public.organization_members (organization_id, user_id, role) values
('39450000-0000-4000-8000-000000000010', '39450000-0000-4000-8000-000000000002', 'buero'),
('39450000-0000-4000-8000-000000000010', '39450000-0000-4000-8000-000000000003', 'employee');
insert into public.clients (id, organization_id, name, client_type, address) values
('39450000-0000-4000-8000-000000000020', '39450000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin');
-- 30 the Monteurstunde at 68 € today with a cost rate of 42 €.
insert into public.leistungen (id, organization_id, leistung_number, name, kind, unit, tax_rate_basis_points) values
('39450000-0000-4000-8000-000000000030', '39450000-0000-4000-8000-000000000010', 'L-1', 'Monteurstunde',
 'arbeit', 'hour', 1900);
insert into public.leistung_price_versions (organization_id, leistung_id, valid_from, sale_price_cents,
  cost_rate_cents) values
('39450000-0000-4000-8000-000000000010', '39450000-0000-4000-8000-000000000030',
 (now() at time zone 'Europe/Berlin')::date - 30, 6800, 4200);
-- 50 a Festpreis job, 51 a job „nach Aufwand“, 52 a job with neither; none has an order.
insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by) values
('39450000-0000-4000-8000-000000000050', '39450000-0000-4000-8000-000000000010', 'Spülkasten tauschen',
 'B-50', '39450000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '39450000-0000-4000-8000-000000000001'),
('39450000-0000-4000-8000-000000000051', '39450000-0000-4000-8000-000000000010', 'Heizung entlüften',
 'B-51', '39450000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '39450000-0000-4000-8000-000000000001'),
('39450000-0000-4000-8000-000000000052', '39450000-0000-4000-8000-000000000010', 'Besichtigung',
 'B-52', '39450000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '39450000-0000-4000-8000-000000000001'),
-- 53 a Festpreis job that later joins a project converted from an accepted offer.
('39450000-0000-4000-8000-000000000053', '39450000-0000-4000-8000-000000000010', 'Fenster tauschen',
 'B-53', '39450000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '39450000-0000-4000-8000-000000000001');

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

-- A version of the charging basis of p_job as the server records it: a Festpreis of p_cents, or
-- „nach Aufwand“ with the Monteurstunde frozen at p_rate cents.
create function pg_temp.basis(p_name text, p_job uuid, p_version integer, p_kind text, p_cents bigint)
returns void language sql as $$
  with basis as (
    insert into public.work_charging_bases (organization_id, job_id, work_id, version, replaces_id, reason, kind,
      fixed_price_cents, fixed_price_text, pricing, ordered_by_name, ordered_on, order_channel, attempt_key,
      created_by)
    select '39450000-0000-4000-8000-000000000010', p_job, p_job, p_version,
      (select earlier.id from public.work_charging_bases earlier where earlier.work_id = p_job
        and earlier.version = p_version - 1),
      case when p_version > 1 then 'Preis neu vereinbart' end, p_kind,
      case when p_kind = 'festpreis' then p_cents end,
      case when p_kind = 'festpreis' then 'Spülkasten tauschen inklusive Montage' end,
      case when p_kind = 'nach_aufwand' then jsonb_build_object('condition', null, 'materialDiscountTenths', 0,
        'rates', jsonb_build_array(jsonb_build_object('leistungId', '39450000-0000-4000-8000-000000000030',
          'kind', 'arbeit', 'number', 'L-1', 'name', 'Monteurstunde', 'unit', 'hour', 'unitLabel', 'Std',
          'taxRateBasisPoints', 1900, 'priceVersionId', null, 'listPriceCents', p_cents, 'priceCents', p_cents,
          'source', 'listenpreis'))) end,
      'Erika Musterfrau', (now() at time zone 'Europe/Berlin')::date, 'telefon', gen_random_uuid(),
      '39450000-0000-4000-8000-000000000002'
    returning id
  )
  insert into ids select p_name, basis.id from basis;
$$;

-- A part of the Festpreis version p_basis: p_quantity Pauschale at p_cents, amounting to p_amount.
-- The page reviewed p_reviewed, by default its work's newest version, as the server passes it on.
create function pg_temp.part(p_basis text, p_cents bigint, p_decision text default 'billable',
  p_quantity text default '1', p_amount bigint default null, p_reviewed integer default null)
returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('sourceKind', 'festpreis', 'sourceId', pg_temp.id(p_basis),
    'quantity', p_quantity, 'decision', p_decision,
    'reason', case when p_decision = 'excluded' then 'Kulanz' end, 'unitPriceCents', p_cents,
    'priceQuantity', 1, 'taxRateBasisPoints', 1900, 'amountCents', coalesce(p_amount, p_cents),
    'unitLabel', 'psch', 'basisVersion', coalesce(p_reviewed, (
      select max(newest.version) from public.work_charging_bases newest
      where newest.work_id = (select basis.work_id from public.work_charging_bases basis
        where basis.id = pg_temp.id(p_basis))))));
$$;

-- A step of p_job as Büro under a fresh key.
create function pg_temp.save(p_job uuid, p_positions jsonb, p_expected integer, p_corrects uuid default null,
  p_revision bigint default null)
returns jsonb language sql as $$
  select public.save_billing_step('39450000-0000-4000-8000-000000000002', '39450000-0000-4000-8000-000000000010',
    'job', p_job, p_expected, gen_random_uuid(), p_corrects, p_positions, p_revision);
$$;

-- Half an hour of Lena's approved hour on job 51 at 61 €, reviewed at the version p_reviewed (JSON null
-- for none).
create function pg_temp.lena_hour(p_reviewed jsonb) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
    'sourceKind', 'time', 'sourceId', '39450000-0000-4000-8000-000000000051:39450000-0000-4000-8000-000000000003',
    'name', 'Arbeitszeit', 'quantity', '0.5', 'available', '1', 'decision', 'billable', 'unitPriceCents', 6100,
    'priceQuantity', 1, 'taxRateBasisPoints', 1900, 'amountCents', 3050,
    'rateLeistungId', '39450000-0000-4000-8000-000000000030', 'unitLabel', 'Std', 'basisVersion', p_reviewed)));
$$;

-- What the steps of p_job handed on of its Festpreis, billable and excluded.
create function pg_temp.festpreis_total(p_job uuid) returns bigint language sql as $$
  select coalesce(sum(position.amount_cents), 0) from public.billing_step_positions position
  join public.billing_steps step on step.id = position.step_id
  where step.job_id = p_job and position.source_kind = 'festpreis';
$$;
grant execute on all functions in schema pg_temp to service_role, authenticated;
grant select, insert on ids to service_role;
grant select on ids to authenticated;

set local role service_role;
select pg_temp.basis('festpreis1', '39450000-0000-4000-8000-000000000050', 1, 'festpreis', 48000);

-- Step 1: a first part of 200 € of the 480 € Festpreis, as one Pauschale named by the version's text.
do $$
declare
  v_step jsonb := pg_temp.save('39450000-0000-4000-8000-000000000050',
    jsonb_build_array(pg_temp.part('festpreis1', 20000)), 0);
  v_kept text;
begin
  insert into ids values ('step1', (v_step ->> 'stepId')::uuid);
  select string_agg(format('%s|%s|%s|%s|%s|%s|%s|%s', position.source_kind, position.name, position.quantity,
      position.unit, position.decision, position.amount_cents, coalesce(position.cost_amount_cents::text, '-'),
      position.source_key = position.charging_basis_id::text), ' / ')
    into v_kept
  from public.billing_step_positions position where position.step_id = (v_step ->> 'stepId')::uuid;
  if v_kept is distinct from 'festpreis|Spülkasten tauschen inklusive Montage|1.000|flat_rate|billable|20000|-|t' then
    raise exception 'step 1 kept %', v_kept;
  end if;
end;
$$;

-- The Festpreis is billed at most once in total: 300 € more than the 280 € that remain is refused,
-- and so is a part of nothing or of a fraction of a Pauschale, whose amount would not be its own.
select pg_temp.expect_refusal('a part beyond what remains of the Festpreis',
  format('select pg_temp.save(%L, %L, 1)', '39450000-0000-4000-8000-000000000050',
    jsonb_build_array(pg_temp.part('festpreis1', 30000))), 'quantity_exceeds_remaining');
select pg_temp.expect_refusal('an excluded part beyond what remains of the Festpreis',
  format('select pg_temp.save(%L, %L, 1)', '39450000-0000-4000-8000-000000000050',
    jsonb_build_array(pg_temp.part('festpreis1', 28001, 'excluded'))), 'quantity_exceeds_remaining');
select pg_temp.expect_refusal('a part of 0 €',
  format('select pg_temp.save(%L, %L, 1)', '39450000-0000-4000-8000-000000000050',
    jsonb_build_array(pg_temp.part('festpreis1', 0))), 'invalid_input');
select pg_temp.expect_refusal('half a Pauschale',
  format('select pg_temp.save(%L, %L, 1)', '39450000-0000-4000-8000-000000000050',
    jsonb_build_array(pg_temp.part('festpreis1', 20000, 'billable', '0.5', 10000))), '23514');
select pg_temp.expect_refusal('a part whose amount is not its price',
  format('select pg_temp.save(%L, %L, 1)', '39450000-0000-4000-8000-000000000050',
    jsonb_build_array(pg_temp.part('festpreis1', 20000, 'billable', '1', 20001))), '23514');
select pg_temp.expect_refusal('a part handed on as a credit by a new step',
  format('select pg_temp.save(%L, %L, 1)', '39450000-0000-4000-8000-000000000050',
    jsonb_build_array(pg_temp.part('festpreis1', 20000, 'billable', '-1', -20000))), 'invalid_input');

-- Step 2: the rest in two parts at once, 230 € billable and 50 € excluded, reaches the 480 € exactly;
-- a cent more is refused.
select pg_temp.save('39450000-0000-4000-8000-000000000050',
  jsonb_build_array(pg_temp.part('festpreis1', 23000), pg_temp.part('festpreis1', 5000, 'excluded')), 1);
select pg_temp.expect_refusal('a cent beyond the Festpreis',
  format('select pg_temp.save(%L, %L, 2)', '39450000-0000-4000-8000-000000000050',
    jsonb_build_array(pg_temp.part('festpreis1', 1))), 'quantity_exceeds_remaining');
do $$
begin
  if pg_temp.festpreis_total('39450000-0000-4000-8000-000000000050') is distinct from 48000 then
    raise exception 'the steps must hold the Festpreis once, they hold %',
      pg_temp.festpreis_total('39450000-0000-4000-8000-000000000050');
  end if;
end;
$$;

-- Step 3 corrects step 1: its part goes back whole at its price, and then 200 € are open again. Half
-- of it, or more than it, is refused.
select pg_temp.expect_refusal('half of a part handed back',
  format('select pg_temp.save(%L, %L, 2, %L)', '39450000-0000-4000-8000-000000000050',
    jsonb_build_array(pg_temp.part('festpreis1', 20000, 'billable', '-0.5', -10000)), pg_temp.id('step1')),
  '23514');
select pg_temp.expect_refusal('a part handed back at another amount',
  format('select pg_temp.save(%L, %L, 2, %L)', '39450000-0000-4000-8000-000000000050',
    jsonb_build_array(pg_temp.part('festpreis1', 23000, 'billable', '-1', -23000)), pg_temp.id('step1')),
  'quantity_exceeds_remaining');
select pg_temp.save('39450000-0000-4000-8000-000000000050',
  jsonb_build_array(pg_temp.part('festpreis1', 20000, 'billable', '-1', -20000)), 2, pg_temp.id('step1'));
select pg_temp.expect_refusal('the same part handed back twice',
  format('select pg_temp.save(%L, %L, 3, %L)', '39450000-0000-4000-8000-000000000050',
    jsonb_build_array(pg_temp.part('festpreis1', 20000, 'billable', '-1', -20000)), pg_temp.id('step1')),
  'quantity_exceeds_remaining');
select pg_temp.expect_refusal('more than the corrected 200 €',
  format('select pg_temp.save(%L, %L, 3)', '39450000-0000-4000-8000-000000000050',
    jsonb_build_array(pg_temp.part('festpreis1', 20001))), 'quantity_exceeds_remaining');
select pg_temp.save('39450000-0000-4000-8000-000000000050',
  jsonb_build_array(pg_temp.part('festpreis1', 15000)), 3);

-- Version 2 lowers the Festpreis to 400 €, below the 430 € the steps hold of version 1: a part of
-- version 2 is refused while what every version's parts hold exceeds it, and a part of the replaced
-- version 1 is refused as no longer the work's Festpreis.
select pg_temp.basis('festpreis2', '39450000-0000-4000-8000-000000000050', 2, 'festpreis', 40000);
select pg_temp.expect_refusal('a part of version 2 beyond what version 1''s parts left',
  format('select pg_temp.save(%L, %L, 4)', '39450000-0000-4000-8000-000000000050',
    jsonb_build_array(pg_temp.part('festpreis2', 100))), 'quantity_exceeds_remaining');
select pg_temp.expect_refusal('a part of the replaced version 1',
  format('select pg_temp.save(%L, %L, 4)', '39450000-0000-4000-8000-000000000050',
    jsonb_build_array(pg_temp.part('festpreis1', 100))), 'source_not_found');
-- Version 3 raises it to 500 €: 70 € remain over every version's parts, at version 3's id.
select pg_temp.basis('festpreis3', '39450000-0000-4000-8000-000000000050', 3, 'festpreis', 50000);
select pg_temp.expect_refusal('a part of version 3 beyond the 70 € that remain',
  format('select pg_temp.save(%L, %L, 4)', '39450000-0000-4000-8000-000000000050',
    jsonb_build_array(pg_temp.part('festpreis3', 7001))), 'quantity_exceeds_remaining');
select pg_temp.save('39450000-0000-4000-8000-000000000050', jsonb_build_array(pg_temp.part('festpreis3', 7000)), 4);
do $$
begin
  if pg_temp.festpreis_total('39450000-0000-4000-8000-000000000050') is distinct from 50000 then
    raise exception 'the steps must hold the raised Festpreis once, they hold %',
      pg_temp.festpreis_total('39450000-0000-4000-8000-000000000050');
  end if;
end;
$$;
-- The review names each part by its version's id, as the invoice reader passes it on.
do $$
declare
  v_parts jsonb;
begin
  select jsonb_agg(jsonb_build_array((step ->> 'number')::integer,
      part.ordinality, part.value ->> 'sourceId') order by (step ->> 'number')::integer, part.ordinality)
    into v_parts
  from jsonb_array_elements(public.get_billing_review('39450000-0000-4000-8000-000000000010', 'job',
    '39450000-0000-4000-8000-000000000050') -> 'steps') step,
    jsonb_array_elements(step -> 'positions') with ordinality part(value, ordinality);
  if v_parts is distinct from jsonb_build_array(
    jsonb_build_array(1, 1, pg_temp.id('festpreis1')),
    jsonb_build_array(2, 1, pg_temp.id('festpreis1')),
    jsonb_build_array(2, 2, pg_temp.id('festpreis1')),
    jsonb_build_array(3, 1, pg_temp.id('festpreis1')),
    jsonb_build_array(4, 1, pg_temp.id('festpreis1')),
    jsonb_build_array(5, 1, pg_temp.id('festpreis3'))) then
    raise exception 'each reviewed step and position must name its own Festpreis version: %', v_parts;
  end if;
end;
$$;

-- A job „nach Aufwand“ without an order steps on its basis: Lena's approved hour at the frozen 61 €,
-- keeping the Monteurstunde's cost rate. A Festpreis part on it, or on a job with neither, is refused.
select pg_temp.basis('aufwand', '39450000-0000-4000-8000-000000000051', 1, 'nach_aufwand', 6100);
do $$
declare
  v_revision bigint := coalesce((select revision from public.time_timeline_revisions
    where organization_id = '39450000-0000-4000-8000-000000000010'), 0);
  v_step jsonb := pg_temp.save('39450000-0000-4000-8000-000000000051', jsonb_build_array(jsonb_build_object(
    'sourceKind', 'time', 'sourceId', '39450000-0000-4000-8000-000000000051:39450000-0000-4000-8000-000000000003',
    'name', 'Arbeitszeit', 'quantity', '1', 'available', '1', 'decision', 'billable', 'unitPriceCents', 6100,
    'priceQuantity', 1, 'taxRateBasisPoints', 1900, 'amountCents', 6100,
    'rateLeistungId', '39450000-0000-4000-8000-000000000030', 'unitLabel', 'Std', 'basisVersion', 1)), 0, null,
    v_revision);
  v_kept text;
begin
  select format('%s %s %s', position.unit_price_cents, position.amount_cents, position.cost_amount_cents)
    into v_kept
  from public.billing_step_positions position where position.step_id = (v_step ->> 'stepId')::uuid;
  if v_kept is distinct from '6100 6100 4200' then
    raise exception 'the step „nach Aufwand“ kept %', v_kept;
  end if;
end;
$$;
select pg_temp.expect_refusal('a Festpreis part on work „nach Aufwand“',
  format('select pg_temp.save(%L, %L, 1)', '39450000-0000-4000-8000-000000000051',
    jsonb_build_array(pg_temp.part('aufwand', 100))), 'source_not_found');
select pg_temp.expect_refusal('another job''s Festpreis',
  format('select pg_temp.save(%L, %L, 1)', '39450000-0000-4000-8000-000000000051',
    jsonb_build_array(pg_temp.part('festpreis3', 100, p_reviewed => 1))), 'source_not_found');
-- Version 2 agrees 80 € an hour: a step the office reviewed at version 1's 61 €, or one that names no
-- version, is refused, so no hour is billed at a rate the customer no longer agreed.
select pg_temp.basis('aufwand2', '39450000-0000-4000-8000-000000000051', 2, 'nach_aufwand', 8000);
select pg_temp.expect_refusal('an hour reviewed at the replaced version',
  format('select pg_temp.save(%L, %L, 1, null, %s)', '39450000-0000-4000-8000-000000000051',
    pg_temp.lena_hour('1'), coalesce((select revision from public.time_timeline_revisions
      where organization_id = '39450000-0000-4000-8000-000000000010'), 0)), 'basis_changed');
select pg_temp.expect_refusal('an hour that names no reviewed version',
  format('select pg_temp.save(%L, %L, 1, null, %s)', '39450000-0000-4000-8000-000000000051',
    pg_temp.lena_hour('null'), coalesce((select revision from public.time_timeline_revisions
      where organization_id = '39450000-0000-4000-8000-000000000010'), 0)), 'basis_changed');
select pg_temp.expect_refusal('a step on work with neither an order nor a charging basis',
  format('select pg_temp.save(%L, %L, 0)', '39450000-0000-4000-8000-000000000052',
    jsonb_build_array(pg_temp.part('festpreis3', 100))), 'work_without_order');

-- Accepted offers converted into a job ('ordered') and a project ('ordered-project').
do $$
declare
  v_target text;
  v_offer uuid;
  v_document uuid;
  v_artifact uuid := gen_random_uuid();
  v_extra uuid;
  v_review jsonb;
begin
  foreach v_target in array array['job', 'project', 'nachtrag'] loop
    if v_target = 'nachtrag' then
      perform public.create_work_artifact_revision('39450000-0000-4000-8000-000000000010',
        '39450000-0000-4000-8000-000000000002', v_artifact, v_artifact, null,
        pg_temp.id('ordered'), null, 'change_work', 'customer_facing', now(), 'Zusätzliche Montage',
        '{"changeDescription":"Montage ergänzen","changeReason":"Kundenwunsch","requestedByContext":"Erika vor Ort"}',
        null, null, true, gen_random_uuid(), null);
      select id into strict v_extra from public.order_extras
      where organization_id = '39450000-0000-4000-8000-000000000010' and work_artifact_id = v_artifact;
      v_offer := public.create_extra_offer('39450000-0000-4000-8000-000000000002',
        '39450000-0000-4000-8000-000000000010', v_extra, 1, gen_random_uuid());
    else
      v_offer := public.create_offer('39450000-0000-4000-8000-000000000002', '39450000-0000-4000-8000-000000000010',
        gen_random_uuid(), 'Bad Hofweg 1', '39450000-0000-4000-8000-000000000020', null, null, null, null);
    end if;
    v_document := gen_random_uuid();
    perform public.save_offer_content('39450000-0000-4000-8000-000000000002',
      '39450000-0000-4000-8000-000000000010', v_offer, 1, gen_random_uuid(), jsonb_build_array(
        jsonb_build_object('title', 'Montage', 'netCents', 80000, 'positions', jsonb_build_array(
          jsonb_build_object('kind', 'free', 'name', 'Montagepauschale', 'description', '', 'quantity', '1',
            'unit', 'piece', 'unitLabel', 'Stk.', 'unitPriceCents', 80000, 'priceQuantity', 1,
            'taxRateBasisPoints', 1900, 'amountCents', 80000, 'positionType', jsonb_build_object('kind', 'normal'))))),
      '{"netCents": 80000, "taxCents": 15200, "grossCents": 95200, "positionTypes": true}');
    perform public.send_offer('39450000-0000-4000-8000-000000000002', '39450000-0000-4000-8000-000000000010',
      v_offer, 1, 2, gen_random_uuid(), 'post', (now() at time zone 'Europe/Berlin')::date,
      'Hausverwaltung Lindenhof GmbH', 'Hofweg 1, 10117 Berlin', '{"site": null, "positionTypes": true}', v_document,
      '39450000-0000-4000-8000-000000000010/' || v_document || '/Angebot.pdf', 'Angebot.pdf', 2048, repeat('b', 64));
    perform public.accept_offer('39450000-0000-4000-8000-000000000002', '39450000-0000-4000-8000-000000000010',
      v_offer, 2, gen_random_uuid(), 1, 'Erika Musterfrau', (now() at time zone 'Europe/Berlin')::date,
      'unterschrift', '', '{}', '{"netCents": 80000, "taxCents": 15200, "grossCents": 95200}');
    if v_target = 'nachtrag' then
      perform public.decide_order_extra('39450000-0000-4000-8000-000000000010',
        '39450000-0000-4000-8000-000000000002', v_extra,
        (select version from public.order_extras where id = v_extra), gen_random_uuid(), 'released', null, null);
      v_review := public.get_billing_review('39450000-0000-4000-8000-000000000010', 'job', pg_temp.id('ordered'));
      if v_review #>> '{changes,0,lines,0,name}' is distinct from 'Montagepauschale'
        or v_review #>> '{changes,0,lines,0,unitPriceCents}' is distinct from '80000'
        or jsonb_array_length(v_review -> 'changes') is distinct from 1 then
        raise exception 'ordered work must still review its released Nachtrag lines beside Festpreis-only work: %',
          v_review -> 'changes';
      end if;
    else
      insert into ids values (case v_target when 'job' then 'ordered' else 'ordered-project' end,
      (public.convert_offer_to_work('39450000-0000-4000-8000-000000000002', '39450000-0000-4000-8000-000000000010',
        v_offer, 3, gen_random_uuid(), v_target, 'Bad Hofweg 1') ->> 'workId')::uuid);
    end if;
  end loop;
end;
$$;
-- A step of the project's order line alone touches its organization's billing review signal in the
-- same call, so another session's open review of the project reads again (werk-flow/werkflow-planning#800).
-- The project's row stays as it was: its updated_at is the fallback completion day that ages the
-- project's Übergabe and the order of the Übergabe tasks (lib/attention/handover-tasks.ts).
do $$
declare
  v_before tid := (select ctid from public.projects where id = pg_temp.id('ordered-project'));
  -- The earlier steps of this file created the signal row; this step must write a new version of it.
  v_signal_before tid := (select ctid from public.billing_review_signals
    where organization_id = '39450000-0000-4000-8000-000000000010');
begin
  perform public.save_billing_step('39450000-0000-4000-8000-000000000002', '39450000-0000-4000-8000-000000000010',
    'project', pg_temp.id('ordered-project'), 0, gen_random_uuid(), null, (
      select jsonb_agg(jsonb_build_object('sourceKind', 'auftragsumfang', 'sourceId', line.id, 'quantity', '1',
        'decision', 'billable', 'unitPriceCents', line.unit_price_cents, 'priceQuantity', line.price_quantity,
        'taxRateBasisPoints', line.tax_rate_basis_points, 'amountCents', 0))
      from public.order_lines line
      join public.orders work_order on work_order.id = line.order_id
      where work_order.project_id = pg_temp.id('ordered-project')));
  if (select ctid from public.projects where id = pg_temp.id('ordered-project')) is distinct from v_before then
    raise exception 'a step must leave its project''s row, whose updated_at ages its Übergabe, alone';
  end if;
  if v_signal_before is null or (select ctid from public.billing_review_signals
      where organization_id = '39450000-0000-4000-8000-000000000010') is not distinct from v_signal_before then
    raise exception 'a step of a project''s order lines alone must touch its organization''s billing review signal';
  end if;
end;
$$;
-- An order of the work itself supersedes the Festpreis it kept from before: no new part of it.
select pg_temp.basis('superseded', pg_temp.id('ordered'), 1, 'festpreis', 48000);
select pg_temp.expect_refusal('a part of a Festpreis an order superseded, reviewed on that basis',
  format('select pg_temp.save(%L, %L, 0)', pg_temp.id('ordered'),
    jsonb_build_array(pg_temp.part('superseded', 100))), 'basis_changed');
select pg_temp.expect_refusal('a part of a Festpreis an order superseded, naming no reviewed version',
  format('select pg_temp.save(%L, %L, 0)', pg_temp.id('ordered'),
    jsonb_build_array(pg_temp.part('superseded', 100) - 'basisVersion')), 'source_not_found');

-- So does an order of a job's project, as K13 reads it: job 53 billed a part of its 300 € Festpreis,
-- then joined the project. It takes no new step, while a correction of that part still goes back.
select pg_temp.basis('child', '39450000-0000-4000-8000-000000000053', 1, 'festpreis', 30000);
insert into ids select 'child-step', (pg_temp.save('39450000-0000-4000-8000-000000000053',
  jsonb_build_array(pg_temp.part('child', 10000)), 0) ->> 'stepId')::uuid;
update public.jobs set project_id = pg_temp.id('ordered-project')
where organization_id = '39450000-0000-4000-8000-000000000010' and id = '39450000-0000-4000-8000-000000000053';
select pg_temp.expect_refusal('a part of a job whose project''s order superseded its Festpreis',
  format('select pg_temp.save(%L, %L, 1)', '39450000-0000-4000-8000-000000000053',
    jsonb_build_array(pg_temp.part('child', 100))), 'work_without_order');
do $$
begin
  if (public.get_billing_review('39450000-0000-4000-8000-000000000010', 'job',
      '39450000-0000-4000-8000-000000000053') ->> 'projectOrdered')::boolean is distinct from true then
    raise exception 'the review must say the job''s project holds an order';
  end if;
  if pg_temp.festpreis_total('39450000-0000-4000-8000-000000000053') is distinct from 10000 then
    raise exception 'child-step must hold the 100 EUR part before its correction';
  end if;
end;
$$;
select pg_temp.save('39450000-0000-4000-8000-000000000053',
  jsonb_build_array(pg_temp.part('child', 10000, 'billable', '-1', -10000)), 1, pg_temp.id('child-step'));
do $$
begin
  if pg_temp.festpreis_total('39450000-0000-4000-8000-000000000053') is distinct from 0 then
    raise exception 'the correction must return the 100 EUR part of child-step';
  end if;
end;
$$;

-- The employee runs nothing: no client role holds a grant on the step function.
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"39450000-0000-4000-8000-000000000003","role":"authenticated"}',
  true);
select pg_temp.expect_refusal('the employee''s Festpreis part',
  format('select public.save_billing_step(%L, %L, ''job'', %L, 5, gen_random_uuid(), null, %L, null)',
    '39450000-0000-4000-8000-000000000003', '39450000-0000-4000-8000-000000000010',
    '39450000-0000-4000-8000-000000000050', '[{"sourceKind": "festpreis"}]'), '42501');
reset role;
-- Through the service role, the employee's own membership is refused before any source is read.
set local role service_role;
select pg_temp.expect_refusal('the employee as the step''s actor',
  format('select public.save_billing_step(%L, %L, ''job'', %L, 5, gen_random_uuid(), null, %L, null)',
    '39450000-0000-4000-8000-000000000003', '39450000-0000-4000-8000-000000000010',
    '39450000-0000-4000-8000-000000000050', '[{"sourceKind": "festpreis"}]'), 'not_authorized');
reset role;

rollback;
