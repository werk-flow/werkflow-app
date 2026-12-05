-- The Abrechnungsgrundlage records „Skonto für Anzahlung“, frozen with its
-- version; the work's Skonto terms read the newest version's tiers until an
-- order supersedes it; no client role reads any of it
-- (migration 20271020140000_record_skonto_tiers_with_the_charging_basis.sql).
begin;

-- Every later migration must replace the recorder, preserving named calls from older builds.
do $$
declare
  v_count bigint;
  v_signatures text;
begin
  select count(*), string_agg(oid::regprocedure::text, ', ' order by pronargs)
    into v_count, v_signatures from pg_catalog.pg_proc
  where proname = 'record_work_charging_basis' and pronamespace = 'public'::regnamespace;
  if v_count is distinct from 1::bigint then
    raise exception 'record_work_charging_basis must have exactly one public signature, found %: %',
      v_count, v_signatures;
  end if;
end;
$$;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('72800000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'skonto-basis-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('72800000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'skonto-basis-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('72800000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'skonto-basis-employee@example.test', '', now(), '{}',
 '{"first_name":"Lena","last_name":"Monteurin"}', now(), now()),
('72800000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'skonto-basis-outsider@example.test', '', now(), '{}',
 '{"first_name":"Otto","last_name":"Fremd"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('72800000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH', '72800000-0000-4000-8000-000000000001', 'SKBASQL'),
('72800000-0000-4000-8000-000000000011', 'Fremde Haustechnik GmbH', '72800000-0000-4000-8000-000000000004', 'SKBASQO');
insert into public.organization_members (organization_id, user_id, role) values
('72800000-0000-4000-8000-000000000010', '72800000-0000-4000-8000-000000000002', 'buero'),
('72800000-0000-4000-8000-000000000010', '72800000-0000-4000-8000-000000000003', 'employee');

-- 50: assigned to the employee; 51: recorded by the previous build; 52: a job of project 60; 59: another
-- organization's.
insert into public.projects (id, organization_id, name, project_number, created_by) values
('72800000-0000-4000-8000-000000000060', '72800000-0000-4000-8000-000000000010', 'Bad Lindenhof',
 'P-60', '72800000-0000-4000-8000-000000000001');
insert into public.jobs (id, organization_id, project_id, title, job_number, status, created_by) values
('72800000-0000-4000-8000-000000000050', '72800000-0000-4000-8000-000000000010', null, 'Spülkasten',
 'S-50', 'nicht_bearbeitet', '72800000-0000-4000-8000-000000000001'),
('72800000-0000-4000-8000-000000000051', '72800000-0000-4000-8000-000000000010', null, 'Heizkörper',
 'S-51', 'nicht_bearbeitet', '72800000-0000-4000-8000-000000000001'),
('72800000-0000-4000-8000-000000000052', '72800000-0000-4000-8000-000000000010',
 '72800000-0000-4000-8000-000000000060', 'Rohinstallation', 'S-52', 'nicht_bearbeitet',
 '72800000-0000-4000-8000-000000000001'),
('72800000-0000-4000-8000-000000000059', '72800000-0000-4000-8000-000000000011', null, 'Fremd',
 'S-59', 'nicht_bearbeitet', '72800000-0000-4000-8000-000000000004');
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by) values
('72800000-0000-4000-8000-000000000010', '72800000-0000-4000-8000-000000000050',
 '72800000-0000-4000-8000-000000000003', '72800000-0000-4000-8000-000000000001');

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

-- 2 % Skonto at 20 % Anzahlung and 5 % at 50 %; 3 % at 30 %.
create function pg_temp.tiers_a() returns jsonb language sql immutable as $$
  select '[{"prepaymentShareBasisPoints": 2000, "skontoBasisPoints": 200},
    {"prepaymentShareBasisPoints": 5000, "skontoBasisPoints": 500}]'::jsonb;
$$;
create function pg_temp.tiers_b() returns jsonb language sql immutable as $$
  select '[{"prepaymentShareBasisPoints": 3000, "skontoBasisPoints": 300}]'::jsonb;
$$;
grant execute on function pg_temp.tiers_a() to service_role;
grant execute on function pg_temp.tiers_b() to service_role;

-- A Festpreis record as the server makes it, by name, with the tiers.
create function pg_temp.record(
  p_actor uuid, p_work_kind text, p_work uuid, p_expected integer, p_tiers jsonb, p_reason text default null
) returns jsonb language sql as $$
  select public.record_work_charging_basis(p_actor_id => p_actor,
    p_organization_id => '72800000-0000-4000-8000-000000000010', p_work_kind => p_work_kind,
    p_work_id => p_work, p_expected_version => p_expected, p_attempt_key => gen_random_uuid(),
    p_kind => 'festpreis', p_ordered_by_name => 'Erika Musterfrau', p_ordered_on => '2026-07-15',
    p_order_channel => 'telefon', p_note => '', p_fixed_price_cents => 48000,
    p_fixed_price_text => 'Spülkasten tauschen', p_reason => p_reason, p_skonto_tiers => p_tiers);
$$;
grant execute on function pg_temp.record(uuid, text, uuid, integer, jsonb, text) to service_role;

-- The previous build's record: every argument by name except the tiers.
create function pg_temp.record_without_tiers(p_work uuid, p_expected integer, p_reason text default null)
returns jsonb language sql as $$
  select public.record_work_charging_basis(p_actor_id => '72800000-0000-4000-8000-000000000002',
    p_organization_id => '72800000-0000-4000-8000-000000000010', p_work_kind => 'job', p_work_id => p_work,
    p_expected_version => p_expected, p_attempt_key => gen_random_uuid(), p_kind => 'festpreis',
    p_ordered_by_name => 'Erika Musterfrau', p_ordered_on => '2026-07-15', p_order_channel => 'telefon',
    p_note => '', p_fixed_price_cents => 48000, p_fixed_price_text => 'Spülkasten tauschen', p_reason => p_reason);
$$;
grant execute on function pg_temp.record_without_tiers(uuid, integer, text) to service_role;

create function pg_temp.versions(p_kind text, p_work uuid) returns jsonb language sql as $$
  select public.get_work_charging_bases('72800000-0000-4000-8000-000000000010', p_kind, p_work);
$$;
create function pg_temp.terms(p_kind text, p_work uuid,
  p_organization uuid default '72800000-0000-4000-8000-000000000010') returns jsonb language sql as $$
  select public.get_work_skonto_terms(p_organization, p_kind, p_work);
$$;
grant execute on function pg_temp.versions(text, uuid) to service_role;
grant execute on function pg_temp.terms(text, uuid, uuid) to service_role;

-- Grants: no client role runs the new record signature; the old one is gone.
do $$
declare
  v_role text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    if has_function_privilege(v_role, 'public.record_work_charging_basis(uuid, uuid, text, uuid, integer, uuid,
        text, text, date, text, text, bigint, text, jsonb, text, jsonb)', 'EXECUTE')
      or has_column_privilege(v_role, 'public.work_charging_bases', 'skonto_tiers', 'SELECT')
    then
      raise exception '% may record or read a version''s tiers', v_role;
    end if;
  end loop;
  if to_regprocedure('public.record_work_charging_basis(uuid, uuid, text, uuid, integer, uuid, text, text, date,
      text, text, bigint, text, jsonb, text)') is not null then
    raise exception 'the fifteen-argument record_work_charging_basis still exists beside the new one';
  end if;
end;
$$;

set local role service_role;

-- Malformed tiers are refused by the offer's one rule: unordered, a share named twice, a share of 0 %,
-- more than 100 %, a key too many, six tiers, no list.
do $$
declare
  v_tiers jsonb;
begin
  foreach v_tiers in array array[
    '[{"prepaymentShareBasisPoints": 5000, "skontoBasisPoints": 500}, {"prepaymentShareBasisPoints": 2000, "skontoBasisPoints": 200}]',
    '[{"prepaymentShareBasisPoints": 2000, "skontoBasisPoints": 200}, {"prepaymentShareBasisPoints": 2000, "skontoBasisPoints": 300}]',
    '[{"prepaymentShareBasisPoints": 0, "skontoBasisPoints": 200}]',
    '[{"prepaymentShareBasisPoints": 2000, "skontoBasisPoints": 10001}]',
    '[{"prepaymentShareBasisPoints": 2000, "skontoBasisPoints": 200, "chosen": true}]',
    '[{"prepaymentShareBasisPoints": 1000, "skontoBasisPoints": 100}, {"prepaymentShareBasisPoints": 2000, "skontoBasisPoints": 100},
      {"prepaymentShareBasisPoints": 3000, "skontoBasisPoints": 100}, {"prepaymentShareBasisPoints": 4000, "skontoBasisPoints": 100},
      {"prepaymentShareBasisPoints": 5000, "skontoBasisPoints": 100}, {"prepaymentShareBasisPoints": 6000, "skontoBasisPoints": 100}]',
    '{"prepaymentShareBasisPoints": 2000, "skontoBasisPoints": 200}'
  ]::jsonb[] loop
    perform pg_temp.expect_refusal(format('the tiers %s', v_tiers),
      format('select pg_temp.record(%L, ''job'', %L, 0, %L)', '72800000-0000-4000-8000-000000000002',
        '72800000-0000-4000-8000-000000000050', v_tiers), 'invalid_input');
  end loop;
  if exists (select 1 from public.work_charging_bases basis
    where basis.organization_id = '72800000-0000-4000-8000-000000000010') then
    raise exception 'a refused record wrote a version';
  end if;
