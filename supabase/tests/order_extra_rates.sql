-- A Nachtrag agreed „nach Aufwand“ freezes its own rates (migration
-- 20271020150000_agree_a_nachtrag_nach_aufwand.sql). Only Admin and Büro of
-- the organization agree it, at the Nachtrag's version, from the inputs of the
-- order's Auftraggeber today; the frozen rates never change after a price
-- change; a repeated agreement freezes once; a Nachtragsangebot and an
-- agreement „nach Aufwand“ never both change the order for one revision; the
-- office reads the rates on the order, the field reads a released one as text
-- without a rate; no signed-in role reads the table or runs a function.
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
  ('39550000-0000-4000-8000-000000000001'::uuid, 'rates-admin@example.test', 'Erika'),
  ('39550000-0000-4000-8000-000000000002'::uuid, 'rates-buero@example.test', 'Max'),
  ('39550000-0000-4000-8000-000000000003'::uuid, 'rates-monteur@example.test', 'Lena'),
  ('39550000-0000-4000-8000-000000000006'::uuid, 'rates-foreign@example.test', 'Otto')
) as person(id, email, first_name);

insert into public.organizations (id, name, admin_id, unique_code) values
('39550000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH', '39550000-0000-4000-8000-000000000001', 'RATESORG'),
('39550000-0000-4000-8000-000000000011', 'Fremde Haustechnik GmbH', '39550000-0000-4000-8000-000000000006', 'RATESFRM');
insert into public.organization_members (organization_id, user_id, role) values
('39550000-0000-4000-8000-000000000010', '39550000-0000-4000-8000-000000000002', 'buero'),
('39550000-0000-4000-8000-000000000010', '39550000-0000-4000-8000-000000000003', 'employee');
-- 20 accepts the order; 21, with conditions of its own, becomes the job's Auftraggeber afterwards.
insert into public.clients (id, organization_id, name, client_type, address) values
('39550000-0000-4000-8000-000000000020', '39550000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin'),
('39550000-0000-4000-8000-000000000021', '39550000-0000-4000-8000-000000000010',
 'Erika Musterfrau', 'privat', 'Ebereschenweg 3, 10115 Berlin');
insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by) values
('39550000-0000-4000-8000-000000000050', '39550000-0000-4000-8000-000000000010', 'Heizung Hofweg 1',
 'RATES-1', '39550000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '39550000-0000-4000-8000-000000000001');
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by) values
('39550000-0000-4000-8000-000000000010', '39550000-0000-4000-8000-000000000050',
 '39550000-0000-4000-8000-000000000003', '39550000-0000-4000-8000-000000000001');
-- 80 Monteurstunde (Arbeit), 81 Anfahrt with the customer's own price, 82 a Pauschale, which is no rate.
insert into public.leistungen (id, organization_id, leistung_number, name, kind, unit, tax_rate_basis_points) values
('39550000-0000-4000-8000-000000000080', '39550000-0000-4000-8000-000000000010', 'L-1', 'Monteurstunde',
 'arbeit', 'hour', 1900),
('39550000-0000-4000-8000-000000000081', '39550000-0000-4000-8000-000000000010', 'L-2', 'Anfahrt Zone 1',
 'anfahrt', 'flat_rate', 1900),
('39550000-0000-4000-8000-000000000082', '39550000-0000-4000-8000-000000000010', 'L-3', 'Wartungspauschale',
 'pauschale', 'flat_rate', 1900);
insert into public.leistung_price_versions (id, organization_id, leistung_id, valid_from, sale_price_cents) values
('39550000-0000-4000-8000-000000000090', '39550000-0000-4000-8000-000000000010',
 '39550000-0000-4000-8000-000000000080', '2026-01-01', 7200),
('39550000-0000-4000-8000-000000000091', '39550000-0000-4000-8000-000000000010',
 '39550000-0000-4000-8000-000000000081', '2026-01-01', 4500),
('39550000-0000-4000-8000-000000000092', '39550000-0000-4000-8000-000000000010',
 '39550000-0000-4000-8000-000000000082', '2026-01-01', 9900);
