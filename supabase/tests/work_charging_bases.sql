-- Work without an accepted offer records its Abrechnungsgrundlage as versions
-- that never change, and a „nach Aufwand“ snapshot outlives a later condition
-- or price change
-- (migration 20271003125000_record_the_charging_basis_of_work_without_an_offer.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('38930000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'basis-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('38930000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'basis-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('38930000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'basis-employee@example.test', '', now(), '{}',
 '{"first_name":"Lena","last_name":"Monteurin"}', now(), now()),
('38930000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'basis-outsider@example.test', '', now(), '{}',
 '{"first_name":"Otto","last_name":"Fremd"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('38930000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH', '38930000-0000-4000-8000-000000000001', 'BASISQL'),
('38930000-0000-4000-8000-000000000011', 'Fremde Haustechnik GmbH', '38930000-0000-4000-8000-000000000004', 'BASISQO');
insert into public.organization_members (organization_id, user_id, role) values
('38930000-0000-4000-8000-000000000010', '38930000-0000-4000-8000-000000000002', 'buero'),
('38930000-0000-4000-8000-000000000010', '38930000-0000-4000-8000-000000000003', 'employee');

insert into public.clients (id, organization_id, name, client_type, address) values
('38930000-0000-4000-8000-000000000020', '38930000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin');
-- 50: the repair, assigned to the employee; 51: another job; 59: another organization's.
insert into public.jobs (id, organization_id, title, job_number, client_id, status, created_by, updated_at) values
('38930000-0000-4000-8000-000000000050', '38930000-0000-4000-8000-000000000010', 'Heizung tropft',
 'B-50', '38930000-0000-4000-8000-000000000020', 'nicht_bearbeitet', '38930000-0000-4000-8000-000000000001', '2026-01-01 00:00+00'),
('38930000-0000-4000-8000-000000000051', '38930000-0000-4000-8000-000000000010', 'Spülkasten',
 'B-51', null, 'nicht_bearbeitet', '38930000-0000-4000-8000-000000000001', default),
('38930000-0000-4000-8000-000000000059', '38930000-0000-4000-8000-000000000011', 'Fremd',
 'B-59', null, 'nicht_bearbeitet', '38930000-0000-4000-8000-000000000004', default);
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by) values
('38930000-0000-4000-8000-000000000010', '38930000-0000-4000-8000-000000000050',
 '38930000-0000-4000-8000-000000000003', '38930000-0000-4000-8000-000000000001');
insert into public.projects (id, organization_id, name, project_number, client_id, created_by) values
('38930000-0000-4000-8000-000000000060', '38930000-0000-4000-8000-000000000010', 'Bad Lindenhof',
 'P-60', '38930000-0000-4000-8000-000000000020', '38930000-0000-4000-8000-000000000001');

-- 80 Monteurstunde and 81 Helferstunde (Arbeit), 82 Anfahrt, 83 a Pauschale, 84 an Arbeit archived on
-- 2026-05-01, 85 Meisterstunde, whose list price starts only in 2037, 89 another organization's.
insert into public.leistungen (id, organization_id, leistung_number, name, kind, unit, tax_rate_basis_points,
  archived_at) values
('38930000-0000-4000-8000-000000000080', '38930000-0000-4000-8000-000000000010', 'L-1', 'Monteurstunde',
 'arbeit', 'hour', 1900, null),
('38930000-0000-4000-8000-000000000081', '38930000-0000-4000-8000-000000000010', 'L-2', 'Helferstunde',
 'arbeit', 'hour', 1900, null),
('38930000-0000-4000-8000-000000000082', '38930000-0000-4000-8000-000000000010', 'L-3', 'Anfahrt Zone 1',
 'anfahrt', 'flat_rate', 1900, null),
('38930000-0000-4000-8000-000000000083', '38930000-0000-4000-8000-000000000010', 'L-4', 'Wartungspauschale',
 'pauschale', 'flat_rate', 1900, null),
('38930000-0000-4000-8000-000000000084', '38930000-0000-4000-8000-000000000010', 'L-5', 'Alte Stunde',
 'arbeit', 'hour', 1900, '2026-05-01 10:00+02'),
('38930000-0000-4000-8000-000000000085', '38930000-0000-4000-8000-000000000010', 'L-6', 'Meisterstunde',
 'arbeit', 'hour', 1900, null),
('38930000-0000-4000-8000-000000000089', '38930000-0000-4000-8000-000000000011', 'L-1', 'Fremde Stunde',
 'arbeit', 'hour', 1900, null);
-- Helferstunde has no price before 2026-06-01, so it is no rate of a day before.
insert into public.leistung_price_versions (id, organization_id, leistung_id, valid_from, sale_price_cents,
  cost_rate_cents) values
('38930000-0000-4000-8000-000000000090', '38930000-0000-4000-8000-000000000010',
 '38930000-0000-4000-8000-000000000080', '2026-01-01', 7200, 4100),
('38930000-0000-4000-8000-000000000091', '38930000-0000-4000-8000-000000000010',
 '38930000-0000-4000-8000-000000000081', '2026-06-01', 5200, null),
('38930000-0000-4000-8000-000000000092', '38930000-0000-4000-8000-000000000010',
 '38930000-0000-4000-8000-000000000082', '2026-01-01', 4500, null),
('38930000-0000-4000-8000-000000000093', '38930000-0000-4000-8000-000000000010',
 '38930000-0000-4000-8000-000000000083', '2026-01-01', 9900, null),
('38930000-0000-4000-8000-000000000094', '38930000-0000-4000-8000-000000000010',
 '38930000-0000-4000-8000-000000000084', '2026-01-01', 6000, null),
('38930000-0000-4000-8000-000000000095', '38930000-0000-4000-8000-000000000010',
 '38930000-0000-4000-8000-000000000085', '2037-01-01', 9500, null),
('38930000-0000-4000-8000-000000000099', '38930000-0000-4000-8000-000000000011',
 '38930000-0000-4000-8000-000000000089', '2026-01-01', 9000, null);
-- The customer's conditions from 2026-03-01: 10 % on material, 5 % on Arbeit, own Anfahrt and Meister prices.
insert into public.client_price_conditions (id, organization_id, client_id, version, valid_from,
  material_discount_tenths, arbeit_discount_tenths, anfahrt_discount_tenths, attempt_key) values
('38930000-0000-4000-8000-000000000070', '38930000-0000-4000-8000-000000000010',
 '38930000-0000-4000-8000-000000000020', 1, '2026-03-01', 100, 50, 0, gen_random_uuid());
insert into public.client_price_condition_leistungen (organization_id, condition_id, leistung_id, sale_price_cents)
values ('38930000-0000-4000-8000-000000000010', '38930000-0000-4000-8000-000000000070',
  '38930000-0000-4000-8000-000000000082', 3900),
('38930000-0000-4000-8000-000000000010', '38930000-0000-4000-8000-000000000070',
  '38930000-0000-4000-8000-000000000085', 9000);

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

-- A record call as the server makes it; p_pricing as lib/orders/ resolves it.
create function pg_temp.record(
  p_actor uuid, p_work_kind text, p_work uuid, p_expected integer, p_kind text, p_pricing jsonb,
  p_reason text default null, p_key uuid default gen_random_uuid(), p_ordered_on date default '2026-07-15'
) returns jsonb language sql as $$
  select public.record_work_charging_basis(p_actor, '38930000-0000-4000-8000-000000000010', p_work_kind, p_work,
    p_expected, p_key, p_kind, 'Erika Musterfrau', p_ordered_on, 'telefon', 'Rückruf am Vormittag',
    case when p_kind = 'festpreis' then 48000 end, case when p_kind = 'festpreis' then 'Spülkasten tauschen' end,
    p_pricing, p_reason);
$$;
grant execute on function pg_temp.record(uuid, text, uuid, integer, text, jsonb, text, uuid, date) to service_role;

-- A snapshot of the inputs of a day as lib/orders/ builds it (the prices stand in for its arithmetic).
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
        'source', case when p_inputs -> 'condition' = 'null'::jsonb then 'listenpreis' else 'kundenkondition' end))
      from jsonb_array_elements(p_inputs -> 'leistungen') leistung), '[]'::jsonb));