end;
$$;

-- Version 1 holds A, version 2 holds B, and version 1 still holds A. The work's terms are the newest
-- version's, from the Abrechnungsgrundlage, without an order.
select pg_temp.record('72800000-0000-4000-8000-000000000002', 'job', '72800000-0000-4000-8000-000000000050', 0,
  pg_temp.tiers_a());
do $$
begin
  if pg_temp.versions('job', '72800000-0000-4000-8000-000000000050') #> '{0,skontoTiers}'
      is distinct from pg_temp.tiers_a()
    or pg_temp.terms('job', '72800000-0000-4000-8000-000000000050')
      is distinct from jsonb_build_object('orders', '[]'::jsonb,
        'chargingBasis', jsonb_build_object('tiers', pg_temp.tiers_a()))
  then
    raise exception 'version 1 read %, the work''s terms %', pg_temp.versions('job', '72800000-0000-4000-8000-000000000050'),
      pg_temp.terms('job', '72800000-0000-4000-8000-000000000050');
  end if;
end;
$$;
select pg_temp.record('72800000-0000-4000-8000-000000000001', 'job', '72800000-0000-4000-8000-000000000050', 1,
  pg_temp.tiers_b(), 'Kunde zahlt nur 30 % an');
do $$
declare
  v_versions jsonb := pg_temp.versions('job', '72800000-0000-4000-8000-000000000050');