insert into public.client_price_conditions (id, organization_id, client_id, version, valid_from,
  material_discount_tenths, arbeit_discount_tenths, anfahrt_discount_tenths, attempt_key) values
('39550000-0000-4000-8000-000000000070', '39550000-0000-4000-8000-000000000010',
 '39550000-0000-4000-8000-000000000020', 1, '2026-01-01', 100, 50, 0, gen_random_uuid());
insert into public.client_price_condition_leistungen (organization_id, condition_id, leistung_id, sale_price_cents)
values ('39550000-0000-4000-8000-000000000010', '39550000-0000-4000-8000-000000000070',
  '39550000-0000-4000-8000-000000000081', 3900);
insert into public.client_price_conditions (id, organization_id, client_id, version, valid_from,
  material_discount_tenths, arbeit_discount_tenths, anfahrt_discount_tenths, attempt_key) values
('39550000-0000-4000-8000-000000000072', '39550000-0000-4000-8000-000000000010',
 '39550000-0000-4000-8000-000000000021', 1, '2026-01-01', 0, 300, 0, gen_random_uuid());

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

-- A snapshot of the inputs as lib/orders/ builds it (the prices stand in for its arithmetic).
create function pg_temp.pricing_of(p_inputs jsonb) returns jsonb language sql as $$
  select jsonb_build_object(
    'condition', case when p_inputs -> 'condition' = 'null'::jsonb then null else jsonb_build_object(
      'id', p_inputs #> '{condition,id}', 'version', p_inputs #> '{condition,version}',
      'validFrom', p_inputs #> '{condition,validFrom}') end,
    'materialDiscountTenths', coalesce((p_inputs #>> '{condition,materialDiscountTenths}')::integer, 0),
    'rates', coalesce((select jsonb_agg(jsonb_build_object(
        'leistungId', leistung -> 'id', 'kind', leistung -> 'kind', 'number', leistung -> 'number',
        'name', leistung -> 'name', 'unit', leistung -> 'unit', 'unitLabel', 'Std.',
        'taxRateBasisPoints', leistung -> 'taxRateBasisPoints', 'priceVersionId', leistung -> 'priceVersionId',
        'listPriceCents', leistung -> 'listPriceCents',
        'priceCents', coalesce(nullif(leistung -> 'ownPriceCents', 'null'::jsonb), leistung -> 'listPriceCents'),
        'source', 'kundenkondition'))
      from jsonb_array_elements(p_inputs -> 'leistungen') leistung), '[]'::jsonb));
$$;
grant execute on function pg_temp.pricing_of(jsonb) to service_role;

-- Today's snapshot of the Nachtrag p_extra, as the server resolves it.
create function pg_temp.today_pricing(p_extra uuid) returns jsonb language sql as $$
  select pg_temp.pricing_of(public.get_order_extra_rate_inputs('39550000-0000-4000-8000-000000000010', p_extra));
$$;
grant execute on function pg_temp.today_pricing(uuid) to service_role;

-- The agreement „nach Aufwand“ at the Nachtrag's current version, by Büro unless named.
create function pg_temp.agree(p_extra uuid, p_key uuid default gen_random_uuid(),
  p_actor uuid default '39550000-0000-4000-8000-000000000002',
  p_organization uuid default '39550000-0000-4000-8000-000000000010',
  p_pricing jsonb default null) returns jsonb language sql as $$
  select public.agree_order_extra_time_and_material(p_organization, p_actor, p_extra,
    (select version from public.order_extras where id = p_extra), p_key,
    coalesce(p_pricing, pg_temp.today_pricing(p_extra)));
$$;
grant execute on function pg_temp.agree(uuid, uuid, uuid, uuid, jsonb) to service_role;

create function pg_temp.decide(p_extra uuid, p_step text, p_reason text default null) returns jsonb language sql as $$
  select public.decide_order_extra('39550000-0000-4000-8000-000000000010', '39550000-0000-4000-8000-000000000002',
    p_extra, (select version from public.order_extras where id = p_extra), gen_random_uuid(), p_step, p_reason, null);
$$;
grant execute on function pg_temp.decide(uuid, text, text) to service_role;

-- A Regie- oder Änderungsnachweis on the job by the Monteur, submitted; answers its Nachtrag.
create function pg_temp.submit(p_title text) returns uuid language plpgsql as $$
declare
  v_artifact uuid := gen_random_uuid();
begin
  perform public.create_work_artifact_revision('39550000-0000-4000-8000-000000000010',
    '39550000-0000-4000-8000-000000000003', v_artifact, v_artifact, null,
    '39550000-0000-4000-8000-000000000050', null, 'change_work', 'customer_facing', now(), p_title,
    '{"changeDescription": "Zweiten Heizkreis absperren", "changeReason": "Wunsch der Kundin", "requestedByContext": "Erika Musterfrau vor Ort"}',
    null, null, true, gen_random_uuid(), null);
  return (select id from public.order_extras where work_artifact_id = v_artifact);
end;
$$;
grant execute on function pg_temp.submit(text) to service_role;

create function pg_temp.agreements(p_extra uuid) returns bigint language sql as $$
  select count(*) from public.order_extra_rate_agreements where order_extra_id = p_extra;
$$;
grant execute on function pg_temp.agreements(uuid) to service_role;

-- The rates as first frozen, to compare after a price change.
create temporary table frozen (pricing jsonb not null);
grant select, insert on frozen to service_role;

set local role service_role;

-- The job's order from an accepted offer; two Nachweise on it open two Nachträge.
do $$
declare
  v_offer uuid := public.create_offer('39550000-0000-4000-8000-000000000002', '39550000-0000-4000-8000-000000000010',
    gen_random_uuid(), 'Heizung Hofweg 1', '39550000-0000-4000-8000-000000000020', null, null, 'job',
    '39550000-0000-4000-8000-000000000050');
  v_document uuid := gen_random_uuid();
  v_totals jsonb := '{"netCents": 80000, "taxCents": 15200, "grossCents": 95200}';
begin
  perform public.save_offer_content('39550000-0000-4000-8000-000000000002',
    '39550000-0000-4000-8000-000000000010', v_offer, 1, gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('title', 'Montage', 'netCents', 80000, 'positions', jsonb_build_array(
      jsonb_build_object('kind', 'free', 'name', 'Montagepauschale', 'description', '', 'quantity', '1',
        'unit', 'piece', 'unitLabel', 'Stk.', 'unitPriceCents', 80000, 'priceQuantity', 1,
        'taxRateBasisPoints', 1900, 'amountCents', 80000, 'positionType', jsonb_build_object('kind', 'normal'))))),
    v_totals || '{"positionTypes": true}');
  perform public.send_offer('39550000-0000-4000-8000-000000000002', '39550000-0000-4000-8000-000000000010',
    v_offer, 1, 2, gen_random_uuid(), 'post', (now() at time zone 'Europe/Berlin')::date,
    'Hausverwaltung Lindenhof GmbH', 'Hofweg 1, 10117 Berlin', '{"site": null, "positionTypes": true}', v_document,
    '39550000-0000-4000-8000-000000000010/' || v_document || '/Angebot.pdf', 'Angebot.pdf', 2048, repeat('b', 64));
  perform public.accept_offer('39550000-0000-4000-8000-000000000002', '39550000-0000-4000-8000-000000000010',
    v_offer, 2, gen_random_uuid(), 1, 'Erika Musterfrau', (now() at time zone 'Europe/Berlin')::date,
    'unterschrift', '', '{}', v_totals);
  perform public.convert_offer_to_work('39550000-0000-4000-8000-000000000002',
    '39550000-0000-4000-8000-000000000010', v_offer, 3, gen_random_uuid(), 'offer_work', '');
  insert into ids select 'order', id from public.orders where offer_id = v_offer;
  insert into ids values ('extra', pg_temp.submit('Absperrung Heizkreis 2')),
    ('offered extra', pg_temp.submit('Zusätzlicher Heizkörper Bad'));
end;
$$;

-- The office makes another customer the job's Auftraggeber after the conversion; the order keeps its own.
reset role;
select app_private.record_work_billing_parties('39550000-0000-4000-8000-000000000010', 'job',
  '39550000-0000-4000-8000-000000000050', '39550000-0000-4000-8000-000000000021',
  '39550000-0000-4000-8000-000000000021', 'buero', '39550000-0000-4000-8000-000000000002');
set local role service_role;

-- The inputs are the order's Auftraggeber's of today, as its accepted revision froze them: the condition,
-- the Arbeit and the Anfahrt, not the Pauschale.
do $$
declare
  v_inputs jsonb := public.get_order_extra_rate_inputs('39550000-0000-4000-8000-000000000010', pg_temp.id('extra'));
begin
  if v_inputs #>> '{condition,id}' is distinct from '39550000-0000-4000-8000-000000000070'
    or (select array_agg(leistung ->> 'name' order by leistung ->> 'name')
      from jsonb_array_elements(v_inputs -> 'leistungen') leistung)
      is distinct from array['Anfahrt Zone 1', 'Monteurstunde']
  then raise exception 'the rate inputs are the order''s Auftraggeber''s Arbeit and Anfahrt today: %', v_inputs; end if;
  if public.get_order_extra_rate_inputs('39550000-0000-4000-8000-000000000011', pg_temp.id('extra')) is not null then
    raise exception 'another organization reads no rate inputs of the Nachtrag';
  end if;
end;
$$;

-- Only Admin and Büro of the organization agree it, at the version they saw, from the inputs of today.
select pg_temp.expect_refusal('the Monteur agrees „nach Aufwand“',
  $$select pg_temp.agree(pg_temp.id('extra'), gen_random_uuid(), '39550000-0000-4000-8000-000000000003')$$,
  'not_authorized');
select pg_temp.expect_refusal('a foreign admin names the Nachtrag in their organization',
  $$select pg_temp.agree(pg_temp.id('extra'), gen_random_uuid(), '39550000-0000-4000-8000-000000000006',
    '39550000-0000-4000-8000-000000000011')$$, 'order_extra_not_found');
select pg_temp.expect_refusal('a stale page agrees „nach Aufwand“', format(
  $$select public.agree_order_extra_time_and_material('39550000-0000-4000-8000-000000000010',
    '39550000-0000-4000-8000-000000000002', %L, 99, gen_random_uuid(), pg_temp.today_pricing(%L))$$,
  pg_temp.id('extra'), pg_temp.id('extra')), 'order_extra_changed');
select pg_temp.expect_refusal('rates resolved from another list price',
  $$select pg_temp.agree(pg_temp.id('extra'), p_pricing => jsonb_set(pg_temp.today_pricing(pg_temp.id('extra')),
    '{rates,0,listPriceCents}', '1'))$$, 'prices_changed');
select pg_temp.expect_refusal('rates without a price',
  $$select pg_temp.agree(pg_temp.id('extra'), p_pricing => jsonb_set(pg_temp.today_pricing(pg_temp.id('extra')),
    '{rates,0,priceCents}', '"viel"'))$$, 'invalid_input');
do $$
begin
  if pg_temp.agreements(pg_temp.id('extra')) is distinct from 0::bigint
    or (select price_status from public.order_extras where id = pg_temp.id('extra')) is distinct from 'unpriced'
  then raise exception 'a refused agreement leaves no rates and no state'; end if;
end;
$$;

-- The agreement freezes the rates for the reported revision, agrees the Nachtrag without an amount and writes
-- one history entry; a repeated press answers it, and an agreed Nachtrag is not agreed again.
do $$
declare
  v_key uuid := gen_random_uuid();
  v_pricing jsonb := pg_temp.today_pricing(pg_temp.id('extra'));
  v_answer jsonb := pg_temp.agree(pg_temp.id('extra'), v_key, p_pricing => v_pricing);
  v_extra public.order_extras;
  v_row public.order_extra_rate_agreements;
begin
  select * into v_extra from public.order_extras where id = pg_temp.id('extra');
  select * into v_row from public.order_extra_rate_agreements where order_extra_id = v_extra.id;
  if v_extra.price_status is distinct from 'agreed' or v_extra.amount_cents is not null
    or (v_answer ->> 'version')::integer is distinct from v_extra.version
  then raise exception 'the Nachtrag is agreed without an amount: %', to_jsonb(v_extra); end if;
  if v_row.pricing is distinct from v_pricing or v_row.order_id is distinct from pg_temp.id('order')
    or v_row.evidence_revision_id is distinct from v_extra.evidence_revision_id
    or v_row.price_day is distinct from (now() at time zone 'Europe/Berlin')::date
  then raise exception 'the rates are frozen for the revision, the order and today: %', to_jsonb(v_row); end if;
  if (select count(*) from public.order_extra_events where order_extra_id = v_extra.id and event_type = 'agreed'
      and amount_cents is null and reason = 'Nach Aufwand vereinbart') is distinct from 1::bigint
  then raise exception 'the agreement writes one history entry without an amount'; end if;
  if (pg_temp.agree(v_extra.id, v_key) ->> 'replay')::boolean is not true
    or pg_temp.agreements(v_extra.id) is distinct from 1::bigint then
    raise exception 'a repeated press answers its agreement';
  end if;
  -- A press repeated when the server found no inputs any more still answers its agreement.
  if (public.agree_order_extra_time_and_material('39550000-0000-4000-8000-000000000010',
      '39550000-0000-4000-8000-000000000002', v_extra.id, 1, v_key, null) ->> 'replay')::boolean is not true then
    raise exception 'a repeated press without inputs answers its agreement';
  end if;
  if (select version from public.order_extras where id = v_extra.id) is distinct from v_extra.version then
    raise exception 'both agreement replays must keep the extra''s version unchanged';
  end if;
  if (select array_agg(attempt_key) from public.order_extra_events
      where order_extra_id = v_extra.id and event_type = 'agreed') is distinct from array[v_key] then
    raise exception 'both agreement replays must keep only the original agreement event';
  end if;
  perform pg_temp.expect_refusal('an agreed Nachtrag agreed again',
    format('select pg_temp.agree(%L)', v_extra.id), 'order_extra_unchanged');
  insert into frozen values (v_row.pricing);
end;
$$;

-- The frozen rates never change after a price change: a new list price and new conditions from today change
-- the inputs, not the rates. Disputed and agreed again, the Nachtrag takes the rates it froze first.
reset role;
insert into public.leistung_price_versions (organization_id, leistung_id, valid_from, sale_price_cents) values
('39550000-0000-4000-8000-000000000010', '39550000-0000-4000-8000-000000000080',
 (now() at time zone 'Europe/Berlin')::date, 8100);
insert into public.client_price_conditions (id, organization_id, client_id, version, valid_from,
  material_discount_tenths, arbeit_discount_tenths, anfahrt_discount_tenths, attempt_key) values
('39550000-0000-4000-8000-000000000071', '39550000-0000-4000-8000-000000000010',
 '39550000-0000-4000-8000-000000000020', 2, (now() at time zone 'Europe/Berlin')::date, 200, 0, 0, gen_random_uuid());
set local role service_role;
do $$
declare
  v_inputs jsonb := public.get_order_extra_rate_inputs('39550000-0000-4000-8000-000000000010', pg_temp.id('extra'));
begin
  if (select (leistung ->> 'listPriceCents')::bigint from jsonb_array_elements(v_inputs -> 'leistungen') leistung
      where leistung ->> 'id' = '39550000-0000-4000-8000-000000000080') is distinct from 8100::bigint then
    raise exception 'the raw Arbeit input must use the new 8100-cent list price: %', v_inputs;
  end if;
  if v_inputs #>> '{condition,id}' is distinct from '39550000-0000-4000-8000-000000000071' then
    raise exception 'the raw inputs must use the new customer condition ending in 0071: %', v_inputs;
  end if;
  perform pg_temp.decide(pg_temp.id('extra'), 'disputed', 'Kundin bestreitet die Stunden');
  perform pg_temp.agree(pg_temp.id('extra'));
  if pg_temp.agreements(pg_temp.id('extra')) is distinct from 1::bigint
    or (select pricing from public.order_extra_rate_agreements where order_extra_id = pg_temp.id('extra'))
      is distinct from (select pricing from frozen)
    or (select price_status from public.order_extras where id = pg_temp.id('extra')) is distinct from 'agreed'
  then raise exception 'a repeated agreement keeps the rates it froze first'; end if;
  if (public.get_work_orders('39550000-0000-4000-8000-000000000010', 'job',
      '39550000-0000-4000-8000-000000000050') #> '{0,rateChanges,0,pricing}') is distinct from (select pricing from frozen)
  then raise exception 'the office reads the frozen rates on the order'; end if;
end;
$$;

-- The office reads the change with its rates and state; the field reads nothing of it before the release, then
-- the Nachweis's title and what was done, without a rate.
do $$
declare
  v_order jsonb := public.get_work_orders('39550000-0000-4000-8000-000000000010', 'job',
    '39550000-0000-4000-8000-000000000050') -> 0;
  v_scope jsonb;
begin
  if jsonb_array_length(v_order -> 'rateChanges') is distinct from 1
    or jsonb_array_length(v_order -> 'changes') is distinct from 0
    or v_order #>> '{rateChanges,0,extraTitle}' is distinct from 'Absperrung Heizkreis 2'
    or v_order #>> '{rateChanges,0,decision}' is distinct from 'open'
    or v_order #>> '{rateChanges,0,priceStatus}' is distinct from 'agreed'
  then raise exception 'the office reads the change „nach Aufwand“ on its order: %', v_order; end if;
  if jsonb_array_length(public.get_work_scope('39550000-0000-4000-8000-000000000010', 'job',
      '39550000-0000-4000-8000-000000000050')) is distinct from 1
  then raise exception 'the field reads no unreleased change'; end if;
  perform pg_temp.decide(pg_temp.id('extra'), 'released');
  v_scope := public.get_work_scope('39550000-0000-4000-8000-000000000010', 'job', '39550000-0000-4000-8000-000000000050');
  if jsonb_array_length(v_scope) is distinct from 2
    or (v_scope -> 1) is distinct from jsonb_build_object('offerNumber', v_scope #> '{0,offerNumber}',
      'workKind', 'job', 'change', true, 'timeAndMaterial', true, 'sections', jsonb_build_array(jsonb_build_object(
        'number', '1', 'title', 'Absperrung Heizkreis 2', 'lines', jsonb_build_array(jsonb_build_object(
          'number', null, 'kind', 'text', 'name', 'Zweiten Heizkreis absperren', 'description', '',
          'quantity', null, 'unitLabel', null)))))
  then raise exception 'the field reads the released change as text only: %', v_scope; end if;
end;
$$;

-- One revision changes the order once: no Nachtragsangebot after the agreement, no agreement beside an open one.
select pg_temp.expect_refusal('a Nachtragsangebot of a revision agreed „nach Aufwand“', format(
  $$select public.create_extra_offer('39550000-0000-4000-8000-000000000002', '39550000-0000-4000-8000-000000000010',
    %L, (select version from public.order_extras where id = %L), gen_random_uuid())$$,
  pg_temp.id('extra'), pg_temp.id('extra')), 'extra_rates_agreed');
do $$
begin
  perform public.create_extra_offer('39550000-0000-4000-8000-000000000002', '39550000-0000-4000-8000-000000000010',
    pg_temp.id('offered extra'), (select version from public.order_extras where id = pg_temp.id('offered extra')),
    gen_random_uuid());
  perform pg_temp.expect_refusal('an agreement beside an open Nachtragsangebot',
    format('select pg_temp.agree(%L)', pg_temp.id('offered extra')), 'extra_offer_open');
end;
$$;

-- An amount replaces the revision's „nach Aufwand“ mode in both projections, never its history.
do $$
declare
  v_extra uuid := pg_temp.submit('Betragskorrektur Heizkreis');
  v_pricing jsonb := pg_temp.today_pricing(v_extra);
  v_order jsonb;
begin
  perform pg_temp.agree(v_extra);
  perform pg_temp.decide(v_extra, 'disputed', 'Kundin vereinbart einen festen Betrag');
  perform public.decide_order_extra('39550000-0000-4000-8000-000000000010',
    '39550000-0000-4000-8000-000000000002', v_extra,
    (select version from public.order_extras where id = v_extra), gen_random_uuid(), 'agreed', null, 42000);
  perform pg_temp.decide(v_extra, 'released');
  v_order := public.get_work_orders('39550000-0000-4000-8000-000000000010', 'job',
    '39550000-0000-4000-8000-000000000050') -> 0;
  if jsonb_array_length(v_order -> 'rateChanges') is distinct from 1 then
    raise exception 'an amount agreement must remove historical rates from the office projection: %', v_order;
  end if;
  if jsonb_array_length(public.get_work_scope('39550000-0000-4000-8000-000000000010', 'job',
      '39550000-0000-4000-8000-000000000050')) is distinct from 2 then
    raise exception 'an amount-only change must leave the field scope without a time-and-material change';
  end if;
  if (select amount_cents from public.order_extras where id = v_extra) is distinct from 42000::bigint
    or (select price_status from public.order_extras where id = v_extra) is distinct from 'agreed'
    or (select decision from public.order_extras where id = v_extra) is distinct from 'released' then
    raise exception 'the office card must keep the released amount agreement';
  end if;
  if pg_temp.agreements(v_extra) is distinct from 1::bigint
    or (select pricing from public.order_extra_rate_agreements where order_extra_id = v_extra)
      is distinct from v_pricing then
    raise exception 'an amount agreement must retain its frozen rate history';
  end if;
end;
$$;

-- Withdrawn after the release, the Nachweis takes its change „nach Aufwand“ out of the field's scope.
do $$
declare
  v_artifact uuid := (select work_artifact_id from public.order_extras where id = pg_temp.id('extra'));
begin
  perform public.record_work_artifact_action('39550000-0000-4000-8000-000000000010',
    '39550000-0000-4000-8000-000000000003', v_artifact,
    (select current_revision_id from public.work_artifacts where id = v_artifact), gen_random_uuid(),
    (select version from public.work_artifacts where id = v_artifact), 'review_withdrawn', null, null, null, null, null);
  if (public.get_work_scope('39550000-0000-4000-8000-000000000010', 'job', '39550000-0000-4000-8000-000000000050')
      @> '[{"timeAndMaterial": true}]') is distinct from false
  then raise exception 'a withdrawn Nachweis leaves its change „nach Aufwand“ in the field''s scope'; end if;
end;
$$;

-- Agreed without an amount only with the revision's rates; the rates never change.
reset role;
select pg_temp.expect_refusal('an agreed Nachtrag without an amount or rates', format(
  $$update public.order_extras set price_status = 'agreed', amount_cents = null where id = %L$$,
  pg_temp.id('offered extra')), 'order_extra_amount_missing');
select pg_temp.expect_refusal('frozen rates are edited', format(
  $$update public.order_extra_rate_agreements set pricing = '{"rates": []}' where order_extra_id = %L$$,
  pg_temp.id('extra')), 'event_ledger_history_immutable');
select pg_temp.expect_refusal('frozen rates are deleted', format(
  'delete from public.order_extra_rate_agreements where order_extra_id = %L', pg_temp.id('extra')),
  'event_ledger_history_immutable');

-- No signed-in role reads the rates or runs a function.
do $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '39550000-0000-4000-8000-000000000001',
    'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform pg_temp.expect_refusal('a signed-in member reads the frozen rates',
    'select * from public.order_extra_rate_agreements', '42501');
  perform pg_temp.expect_refusal('a signed-in member reads the rate inputs', format(
    'select public.get_order_extra_rate_inputs(%L, %L)', '39550000-0000-4000-8000-000000000010',
    pg_temp.id('extra')), '42501');
  perform pg_temp.expect_refusal('a signed-in member agrees „nach Aufwand“', format(
    'select public.agree_order_extra_time_and_material(%L, %L, %L, 1, gen_random_uuid(), %L)',
    '39550000-0000-4000-8000-000000000010', '39550000-0000-4000-8000-000000000001', pg_temp.id('extra'),
    '{"rates": []}'), '42501');
  execute 'reset role';
end;
$$;

-- Deleting the organization removes its frozen rates.
delete from public.organizations where id = '39550000-0000-4000-8000-000000000010';
do $$
begin
  if exists (select 1 from public.order_extra_rate_agreements
      where organization_id = '39550000-0000-4000-8000-000000000010') then
    raise exception 'organization cascade left frozen rates';
  end if;
end;
$$;

rollback;
