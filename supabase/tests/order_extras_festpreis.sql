-- On work whose charging basis is a Festpreis Abrechnungsgrundlage, a
-- submitted Regie- oder Änderungsnachweis opens a Nachtrag, as on work with
-- an order (migration 20271211160001_open_a_nachtrag_on_festpreis_work.sql).
-- Its Nachtragsangebot names the Festpreis version as the baseline it
-- changes; the Festpreis never changes. Released and agreed, its change's
-- priced lines are billed beside the Festpreis parts, also after a later
-- version, and the field sees its scope without a price. Work „nach Aufwand“
-- or without a basis opens none; such a Nachtrag is never agreed „nach
-- Aufwand“; another organization reads and bills none of it.
-- One rolled-back transaction.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select person.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  person.email, '', now(), '{}', jsonb_build_object('first_name', person.first_name, 'last_name', 'Muster'),
  now(), now()
from (values
  ('39950000-0000-4000-8000-000000000001'::uuid, 'fpextra-admin@example.test', 'Erika'),
  ('39950000-0000-4000-8000-000000000002'::uuid, 'fpextra-buero@example.test', 'Max'),
  ('39950000-0000-4000-8000-000000000003'::uuid, 'fpextra-monteur@example.test', 'Lena'),
  ('39950000-0000-4000-8000-000000000006'::uuid, 'fpextra-foreign@example.test', 'Otto')
) as person(id, email, first_name);

insert into public.organizations (id, name, admin_id, unique_code) values
('39950000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH', '39950000-0000-4000-8000-000000000001', 'FPEXTRAS'),
('39950000-0000-4000-8000-000000000011', 'Fremde Haustechnik GmbH', '39950000-0000-4000-8000-000000000006', 'FPEXTRAF');
insert into public.organization_members (organization_id, user_id, role) values
('39950000-0000-4000-8000-000000000010', '39950000-0000-4000-8000-000000000002', 'buero'),
('39950000-0000-4000-8000-000000000010', '39950000-0000-4000-8000-000000000003', 'employee');
insert into public.clients (id, organization_id, name, client_type, address) values
('39950000-0000-4000-8000-000000000020', '39950000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin');
insert into public.inventory_items (id, organization_id, name, item_type, unit, internal_sku, is_active) values
('39950000-0000-4000-8000-000000000040', '39950000-0000-4000-8000-000000000010', 'Heizkörper 600 x 1000',
 'material', 'piece', 'HK-610', true);