$$;
grant execute on function pg_temp.pricing_of(jsonb) to service_role;

-- Grants: no client role reads or writes a version or runs a function.
do $$
declare
  v_role text;
begin
  if not (select relrowsecurity from pg_class where oid = 'public.work_charging_bases'::regclass) then
    raise exception 'work_charging_bases has no row level security';
  end if;
  foreach v_role in array array['anon', 'authenticated'] loop
    if has_table_privilege(v_role, 'public.work_charging_bases', 'SELECT')
      or has_table_privilege(v_role, 'public.work_charging_bases', 'INSERT')
      or has_table_privilege(v_role, 'public.work_charging_bases', 'UPDATE')
      or has_table_privilege(v_role, 'public.work_charging_bases', 'DELETE')
      or has_any_column_privilege(v_role, 'public.work_charging_bases', 'SELECT')
    then
      raise exception '% holds a privilege on work_charging_bases', v_role;
    end if;
    if has_function_privilege(v_role, 'public.get_work_charging_inputs(uuid, text, uuid, date)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.get_work_charging_bases(uuid, text, uuid)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.record_work_charging_basis(uuid, uuid, text, uuid, integer, uuid,
        text, text, date, text, text, bigint, text, jsonb, text, jsonb)', 'EXECUTE')
      or has_function_privilege(v_role, 'app_private.work_charging_inputs(uuid, uuid, date)', 'EXECUTE')
    then
      raise exception '% may run a charging basis function', v_role;
    end if;
  end loop;