begin
  if (v_versions #>> '{0,version}')::integer is distinct from 2
    or v_versions #> '{0,skontoTiers}' is distinct from pg_temp.tiers_b()
    or (v_versions #>> '{1,version}')::integer is distinct from 1
    or v_versions #> '{1,skontoTiers}' is distinct from pg_temp.tiers_a()
    or pg_temp.terms('job', '72800000-0000-4000-8000-000000000050') #> '{chargingBasis,tiers}'
      is distinct from pg_temp.tiers_b()
  then
    raise exception 'version 2 did not freeze B beside version 1''s A: %', v_versions;
  end if;
end;
$$;

-- A version's tiers never change: the server holds no update grant, and the ledger guard refuses the
-- database owner.
select pg_temp.expect_refusal('the server''s change of a version''s tiers',
  'update public.work_charging_bases set skonto_tiers = ''[]''::jsonb', '42501');
reset role;
select pg_temp.expect_refusal('the owner''s change of a version''s tiers',
  'update public.work_charging_bases set skonto_tiers = ''[]''::jsonb', 'event_ledger_history_immutable');
set local role service_role;

-- The previous build sends no tiers and shows none: it records work without any, and its change of a
-- version keeps that version's tiers, so an edit it can make never drops an agreed Skonto. Only the
-- current build's empty tiers end them.
select pg_temp.record_without_tiers('72800000-0000-4000-8000-000000000051', 0);
select pg_temp.record_without_tiers('72800000-0000-4000-8000-000000000051', 1, 'Neuer Preis');
select pg_temp.record_without_tiers('72800000-0000-4000-8000-000000000050', 2, 'Preis angepasst');
do $$
declare
  v_versions jsonb := pg_temp.versions('job', '72800000-0000-4000-8000-000000000050');
begin
  if pg_temp.versions('job', '72800000-0000-4000-8000-000000000051') #> '{0,skontoTiers}' is distinct from '[]'::jsonb
    or pg_temp.terms('job', '72800000-0000-4000-8000-000000000051') #> '{chargingBasis,tiers}' is distinct from '[]'::jsonb
    or (v_versions #>> '{0,version}')::integer is distinct from 3
    or v_versions #> '{0,skontoTiers}' is distinct from pg_temp.tiers_b()
    or v_versions #>> '{0,reason}' is distinct from 'Preis angepasst'
  then
    raise exception 'the previous build''s versions read %, %', pg_temp.versions('job', '72800000-0000-4000-8000-000000000051'),
      v_versions;
  end if;
end;
$$;
select pg_temp.record('72800000-0000-4000-8000-000000000002', 'job', '72800000-0000-4000-8000-000000000050', 3,
  '[]'::jsonb, 'Kein Skonto mehr');
select pg_temp.record_without_tiers('72800000-0000-4000-8000-000000000050', 4, 'Preis angepasst');
do $$
begin
  if (pg_temp.versions('job', '72800000-0000-4000-8000-000000000050') #>> '{0,version}')::integer is distinct from 5
    or pg_temp.terms('job', '72800000-0000-4000-8000-000000000050') #> '{chargingBasis,tiers}' is distinct from '[]'::jsonb
  then
    raise exception 'ended tiers came back: %', pg_temp.terms('job', '72800000-0000-4000-8000-000000000050');
  end if;
end;
$$;

-- An order supersedes the Abrechnungsgrundlage: once the project holds one, neither the project nor
-- its job reads the tiers of its versions. The order stands in without its offer (the foreign keys are
-- skipped for the one insert); supabase/tests/offer_skonto_tiers.sql proves an order's own terms.
select pg_temp.record('72800000-0000-4000-8000-000000000002', 'project', '72800000-0000-4000-8000-000000000060',
  0, pg_temp.tiers_a());
select pg_temp.record('72800000-0000-4000-8000-000000000002', 'job', '72800000-0000-4000-8000-000000000052', 0,
  pg_temp.tiers_b());
do $$
begin
  if pg_temp.terms('project', '72800000-0000-4000-8000-000000000060') #> '{chargingBasis,tiers}'
      is distinct from pg_temp.tiers_a()
    or pg_temp.terms('job', '72800000-0000-4000-8000-000000000052') #> '{chargingBasis,tiers}'
      is distinct from pg_temp.tiers_b()
  then
    raise exception 'the project and its job read % and %', pg_temp.terms('project', '72800000-0000-4000-8000-000000000060'),
      pg_temp.terms('job', '72800000-0000-4000-8000-000000000052');
  end if;
end;
$$;
reset role;
set local session_replication_role = replica;
insert into public.orders (organization_id, offer_id, acceptance_id, project_id) values
('72800000-0000-4000-8000-000000000010', gen_random_uuid(), gen_random_uuid(),
 '72800000-0000-4000-8000-000000000060');
set local session_replication_role = origin;
set local role service_role;
do $$
begin
  if pg_temp.terms('project', '72800000-0000-4000-8000-000000000060') -> 'chargingBasis' is distinct from 'null'::jsonb
    or pg_temp.terms('job', '72800000-0000-4000-8000-000000000052') -> 'chargingBasis' is distinct from 'null'::jsonb
    or jsonb_array_length(pg_temp.versions('job', '72800000-0000-4000-8000-000000000052')) is distinct from 1
  then
    raise exception 'a superseded Abrechnungsgrundlage still gives terms: %, %',
      pg_temp.terms('project', '72800000-0000-4000-8000-000000000060'),
      pg_temp.terms('job', '72800000-0000-4000-8000-000000000052');
  end if;
end;
$$;

-- An order is matched by the work's kind: a project that happens to carry a standalone job's id, with
-- an order, neither supersedes that job's Abrechnungsgrundlage nor stops its next version.
reset role;
insert into public.projects (id, organization_id, name, project_number, created_by) values
('72800000-0000-4000-8000-000000000050', '72800000-0000-4000-8000-000000000010', 'Gleiche Kennung',
 'P-50', '72800000-0000-4000-8000-000000000001');
set local session_replication_role = replica;
insert into public.orders (organization_id, offer_id, acceptance_id, project_id) values
('72800000-0000-4000-8000-000000000010', gen_random_uuid(), gen_random_uuid(),
 '72800000-0000-4000-8000-000000000050');
set local session_replication_role = origin;
set local role service_role;
do $$
begin
  if pg_temp.terms('job', '72800000-0000-4000-8000-000000000050') -> 'chargingBasis' is distinct from
    jsonb_build_object('tiers', '[]'::jsonb) then
    raise exception 'a project''s order with the job''s id superseded the job: %',
      pg_temp.terms('job', '72800000-0000-4000-8000-000000000050');
  end if;
end;
$$;
select pg_temp.record('72800000-0000-4000-8000-000000000002', 'job', '72800000-0000-4000-8000-000000000050', 5,
  pg_temp.tiers_a(), 'Skonto wieder vereinbart');

-- Another organization reads no version and no terms of this one's work, and its admin records none.
do $$
begin
  if public.get_work_charging_bases('72800000-0000-4000-8000-000000000011', 'job',
      '72800000-0000-4000-8000-000000000050') is distinct from '[]'::jsonb
    or pg_temp.terms('job', '72800000-0000-4000-8000-000000000050', '72800000-0000-4000-8000-000000000011') is not null
    or pg_temp.terms('job', '72800000-0000-4000-8000-000000000059') is not null
  then
    raise exception 'another organization''s work or reader crossed the boundary';
  end if;
end;
$$;
select pg_temp.expect_refusal('the outsider''s record', format('select public.record_work_charging_basis(
    p_actor_id => %L, p_organization_id => %L, p_work_kind => ''job'', p_work_id => %L, p_expected_version => 4,
    p_attempt_key => gen_random_uuid(), p_kind => ''festpreis'', p_ordered_by_name => ''Otto Fremd'',
    p_ordered_on => ''2026-07-15'', p_order_channel => ''telefon'', p_note => '''', p_fixed_price_cents => 1,
    p_fixed_price_text => ''Fremd'', p_reason => ''Fremd'', p_skonto_tiers => ''[]''::jsonb)',
  '72800000-0000-4000-8000-000000000004', '72800000-0000-4000-8000-000000000010',
  '72800000-0000-4000-8000-000000000050'), 'not_authorized');
reset role;

-- No signed-in role reads a version's tiers or the work's terms, or records tiers: the assigned
-- employee, the office and another organization's admin alike.
create function pg_temp.tiers_read_by(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform pg_temp.expect_refusal('tiers read', 'select skonto_tiers from public.work_charging_bases', '42501');
  perform pg_temp.expect_refusal('versions read',
    format('select public.get_work_charging_bases(%L, ''job'', %L)', '72800000-0000-4000-8000-000000000010',
      '72800000-0000-4000-8000-000000000050'), '42501');
  perform pg_temp.expect_refusal('terms read',
    format('select public.get_work_skonto_terms(%L, ''job'', %L)', '72800000-0000-4000-8000-000000000010',
      '72800000-0000-4000-8000-000000000050'), '42501');
  perform pg_temp.expect_refusal('record',
    format('select public.record_work_charging_basis(%L, %L, ''job'', %L, 4, gen_random_uuid(), ''festpreis'',
      ''Erika Musterfrau'', ''2026-07-15'', ''telefon'', '''', 100, ''Text'', null, ''Grund'', ''[]''::jsonb)',
      p_user, '72800000-0000-4000-8000-000000000010', '72800000-0000-4000-8000-000000000050'), '42501');
  execute 'reset role';
end;
$$;
select pg_temp.tiers_read_by('72800000-0000-4000-8000-000000000001');
select pg_temp.tiers_read_by('72800000-0000-4000-8000-000000000002');
select pg_temp.tiers_read_by('72800000-0000-4000-8000-000000000003');
select pg_temp.tiers_read_by('72800000-0000-4000-8000-000000000004');

rollback;