-- 50 Festpreis, 51 „nach Aufwand“, 52 without a basis, 53 Festpreis without a customer; project 60
-- Festpreis, project 61 for an order.
insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by) values
('39950000-0000-4000-8000-000000000050', '39950000-0000-4000-8000-000000000010', 'Spülkasten Hofweg 1',
 'FPEXTRA-1', '39950000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '39950000-0000-4000-8000-000000000001'),
('39950000-0000-4000-8000-000000000051', '39950000-0000-4000-8000-000000000010', 'Wartung Hofweg 1',
 'FPEXTRA-2', '39950000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '39950000-0000-4000-8000-000000000001'),
('39950000-0000-4000-8000-000000000052', '39950000-0000-4000-8000-000000000010', 'Rohrbruch Hofweg 1',
 'FPEXTRA-3', '39950000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '39950000-0000-4000-8000-000000000001'),
('39950000-0000-4000-8000-000000000053', '39950000-0000-4000-8000-000000000010', 'Therme Hofweg 1',
 'FPEXTRA-4', null, 'nicht_bearbeitet', '39950000-0000-4000-8000-000000000001');
insert into public.projects (id, organization_id, name, project_number, client_id, created_by) values
('39950000-0000-4000-8000-000000000060', '39950000-0000-4000-8000-000000000010', 'Sanierung Hofweg 1',
 'FPEXTRA-P1', '39950000-0000-4000-8000-000000000020', '39950000-0000-4000-8000-000000000001'),
('39950000-0000-4000-8000-000000000061', '39950000-0000-4000-8000-000000000010', 'Neubau Hofweg 1',
 'FPEXTRA-P2', '39950000-0000-4000-8000-000000000020', '39950000-0000-4000-8000-000000000001');
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by)
select '39950000-0000-4000-8000-000000000010', job.id, '39950000-0000-4000-8000-000000000003',
  '39950000-0000-4000-8000-000000000001'
from public.jobs job where job.organization_id = '39950000-0000-4000-8000-000000000010';

create temporary table ids (name text primary key, id uuid not null);
grant select, insert on ids to service_role;
create function pg_temp.id(p_name text) returns uuid language sql as $$
  select id from ids where name = p_name;
$$;
grant execute on function pg_temp.id(text) to service_role;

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
grant execute on function pg_temp.expect_refusal(text, text, text) to service_role;

-- Version p_version of the charging basis of the job or project p_work, as the server records it:
-- a Festpreis of 480 € or „nach Aufwand“ with the Monteurstunde at 61 €.
create function pg_temp.basis(p_name text, p_kind text, p_work uuid, p_version integer, p_type text)
returns void language sql as $$
  with basis as (
    insert into public.work_charging_bases (organization_id, job_id, project_id, work_id, version, replaces_id,
      reason, kind, fixed_price_cents, fixed_price_text, pricing, ordered_by_name, ordered_on, order_channel,
      attempt_key, created_by)
    select '39950000-0000-4000-8000-000000000010', case when p_kind = 'job' then p_work end,
      case when p_kind = 'project' then p_work end, p_work, p_version,
      (select earlier.id from public.work_charging_bases earlier where earlier.work_id = p_work
        and earlier.version = p_version - 1),
      case when p_version > 1 then 'Neu vereinbart' end, p_type,
      case when p_type = 'festpreis' then 48000 end,
      case when p_type = 'festpreis' then 'Spülkasten tauschen inklusive Montage' end,
      case when p_type = 'nach_aufwand' then jsonb_build_object('condition', null, 'materialDiscountTenths', 0,
        'rates', jsonb_build_array(jsonb_build_object('leistungId', gen_random_uuid(), 'kind', 'arbeit',
          'number', 'L-1', 'name', 'Monteurstunde', 'unit', 'hour', 'unitLabel', 'Std', 'taxRateBasisPoints', 1900,
          'priceVersionId', null, 'listPriceCents', 6100, 'priceCents', 6100, 'source', 'listenpreis'))) end,
      'Erika Musterfrau', (now() at time zone 'Europe/Berlin')::date, 'telefon', gen_random_uuid(),
      '39950000-0000-4000-8000-000000000002'
    returning id
  )
  insert into ids select p_name, basis.id from basis;
$$;

-- A Regie- oder Änderungsnachweis p_name submitted on the job or project p_work: by Lena on her job,
-- by Büro on the project.
create function pg_temp.submit(p_name text, p_kind text, p_work uuid) returns void language plpgsql as $$
declare
  v_artifact uuid := gen_random_uuid();
begin
  insert into ids values (p_name, v_artifact);
  perform public.create_work_artifact_revision('39950000-0000-4000-8000-000000000010',
    case when p_kind = 'job' then '39950000-0000-4000-8000-000000000003'::uuid
      else '39950000-0000-4000-8000-000000000002'::uuid end, v_artifact, v_artifact, null,
    case when p_kind = 'job' then p_work end, case when p_kind = 'project' then p_work end, 'change_work',
    'customer_facing', now(), 'Zusätzlicher Heizkörper Bad',
    '{"changeDescription": "Heizkörper im Bad ergänzen", "changeReason": "Wunsch der Kundin", "requestedByContext": "Erika Musterfrau vor Ort"}',
    null, null, true, gen_random_uuid(), null);
end;
$$;
grant execute on function pg_temp.submit(text, text, uuid) to service_role;

create function pg_temp.extra_of(p_artifact text) returns uuid language sql as $$
  select id from public.order_extras where work_artifact_id = pg_temp.id(p_artifact);
$$;
grant execute on function pg_temp.extra_of(text) to service_role;

-- An office step on the job's Nachtrag at its current version, by Büro.
create function pg_temp.decide(p_step text, p_reason text default null, p_amount bigint default null)
returns jsonb language sql as $$
  select public.decide_order_extra('39950000-0000-4000-8000-000000000010', '39950000-0000-4000-8000-000000000002',
    pg_temp.id('extra'), (select version from public.order_extras where id = pg_temp.id('extra')),
    gen_random_uuid(), p_step, p_reason, p_amount);
$$;
grant execute on function pg_temp.decide(text, text, bigint) to service_role;

create function pg_temp.review(p_organization uuid default '39950000-0000-4000-8000-000000000010')
returns jsonb language sql as $$
  select public.get_billing_review(p_organization, 'job', '39950000-0000-4000-8000-000000000050');
$$;
grant execute on function pg_temp.review(uuid) to service_role;

-- A billing step of the Festpreis job as Büro at the version it reviewed, while it holds p_expected steps.
create function pg_temp.save(p_positions jsonb, p_expected integer,
  p_actor uuid default '39950000-0000-4000-8000-000000000002',
  p_organization uuid default '39950000-0000-4000-8000-000000000010') returns jsonb language sql as $$
  select public.save_billing_step(p_actor, p_organization, 'job', '39950000-0000-4000-8000-000000000050',
    p_expected, gen_random_uuid(), null, (
      select jsonb_agg(item.value || jsonb_build_object('basisVersion', (
        select max(basis.version)::text from public.work_charging_bases basis
        where basis.work_id = '39950000-0000-4000-8000-000000000050')))
      from jsonb_array_elements(p_positions) item(value)));
$$;
grant execute on function pg_temp.save(jsonb, integer, uuid, uuid) to service_role;

-- A billable position of the change line named p_name, at its own price.
create function pg_temp.changed(p_name text, p_quantity text) returns jsonb language sql as $$
  select jsonb_build_object('sourceKind', 'nachtrag', 'sourceId', line.id, 'quantity', p_quantity,
    'decision', 'billable', 'reason', null, 'unitPriceCents', line.unit_price_cents,
    'priceQuantity', line.price_quantity, 'taxRateBasisPoints', line.tax_rate_basis_points,
    'amountCents', round(p_quantity::numeric * line.unit_price_cents), 'unitLabel', line.unit_label)
  from public.order_change_lines line
  where line.organization_id = '39950000-0000-4000-8000-000000000010' and line.name = p_name;
$$;
grant execute on function pg_temp.changed(text, text) to service_role;

-- A part of the Festpreis of version p_basis at p_cents.
create function pg_temp.part(p_basis text, p_cents bigint) returns jsonb language sql as $$
  select jsonb_build_object('sourceKind', 'festpreis', 'sourceId', pg_temp.id(p_basis), 'quantity', '1',
    'decision', 'billable', 'reason', null, 'unitPriceCents', p_cents, 'priceQuantity', 1,
    'taxRateBasisPoints', 1900, 'amountCents', p_cents, 'unitLabel', 'psch');
$$;
grant execute on function pg_temp.part(text, bigint) to service_role;

-- The change lines the review lists: name, quantity and what steps handed on.
create function pg_temp.change_lines(p_review jsonb default pg_temp.review()) returns text[] language sql as $$
  select array_agg(format('%s %s %s/%s', line ->> 'name', line ->> 'quantity', line ->> 'billable',
      line ->> 'excluded') order by line ->> 'name')
  from jsonb_array_elements(p_review -> 'changes') change
  cross join lateral jsonb_array_elements(change -> 'lines') line;
$$;
grant execute on function pg_temp.change_lines(jsonb) to service_role;

select pg_temp.basis('festpreis1', 'job', '39950000-0000-4000-8000-000000000050', 1, 'festpreis');
select pg_temp.basis('aufwand1', 'job', '39950000-0000-4000-8000-000000000051', 1, 'nach_aufwand');
select pg_temp.basis('project festpreis1', 'project', '39950000-0000-4000-8000-000000000060', 1, 'festpreis');
select pg_temp.basis('clientless festpreis1', 'job', '39950000-0000-4000-8000-000000000053', 1, 'festpreis');

set local role service_role;

-- A submitted Nachweis opens a Nachtrag „gemeldet“ on Festpreis work, a job's or a project's, and
-- none on work „nach Aufwand“ or without a basis.
select pg_temp.submit('festpreis nachweis', 'job', '39950000-0000-4000-8000-000000000050');
select pg_temp.submit('aufwand nachweis', 'job', '39950000-0000-4000-8000-000000000051');
select pg_temp.submit('plain nachweis', 'job', '39950000-0000-4000-8000-000000000052');
select pg_temp.submit('project nachweis', 'project', '39950000-0000-4000-8000-000000000060');
select pg_temp.submit('clientless nachweis', 'job', '39950000-0000-4000-8000-000000000053');
do $$
begin
  insert into ids select 'extra', pg_temp.extra_of('festpreis nachweis') where pg_temp.extra_of('festpreis nachweis') is not null;
  if pg_temp.id('extra') is null
    or (select format('%s %s %s', lead_state, decision, price_status) from public.order_extras
      where id = pg_temp.id('extra')) is distinct from 'reported open unpriced'
    or not exists (select 1 from public.order_extra_events where order_extra_id = pg_temp.id('extra')
      and event_type = 'reported')
  then raise exception 'a Nachweis on Festpreis work opens a Nachtrag „gemeldet“ with its history'; end if;
  if pg_temp.extra_of('project nachweis') is null then
    raise exception 'a Nachweis on a project with a Festpreis opens a Nachtrag';
  end if;
  if pg_temp.extra_of('aufwand nachweis') is not null or pg_temp.extra_of('plain nachweis') is not null then
    raise exception 'work „nach Aufwand“ or without a basis opens no Nachtrag';
  end if;
end;
$$;

-- Such a Nachtrag is never agreed „nach Aufwand“: no order names its Auftraggeber's rates.
select pg_temp.expect_refusal('a Festpreis Nachtrag agreed „nach Aufwand“',
  $$select public.agree_order_extra_time_and_material('39950000-0000-4000-8000-000000000010',
    '39950000-0000-4000-8000-000000000002', pg_temp.id('extra'),
    (select version from public.order_extras where id = pg_temp.id('extra')), gen_random_uuid(), null)$$,
  'order_not_found');
-- A Nachtragsangebot needs the work's customer: work on a Festpreis without one says so.
select pg_temp.expect_refusal('a Nachtragsangebot on work without a customer',
  $$select public.create_extra_offer('39950000-0000-4000-8000-000000000002', '39950000-0000-4000-8000-000000000010',
    pg_temp.extra_of('clientless nachweis'),
    (select version from public.order_extras where id = pg_temp.extra_of('clientless nachweis')), gen_random_uuid())$$,
  'client_required');
do $$
begin
  if public.get_order_extra_rate_inputs('39950000-0000-4000-8000-000000000010', pg_temp.id('extra')) is not null then
    raise exception 'a Festpreis Nachtrag has no rate inputs';
  end if;
end;
$$;

-- Its Nachtragsangebot names the Festpreis version it changes, not an order; the offer page names the
-- work and its Festpreis baseline, and keeps a string order number for the released build. The Annahme agrees the Nachtrag and writes the change; the Festpreis stays.
do $$
declare
  v_offer uuid := public.create_extra_offer('39950000-0000-4000-8000-000000000002',
    '39950000-0000-4000-8000-000000000010', pg_temp.id('extra'),
    (select version from public.order_extras where id = pg_temp.id('extra')), gen_random_uuid());
  v_document uuid := gen_random_uuid();
  v_page jsonb;
begin
  insert into ids values ('change offer', v_offer);
  if (select format('%s %s', link.order_id is null, link.charging_basis_id = pg_temp.id('festpreis1'))
      from public.order_extra_offers link where link.offer_id = v_offer) is distinct from 't t' then
    raise exception 'the Nachtragsangebot names the Festpreis version as its baseline';
  end if;
  v_page := public.get_offer_extra('39950000-0000-4000-8000-000000000010', v_offer);
  if v_page ->> 'extraId' is distinct from pg_temp.id('extra')::text or v_page ->> 'baseline' is distinct from 'festpreis'
    -- The released build's reader takes a string here (rollback).
    or v_page -> 'orderOfferNumber' is distinct from '""'::jsonb
    or v_page #>> '{work,workId}' is distinct from '39950000-0000-4000-8000-000000000050'
    or public.get_offer_extra('39950000-0000-4000-8000-000000000011', v_offer) is not null then
    raise exception 'the offer page names the Nachtrag and its work, without an order: %', v_page;
  end if;
  perform public.save_offer_content('39950000-0000-4000-8000-000000000002',
    '39950000-0000-4000-8000-000000000010', v_offer, 1, gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('title', 'Nachtrag Bad', 'netCents', 45000, 'positions', jsonb_build_array(
      jsonb_build_object('kind', 'free', 'name', 'Heizkörper 600 x 1000', 'description', '', 'quantity', '1',
        'unit', 'piece', 'unitLabel', 'Stk.', 'unitPriceCents', 45000, 'priceQuantity', 1,
        'taxRateBasisPoints', 1900, 'amountCents', 45000,
        'source', jsonb_build_object('kind', 'article', 'id', '39950000-0000-4000-8000-000000000040'),
        'purchaseCost', jsonb_build_object('amountCents', 30000, 'priceQuantity', 1),
        'positionType', jsonb_build_object('kind', 'normal'))))),
    '{"netCents": 45000, "taxCents": 8550, "grossCents": 53550, "positionTypes": true}');
  perform public.send_offer('39950000-0000-4000-8000-000000000002', '39950000-0000-4000-8000-000000000010',
    v_offer, 1, 2, gen_random_uuid(), 'post', (now() at time zone 'Europe/Berlin')::date,
    'Hausverwaltung Lindenhof GmbH', 'Hofweg 1, 10117 Berlin', '{"site": null, "positionTypes": true}', v_document,
    '39950000-0000-4000-8000-000000000010/' || v_document || '/Angebot.pdf', 'Angebot.pdf', 2048, repeat('b', 64));
  perform public.accept_offer('39950000-0000-4000-8000-000000000002', '39950000-0000-4000-8000-000000000010',
    v_offer, 2, gen_random_uuid(), 1, 'Erika Musterfrau', (now() at time zone 'Europe/Berlin')::date, 'unterschrift',
    '', '{}', '{"netCents": 45000, "taxCents": 8550, "grossCents": 53550}');
  if (select format('%s %s', price_status, amount_cents) from public.order_extras where id = pg_temp.id('extra'))
    is distinct from 'agreed 45000' then
    raise exception 'the Annahme agrees the Nachtrag at the accepted net';
  end if;
  if (select format('%s %s', fixed_price_cents, count(*) over ()) from public.work_charging_bases
      where work_id = '39950000-0000-4000-8000-000000000050') is distinct from '48000 1' then
    raise exception 'the Festpreis never changes';
  end if;
end;
$$;

-- Agreed but not released, the change bills nothing; released, it is listed beside the Festpreis and
-- a step bills a part of the Festpreis and the change line together. The field sees its scope.
do $$
declare
  v_scope jsonb;
begin
  if pg_temp.review() -> 'changes' is distinct from '[]'::jsonb then
    raise exception 'an unreleased change is not in the review';
  end if;
  perform pg_temp.decide('released');
  if pg_temp.change_lines() is distinct from array['Heizkörper 600 x 1000 1.000 0/0'] then
    raise exception 'the released change is in the Festpreis review: %', pg_temp.review() -> 'changes';
  end if;
  perform pg_temp.save(jsonb_build_array(pg_temp.part('festpreis1', 20000),
    pg_temp.changed('Heizkörper 600 x 1000', '1')), 0);
  if pg_temp.change_lines() is distinct from array['Heizkörper 600 x 1000 1.000 1.000/0'] then
    raise exception 'the step handed on the change line: %', pg_temp.change_lines();
  end if;
  v_scope := public.get_work_scope('39950000-0000-4000-8000-000000000010', 'job',
    '39950000-0000-4000-8000-000000000050');
  if jsonb_array_length(v_scope) is distinct from 1 or (v_scope -> 0 ->> 'change')::boolean is not true
    or v_scope #>> '{0,sections,0,lines,0,name}' is distinct from 'Heizkörper 600 x 1000'
    or v_scope::text ~ '(?i)cents|price|amount' then
    raise exception 'the field sees the released change as scope without a price: %', v_scope;
  end if;
end;
$$;
select pg_temp.expect_refusal('the change line billed twice',
  $$select pg_temp.save(jsonb_build_array(pg_temp.changed('Heizkörper 600 x 1000', '1')), 1)$$,
  'quantity_exceeds_remaining');
select pg_temp.expect_refusal('a foreign admin bills the change',
  $$select pg_temp.save(jsonb_build_array(pg_temp.changed('Heizkörper 600 x 1000', '1')), 0,
    '39950000-0000-4000-8000-000000000006', '39950000-0000-4000-8000-000000000011')$$, 'work_not_found');
do $$
begin
  if pg_temp.review('39950000-0000-4000-8000-000000000011') -> 'changes' is distinct from '[]'::jsonb
    or public.get_work_scope('39950000-0000-4000-8000-000000000011', 'job',
      '39950000-0000-4000-8000-000000000050') is distinct from '[]'::jsonb then
    raise exception 'another organization reads the change';
  end if;
end;
$$;

-- A later version of the basis keeps the change with the work: still listed, with what remains.
reset role;
select pg_temp.basis('aufwand2', 'job', '39950000-0000-4000-8000-000000000050', 2, 'nach_aufwand');
set local role service_role;
do $$
begin
  if pg_temp.change_lines() is distinct from array['Heizkörper 600 x 1000 1.000 1.000/0'] then
    raise exception 'a later version keeps the change in the review: %', pg_temp.change_lines();
  end if;
end;
$$;

-- Once the job's project holds an order, which supersedes the job's Festpreis, the change belongs
-- to the project's review: the job's lists it no more, and the project's bills what remains of it.
reset role;
update public.jobs set project_id = '39950000-0000-4000-8000-000000000061'
where id = '39950000-0000-4000-8000-000000000050';
set local role service_role;
do $$
declare
  v_offer uuid := public.create_offer('39950000-0000-4000-8000-000000000002', '39950000-0000-4000-8000-000000000010',
    gen_random_uuid(), 'Neubau Hofweg 1', '39950000-0000-4000-8000-000000000020', null, null, 'project',
    '39950000-0000-4000-8000-000000000061');
  v_document uuid := gen_random_uuid();
  v_project jsonb;
begin
  perform public.save_offer_content('39950000-0000-4000-8000-000000000002',
    '39950000-0000-4000-8000-000000000010', v_offer, 1, gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('title', 'Montage', 'netCents', 80000, 'positions', jsonb_build_array(
      jsonb_build_object('kind', 'free', 'name', 'Montagepauschale', 'description', '', 'quantity', '1',
        'unit', 'piece', 'unitLabel', 'Stk.', 'unitPriceCents', 80000, 'priceQuantity', 1,
        'taxRateBasisPoints', 1900, 'amountCents', 80000, 'positionType', jsonb_build_object('kind', 'normal'))))),
    '{"netCents": 80000, "taxCents": 15200, "grossCents": 95200, "positionTypes": true}');
  perform public.send_offer('39950000-0000-4000-8000-000000000002', '39950000-0000-4000-8000-000000000010',
    v_offer, 1, 2, gen_random_uuid(), 'post', (now() at time zone 'Europe/Berlin')::date,
    'Hausverwaltung Lindenhof GmbH', 'Hofweg 1, 10117 Berlin', '{"site": null, "positionTypes": true}', v_document,
    '39950000-0000-4000-8000-000000000010/' || v_document || '/Angebot.pdf', 'Angebot.pdf', 2048, repeat('b', 64));
  perform public.accept_offer('39950000-0000-4000-8000-000000000002', '39950000-0000-4000-8000-000000000010',
    v_offer, 2, gen_random_uuid(), 1, 'Erika Musterfrau', (now() at time zone 'Europe/Berlin')::date, 'unterschrift',
    '', '{}', '{"netCents": 80000, "taxCents": 15200, "grossCents": 95200}');
  perform public.convert_offer_to_work('39950000-0000-4000-8000-000000000002',
    '39950000-0000-4000-8000-000000000010', v_offer, 3, gen_random_uuid(), 'offer_work', '');
  v_project := public.get_billing_review('39950000-0000-4000-8000-000000000010', 'project',
    '39950000-0000-4000-8000-000000000061');
  if pg_temp.change_lines() is not null
    or pg_temp.change_lines(v_project) is distinct from array['Heizkörper 600 x 1000 1.000 1.000/0'] then
    raise exception 'the project''s order moves the job''s change to its review: job %, project %',
      pg_temp.change_lines(), pg_temp.change_lines(v_project);
  end if;
  perform pg_temp.expect_refusal('the project bills more of the change than remains', format(
    $q$select public.save_billing_step('39950000-0000-4000-8000-000000000002',
      '39950000-0000-4000-8000-000000000010', 'project', '39950000-0000-4000-8000-000000000061', 0,
      gen_random_uuid(), null, jsonb_build_array(pg_temp.changed('Heizkörper 600 x 1000', '1')))$q$),
    'quantity_exceeds_remaining');