end;
$$;

set local role service_role;

-- The inputs of a day: the customer's version of that day and each Arbeit and Anfahrt Leistung not
-- yet archived that day with a list price or an own price that day, by kind and name; no Pauschale,
-- nothing of another organization. Before the conditions start, none applies, and a Leistung
-- archived later still counts; a job without customer has none.
do $$
declare
  v_inputs jsonb := public.get_work_charging_inputs('38930000-0000-4000-8000-000000000010', 'job',
    '38930000-0000-4000-8000-000000000050', '2026-07-15');
begin
  if v_inputs #>> '{condition,id}' is distinct from '38930000-0000-4000-8000-000000000070'
    or (v_inputs #>> '{condition,materialDiscountTenths}')::integer is distinct from 100
    or (select array_agg(leistung ->> 'name' order by ordinality) from jsonb_array_elements(v_inputs -> 'leistungen')
        with ordinality leistung(leistung, ordinality))
      is distinct from array['Anfahrt Zone 1', 'Helferstunde', 'Meisterstunde', 'Monteurstunde']
    or (v_inputs #>> '{leistungen,0,ownPriceCents}')::integer is distinct from 3900
    or v_inputs #> '{leistungen,1,ownPriceCents}' is distinct from 'null'::jsonb
    or v_inputs #> '{leistungen,2,listPriceCents}' is distinct from 'null'::jsonb
    or (v_inputs #>> '{leistungen,2,ownPriceCents}')::integer is distinct from 9000
    or (v_inputs #>> '{leistungen,3,listPriceCents}')::integer is distinct from 7200
  then
    raise exception 'the inputs of the day are wrong: %', v_inputs;
  end if;
  v_inputs := public.get_work_charging_inputs('38930000-0000-4000-8000-000000000010', 'job',
    '38930000-0000-4000-8000-000000000050', '2026-02-01');
  if v_inputs -> 'condition' is distinct from 'null'::jsonb
    or (select array_agg(leistung ->> 'name' order by ordinality) from jsonb_array_elements(v_inputs -> 'leistungen')
        with ordinality leistung(leistung, ordinality))
      is distinct from array['Anfahrt Zone 1', 'Alte Stunde', 'Monteurstunde']
  then
    raise exception 'a day before the conditions, the Helferstunde price and the archive read %', v_inputs;
  end if;
  v_inputs := public.get_work_charging_inputs('38930000-0000-4000-8000-000000000010', 'job',
    '38930000-0000-4000-8000-000000000051', '2026-07-15');
  if v_inputs -> 'condition' is distinct from 'null'::jsonb then raise exception 'a job without customer read a condition'; end if;
  if public.get_work_charging_inputs('38930000-0000-4000-8000-000000000010', 'job',
      '38930000-0000-4000-8000-000000000059', '2026-07-15') is not null
    or public.get_work_charging_inputs('38930000-0000-4000-8000-000000000010', 'project',
      '38930000-0000-4000-8000-000000000050', '2026-07-15') is not null
  then
    raise exception 'another organization''s job or a job read as a project answered inputs';
  end if;
end;
$$;

-- Refusals before anything is written: the employee and an outsider are no office actor; another
-- organization's job is not found; a change without reason, a future day or a malformed snapshot is
-- invalid; a stale form is refused.
select pg_temp.expect_refusal('the employee''s record', format('select pg_temp.record(%L, ''job'', %L, 0, ''festpreis'', null)',
  '38930000-0000-4000-8000-000000000003', '38930000-0000-4000-8000-000000000050'), 'not_authorized');
select pg_temp.expect_refusal('the outsider''s record', format('select pg_temp.record(%L, ''job'', %L, 0, ''festpreis'', null)',
  '38930000-0000-4000-8000-000000000004', '38930000-0000-4000-8000-000000000050'), 'not_authorized');
select pg_temp.expect_refusal('another organization''s job',
  format('select pg_temp.record(%L, ''job'', %L, 0, ''festpreis'', null)',
  '38930000-0000-4000-8000-000000000002', '38930000-0000-4000-8000-000000000059'), 'work_not_found');
select pg_temp.expect_refusal('a job as a project',
  format('select pg_temp.record(%L, ''project'', %L, 0, ''festpreis'', null)',
  '38930000-0000-4000-8000-000000000002', '38930000-0000-4000-8000-000000000050'), 'work_not_found');
select pg_temp.expect_refusal('a stale first form',
  format('select pg_temp.record(%L, ''job'', %L, 1, ''festpreis'', null, ''Korrektur'')',
  '38930000-0000-4000-8000-000000000002', '38930000-0000-4000-8000-000000000050'), 'basis_changed');
select pg_temp.expect_refusal('a future order day',
  format('select pg_temp.record(%L, ''job'', %L, 0, ''festpreis'', null, null, gen_random_uuid(), %L)',
  '38930000-0000-4000-8000-000000000002', '38930000-0000-4000-8000-000000000050',
  (now() at time zone 'Europe/Berlin')::date + 2), 'invalid_input');
select pg_temp.expect_refusal('a Festpreis without amount',
  format('select public.record_work_charging_basis(%L, %L, ''job'', %L, 0, gen_random_uuid(), ''festpreis'',
    ''Erika Musterfrau'', ''2026-07-15'', ''telefon'', '''', null, ''Spülkasten'', null, null)',
  '38930000-0000-4000-8000-000000000002', '38930000-0000-4000-8000-000000000010',
  '38930000-0000-4000-8000-000000000050'), 'invalid_input');
select pg_temp.expect_refusal('an unknown channel',
  format('select public.record_work_charging_basis(%L, %L, ''job'', %L, 0, gen_random_uuid(), ''festpreis'',
    ''Erika Musterfrau'', ''2026-07-15'', ''fax'', '''', 100, ''Spülkasten'', null, null)',
  '38930000-0000-4000-8000-000000000002', '38930000-0000-4000-8000-000000000010',
  '38930000-0000-4000-8000-000000000050'), 'invalid_input');
select pg_temp.expect_refusal('nach Aufwand without a snapshot',
  format('select pg_temp.record(%L, ''job'', %L, 0, ''nach_aufwand'', null)',
  '38930000-0000-4000-8000-000000000002', '38930000-0000-4000-8000-000000000050'), 'invalid_input');
select pg_temp.expect_refusal('nach Aufwand with a negative rate',
  format('select pg_temp.record(%L, ''job'', %L, 0, ''nach_aufwand'', %L)',
  '38930000-0000-4000-8000-000000000002', '38930000-0000-4000-8000-000000000050',
  jsonb_set(pg_temp.pricing_of(public.get_work_charging_inputs('38930000-0000-4000-8000-000000000010', 'job',
    '38930000-0000-4000-8000-000000000050', '2026-07-15')), '{rates,0,priceCents}', '-1')), 'invalid_input');
-- A snapshot of another day, without the condition or with a rate left out is not the day's.
select pg_temp.expect_refusal('a snapshot of another day',
  format('select pg_temp.record(%L, ''job'', %L, 0, ''nach_aufwand'', %L)',
  '38930000-0000-4000-8000-000000000002', '38930000-0000-4000-8000-000000000050',
  pg_temp.pricing_of(public.get_work_charging_inputs('38930000-0000-4000-8000-000000000010', 'job',
    '38930000-0000-4000-8000-000000000050', '2026-02-01'))), 'prices_changed');
select pg_temp.expect_refusal('a snapshot with a rate left out',
  format('select pg_temp.record(%L, ''job'', %L, 0, ''nach_aufwand'', %L)',
  '38930000-0000-4000-8000-000000000002', '38930000-0000-4000-8000-000000000050',
  pg_temp.pricing_of(public.get_work_charging_inputs('38930000-0000-4000-8000-000000000010', 'job',
    '38930000-0000-4000-8000-000000000050', '2026-07-15')) #- '{rates,1}'), 'prices_changed');
-- A Leistung edited between the read and the save keeps its price version, but not its fields.
create temporary table stale_pricing on commit drop as
select pg_temp.pricing_of(public.get_work_charging_inputs('38930000-0000-4000-8000-000000000010', 'job',
  '38930000-0000-4000-8000-000000000050', '2026-07-15')) as pricing;
grant select on stale_pricing to service_role;
reset role;
update public.leistungen set name = 'Helferstunde Nacht' where id = '38930000-0000-4000-8000-000000000081';
set local role service_role;
select pg_temp.expect_refusal('a snapshot of a Leistung edited since',
  format('select pg_temp.record(%L, ''job'', %L, 0, ''nach_aufwand'', %L)',
  '38930000-0000-4000-8000-000000000002', '38930000-0000-4000-8000-000000000050',
  (select pricing from stale_pricing)), 'prices_changed');
reset role;
update public.leistungen set name = 'Helferstunde' where id = '38930000-0000-4000-8000-000000000081';
set local role service_role;
select pg_temp.expect_refusal('a snapshot without the material discount',
  format('select pg_temp.record(%L, ''job'', %L, 0, ''nach_aufwand'', %L)',
  '38930000-0000-4000-8000-000000000002', '38930000-0000-4000-8000-000000000050',
  jsonb_set(pg_temp.pricing_of(public.get_work_charging_inputs('38930000-0000-4000-8000-000000000010', 'job',
    '38930000-0000-4000-8000-000000000050', '2026-07-15')), '{materialDiscountTenths}', '0')), 'prices_changed');
reset role;
do $$
begin
  if exists (select 1 from public.work_charging_bases basis
    where basis.organization_id in ('38930000-0000-4000-8000-000000000010', '38930000-0000-4000-8000-000000000011'))
  then
    raise exception 'a refused call wrote a version';
  end if;
end;
$$;

-- Version 1 „nach Aufwand“, recorded by Büro, touches the job; a retry under its key answers it.
set local role service_role;
create temporary table recorded (label text primary key, answer jsonb) on commit drop;
grant all on recorded to service_role;
insert into recorded values ('first', pg_temp.record('38930000-0000-4000-8000-000000000002', 'job',
  '38930000-0000-4000-8000-000000000050', 0, 'nach_aufwand',
  pg_temp.pricing_of(public.get_work_charging_inputs('38930000-0000-4000-8000-000000000010', 'job',
    '38930000-0000-4000-8000-000000000050', '2026-07-15')), null, '38930000-0000-4000-8000-0000000000a1'));
do $$
declare
  v_first jsonb := (select answer from recorded where label = 'first');
  v_retry jsonb := pg_temp.record('38930000-0000-4000-8000-000000000002', 'job',
    '38930000-0000-4000-8000-000000000050', 0, 'festpreis', null, null, '38930000-0000-4000-8000-0000000000a1');
begin
  if (v_first ->> 'version')::integer is distinct from 1 or (v_first ->> 'replay')::boolean is distinct from false
    or v_retry ->> 'basisId' is distinct from v_first ->> 'basisId' or (v_retry ->> 'replay')::boolean is distinct from true
  then
    raise exception 'the first version or its retry answered % and %', v_first, v_retry;
  end if;
  if (select count(*) from public.work_charging_bases basis
    where basis.organization_id = '38930000-0000-4000-8000-000000000010') is distinct from 1
  then
    raise exception 'the retry wrote again';
  end if;
end;
$$;
reset role;
do $$
begin
  if (select updated_at from public.jobs where id = '38930000-0000-4000-8000-000000000050') is distinct from now() then
    raise exception 'the record did not touch the job';
  end if;
end;
$$;

-- Replaying an accepted version keeps its stamp after a later root write.
-- Simulate a later transaction without the trigger replacing its stamp with this transaction's now().
set local session_replication_role = replica;
update public.jobs set updated_at = now() + interval '1 second'
where id = '38930000-0000-4000-8000-000000000050';
set local session_replication_role = origin;
set local role service_role;
do $$
declare
  v_retry jsonb := pg_temp.record('38930000-0000-4000-8000-000000000002', 'job',
    '38930000-0000-4000-8000-000000000050', 0, 'festpreis', null, null, '38930000-0000-4000-8000-0000000000a1');
begin
  if v_retry ->> 'updatedAt' is distinct from
    (select answer ->> 'updatedAt' from recorded where label = 'first') then
    raise exception 'a replay must return the accepted writes stamp after a later write';
  end if;
end;
$$;
reset role;

-- A recorded version cannot change or go, also for the server and the database owner.
select pg_temp.expect_refusal('a changed version',
  'update public.work_charging_bases set ordered_by_name = ''Jemand anders''', 'event_ledger_history_immutable');
select pg_temp.expect_refusal('a changed snapshot',
  'update public.work_charging_bases set pricing = jsonb_set(pricing, ''{rates,0,priceCents}'', ''1'')',
  'event_ledger_history_immutable');
select pg_temp.expect_refusal('a deleted version', 'delete from public.work_charging_bases',
  'event_ledger_history_immutable');
set local role service_role;
select pg_temp.expect_refusal('the server''s change', 'update public.work_charging_bases set note = ''''', '42501');
select pg_temp.expect_refusal('the server''s delete', 'delete from public.work_charging_bases', '42501');
reset role;
-- Work holding a charging basis is work with history.
select pg_temp.expect_refusal('the job''s delete',
  'delete from public.jobs where id = ''38930000-0000-4000-8000-000000000050''', 'work_with_history_cannot_be_deleted');

-- The snapshot outlives a later condition and price change: a new version of the conditions and a
-- new Monteurstunde price for the same day change the day's inputs, not the recorded version.
insert into public.client_price_conditions (id, organization_id, client_id, version, valid_from,
  material_discount_tenths, arbeit_discount_tenths, anfahrt_discount_tenths, attempt_key) values
('38930000-0000-4000-8000-000000000071', '38930000-0000-4000-8000-000000000010',
 '38930000-0000-4000-8000-000000000020', 2, '2026-07-01', 200, 0, 0, gen_random_uuid());
insert into public.leistung_price_versions (organization_id, leistung_id, valid_from, sale_price_cents) values
('38930000-0000-4000-8000-000000000010', '38930000-0000-4000-8000-000000000080', '2026-07-01', 8100);
set local role service_role;
do $$
declare
  v_versions jsonb := public.get_work_charging_bases('38930000-0000-4000-8000-000000000010', 'job',
    '38930000-0000-4000-8000-000000000050');
begin
  if jsonb_array_length(v_versions) is distinct from 1
    or v_versions #>> '{0,pricing,condition,id}' is distinct from '38930000-0000-4000-8000-000000000070'
    or (v_versions #>> '{0,pricing,materialDiscountTenths}')::integer is distinct from 100
    or (v_versions #>> '{0,pricing,rates,3,priceCents}')::integer is distinct from 7200
    or (v_versions #>> '{0,pricing,rates,2,priceCents}')::integer is distinct from 9000
    or (v_versions #>> '{0,pricing,rates,0,priceCents}')::integer is distinct from 3900
    or v_versions #>> '{0,orderedByName}' is distinct from 'Erika Musterfrau'
    or v_versions #>> '{0,recordedBy,lastName}' is distinct from 'Mustermann'
  then
    raise exception 'the recorded snapshot changed with the conditions or prices: %', v_versions;
  end if;
end;
$$;

-- Version 2, a Festpreis with a reason, from a form at version 1; the old one stays readable. A
-- snapshot resolved before the new prices is refused, and a form still at version 1 is stale.
select pg_temp.expect_refusal('a change without reason',
  format('select pg_temp.record(%L, ''job'', %L, 1, ''festpreis'', null)',
  '38930000-0000-4000-8000-000000000001', '38930000-0000-4000-8000-000000000050'), 'invalid_input');
select pg_temp.expect_refusal('a snapshot resolved before the price change',
  format('select pg_temp.record(%L, ''job'', %L, 1, ''nach_aufwand'', %L, ''Neue Preise'')',
  '38930000-0000-4000-8000-000000000001', '38930000-0000-4000-8000-000000000050',
  (select answer -> 'pricing' from (select public.get_work_charging_bases('38930000-0000-4000-8000-000000000010',
    'job', '38930000-0000-4000-8000-000000000050') -> 0 as answer) versions)), 'prices_changed');
insert into recorded values ('second', pg_temp.record('38930000-0000-4000-8000-000000000001', 'job',
  '38930000-0000-4000-8000-000000000050', 1, 'festpreis', null, '  Kunde will einen Festpreis  '));
select pg_temp.expect_refusal('a form still at version 1',
  format('select pg_temp.record(%L, ''job'', %L, 1, ''festpreis'', null, ''Doppelt'')',
  '38930000-0000-4000-8000-000000000002', '38930000-0000-4000-8000-000000000050'), 'basis_changed');
do $$
declare
  v_versions jsonb := public.get_work_charging_bases('38930000-0000-4000-8000-000000000010', 'job',
    '38930000-0000-4000-8000-000000000050');
begin
  if jsonb_array_length(v_versions) is distinct from 2
    or (v_versions #>> '{0,version}')::integer is distinct from 2 or v_versions #>> '{0,kind}' is distinct from 'festpreis'
    or (v_versions #>> '{0,fixedPriceCents}')::bigint is distinct from 48000 or v_versions -> 0 -> 'pricing' is distinct from 'null'::jsonb
    or v_versions #>> '{0,reason}' is distinct from 'Kunde will einen Festpreis'
    or v_versions #>> '{0,replacesId}' is distinct from (select answer ->> 'basisId' from recorded where label = 'first')
    or v_versions #>> '{1,id}' is distinct from (select answer ->> 'basisId' from recorded where label = 'first')
    or v_versions #>> '{1,kind}' is distinct from 'nach_aufwand' or v_versions -> 1 -> 'reason' is distinct from 'null'::jsonb
  then
    raise exception 'the second version or the kept first read %', v_versions;
  end if;
end;
$$;

-- A project records its own; a job without customer resolves list prices only.
do $$
declare
  v_answer jsonb := pg_temp.record('38930000-0000-4000-8000-000000000002', 'project',
    '38930000-0000-4000-8000-000000000060', 0, 'festpreis', null);
begin
  if (v_answer ->> 'version')::integer is distinct from 1 or jsonb_array_length(public.get_work_charging_bases(
      '38930000-0000-4000-8000-000000000010', 'project', '38930000-0000-4000-8000-000000000060')) is distinct from 1
    or jsonb_array_length(public.get_work_charging_bases('38930000-0000-4000-8000-000000000010', 'job',
      '38930000-0000-4000-8000-000000000060')) is distinct from 0
  then
    raise exception 'the project''s version read wrong';
  end if;
  v_answer := pg_temp.record('38930000-0000-4000-8000-000000000002', 'job',
    '38930000-0000-4000-8000-000000000051', 0, 'nach_aufwand',
    pg_temp.pricing_of(public.get_work_charging_inputs('38930000-0000-4000-8000-000000000010', 'job',
      '38930000-0000-4000-8000-000000000051', '2026-07-15')));
  if (v_answer ->> 'version')::integer is distinct from 1 then raise exception 'the job without customer was refused'; end if;
end;
$$;
-- Work with an order from an accepted offer has its Auftragsumfang as baseline: the project and
-- its job record none. The order stands in without its offer (the foreign keys are skipped for the
-- one insert); supabase/tests/offer_conversion.sql proves the real conversion.
reset role;
insert into public.projects (id, organization_id, name, project_number, client_id, created_by) values
('38930000-0000-4000-8000-000000000061', '38930000-0000-4000-8000-000000000010', 'Neubau Hofweg',
 'P-61', '38930000-0000-4000-8000-000000000020', '38930000-0000-4000-8000-000000000001');
insert into public.jobs (id, organization_id, project_id, title, job_number, client_id, status, created_by) values
('38930000-0000-4000-8000-000000000052', '38930000-0000-4000-8000-000000000010',
 '38930000-0000-4000-8000-000000000061', 'Rohinstallation', 'B-52', '38930000-0000-4000-8000-000000000020',
 'nicht_bearbeitet', '38930000-0000-4000-8000-000000000001');
set local session_replication_role = replica;
insert into public.orders (organization_id, offer_id, acceptance_id, project_id) values
('38930000-0000-4000-8000-000000000010', gen_random_uuid(), gen_random_uuid(),
 '38930000-0000-4000-8000-000000000061');
set local session_replication_role = origin;
set local role service_role;
select pg_temp.expect_refusal('a project with an order', format('select pg_temp.record(%L, ''project'', %L, 0,
  ''festpreis'', null)', '38930000-0000-4000-8000-000000000002', '38930000-0000-4000-8000-000000000061'),
  'work_has_order');
select pg_temp.expect_refusal('a job of a project with an order', format('select pg_temp.record(%L, ''job'', %L, 0,
  ''festpreis'', null)', '38930000-0000-4000-8000-000000000002', '38930000-0000-4000-8000-000000000052'),
  'work_has_order');

-- Another organization reads none of the versions.
do $$
begin
  if public.get_work_charging_bases('38930000-0000-4000-8000-000000000011', 'job',
      '38930000-0000-4000-8000-000000000050') is distinct from '[]'::jsonb then
    raise exception 'another organization read the job''s versions';
  end if;
end;
$$;
reset role;

-- No signed-in role reads a version or runs a read, the assigned employee included.
create function pg_temp.bases_read_by(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform pg_temp.expect_refusal('version read', 'select count(*) from public.work_charging_bases', '42501');
  perform pg_temp.expect_refusal('versions read',
    format('select public.get_work_charging_bases(%L, ''job'', %L)', '38930000-0000-4000-8000-000000000010',
      '38930000-0000-4000-8000-000000000050'), '42501');
  perform pg_temp.expect_refusal('inputs read',
    format('select public.get_work_charging_inputs(%L, ''job'', %L, ''2026-07-15'')',
      '38930000-0000-4000-8000-000000000010', '38930000-0000-4000-8000-000000000050'), '42501');
  perform pg_temp.expect_refusal('record',
    format('select public.record_work_charging_basis(%L, %L, ''job'', %L, 2, gen_random_uuid(), ''festpreis'',
      ''Erika Musterfrau'', ''2026-07-15'', ''telefon'', '''', 100, ''Text'', null, ''Grund'')', p_user,
      '38930000-0000-4000-8000-000000000010', '38930000-0000-4000-8000-000000000050'), '42501');
  execute 'reset role';
end;
$$;
select pg_temp.bases_read_by('38930000-0000-4000-8000-000000000001');
select pg_temp.bases_read_by('38930000-0000-4000-8000-000000000002');
select pg_temp.bases_read_by('38930000-0000-4000-8000-000000000003');
select pg_temp.bases_read_by('38930000-0000-4000-8000-000000000004');

-- A recorder who left the organization stays named, without their current email.
do $$
declare
  v_recorder jsonb;
begin
  v_recorder := public.get_work_charging_bases('38930000-0000-4000-8000-000000000010', 'job',
    '38930000-0000-4000-8000-000000000050') #> '{1,recordedBy}';
  if v_recorder ->> 'email' is distinct from 'basis-buero@example.test' then
    raise exception 'a member recorder read %', v_recorder;
  end if;
  delete from public.organization_members member
  where member.organization_id = '38930000-0000-4000-8000-000000000010'
    and member.user_id = '38930000-0000-4000-8000-000000000002';
  v_recorder := public.get_work_charging_bases('38930000-0000-4000-8000-000000000010', 'job',
    '38930000-0000-4000-8000-000000000050') #> '{1,recordedBy}';
  if v_recorder ->> 'lastName' is distinct from 'Mustermann' or v_recorder -> 'email' is distinct from 'null'::jsonb then
    raise exception 'a former member recorder read %', v_recorder;
  end if;
end;
$$;

-- The permitted cleanups: a deleted recorder's versions stay with the author nulled, and the
-- organization's deletion takes its versions with it.
delete from auth.users where id = '38930000-0000-4000-8000-000000000002';
do $$
begin
  if (select count(*) from public.work_charging_bases basis
      where basis.organization_id = '38930000-0000-4000-8000-000000000010' and basis.created_by is null)
    is distinct from 3
  then
    raise exception 'the recorder''s deletion did not keep their versions with the author nulled';
  end if;
end;
$$;
delete from public.organizations where id = '38930000-0000-4000-8000-000000000010';
do $$
begin
  if exists (select 1 from public.work_charging_bases basis
    where basis.organization_id = '38930000-0000-4000-8000-000000000010') then
    raise exception 'the organization''s deletion kept its versions';
  end if;
end;
$$;

rollback;