end;
$$;

-- Withdrawn after its release, the Nachweis takes its change out of the field's scope, as out of billing.
do $$
declare
  v_scope jsonb := '[{"change": true}]';
begin
  if (public.get_work_scope('39950000-0000-4000-8000-000000000010', 'job', '39950000-0000-4000-8000-000000000050')
      @> v_scope) is not true then
    raise exception 'the field reads the released change before the withdrawal';
  end if;
  perform public.record_work_artifact_action('39950000-0000-4000-8000-000000000010',
    '39950000-0000-4000-8000-000000000003', pg_temp.id('festpreis nachweis'),
    (select current_revision_id from public.work_artifacts where id = pg_temp.id('festpreis nachweis')),
    gen_random_uuid(), (select version from public.work_artifacts where id = pg_temp.id('festpreis nachweis')),
    'review_withdrawn', null, null, null, null, null);
  if (public.get_work_scope('39950000-0000-4000-8000-000000000010', 'job', '39950000-0000-4000-8000-000000000050')
      @> v_scope) is not false then
    raise exception 'a withdrawn Nachweis leaves its change in the field''s scope';
  end if;
end;
$$;

-- The link names exactly one baseline, a version of its own organization; no signed-in role reads it.
reset role;
do $$
begin
  if not exists (
    select 1 from pg_constraint constraint_row
    where constraint_row.conrelid = 'public.order_extra_offers'::regclass and constraint_row.contype = 'f'
      and constraint_row.confrelid = 'public.work_charging_bases'::regclass
      and (select array_agg(attribute.attname::text order by key.ordinality)
        from unnest(constraint_row.conkey) with ordinality key(attnum, ordinality)
        join pg_attribute attribute
          on attribute.attrelid = constraint_row.conrelid and attribute.attnum = key.attnum)
        is not distinct from array['charging_basis_id', 'organization_id'])
  then raise exception 'a link''s Festpreis version is bound to its organization by a composite key'; end if;
  if has_table_privilege('authenticated', 'public.order_extra_offers', 'select')
    or has_function_privilege('authenticated', 'app_private.work_extra_basis(uuid, uuid, uuid)', 'execute')
  then raise exception 'a signed-in role reads a Nachtrag''s baseline'; end if;
end;
$$;
select pg_temp.expect_refusal('a link with both an order and a Festpreis',
  $$insert into public.order_extra_offers (offer_id, organization_id, order_extra_id, evidence_revision_id, order_id,
      charging_basis_id)
    select gen_random_uuid(), link.organization_id, link.order_extra_id, link.evidence_revision_id,
      (select id from public.orders where project_id = '39950000-0000-4000-8000-000000000061'), link.charging_basis_id
    from public.order_extra_offers link where link.offer_id = pg_temp.id('change offer')$$,
  '23514');
select pg_temp.expect_refusal('a link without a baseline',
  $$insert into public.order_extra_offers (offer_id, organization_id, order_extra_id, evidence_revision_id)
    select gen_random_uuid(), link.organization_id, link.order_extra_id, link.evidence_revision_id
    from public.order_extra_offers link where link.offer_id = pg_temp.id('change offer')$$,
  '23514');

rollback;
