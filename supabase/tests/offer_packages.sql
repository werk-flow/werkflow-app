-- Leistungspakete: every save is a version that never changes, an offer
-- Position keeps the version it was inserted from through every later save,
-- and no client role and no other organization reads a Paket
-- (migration 20271003130000_fill_an_offer_from_leistungspakete.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('38870000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'package-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('38870000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'package-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('38870000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'package-employee@example.test', '', now(), '{}',
 '{"first_name":"Lena","last_name":"Monteurin"}', now(), now()),
('38870000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'package-outsider@example.test', '', now(), '{}',
 '{"first_name":"Otto","last_name":"Fremd"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('38870000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH', '38870000-0000-4000-8000-000000000001', 'PAKSQL'),
('38870000-0000-4000-8000-000000000011', 'Fremde Haustechnik GmbH', '38870000-0000-4000-8000-000000000004', 'PAKSQO');
insert into public.organization_members (organization_id, user_id, role) values
('38870000-0000-4000-8000-000000000010', '38870000-0000-4000-8000-000000000002', 'buero'),
('38870000-0000-4000-8000-000000000010', '38870000-0000-4000-8000-000000000003', 'employee');

insert into public.clients (id, organization_id, name, client_type, address) values
('38870000-0000-4000-8000-000000000020', '38870000-0000-4000-8000-000000000010',
 'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin');
-- 40: the organization's article, 49: another organization's.
insert into public.inventory_items (id, organization_id, name, item_type, unit, internal_sku, is_active) values
('38870000-0000-4000-8000-000000000040', '38870000-0000-4000-8000-000000000010', 'Dichtungssatz Brenner',
 'material', 'piece', 'DS-1', true),
('38870000-0000-4000-8000-000000000049', '38870000-0000-4000-8000-000000000011', 'Fremder Artikel',
 'material', 'piece', 'FA-1', true);
-- 80: the organization's Leistung, 89: another organization's.
insert into public.leistungen (id, organization_id, leistung_number, name, kind, unit, tax_rate_basis_points) values
('38870000-0000-4000-8000-000000000080', '38870000-0000-4000-8000-000000000010', 'L-7', 'Monteurstunde',
 'arbeit', 'hour', 1900),
('38870000-0000-4000-8000-000000000089', '38870000-0000-4000-8000-000000000011', 'L-1', 'Fremde Stunde',
 'arbeit', 'hour', 1900);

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

-- Grants: no client role reads or writes a Paket, a version or a line, or runs a Paket function; the
-- server never rewrites a version or a line.
do $$
declare
  v_role text;
  v_table text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    foreach v_table in array array['public.offer_packages', 'public.offer_package_versions',
        'public.offer_package_lines'] loop
      if has_table_privilege(v_role, v_table, 'SELECT') or has_table_privilege(v_role, v_table, 'INSERT')
        or has_table_privilege(v_role, v_table, 'UPDATE') or has_table_privilege(v_role, v_table, 'DELETE') then
        raise exception '% holds a privilege on %', v_role, v_table;
      end if;
    end loop;
    if has_function_privilege(v_role, 'public.save_offer_package(uuid,uuid,uuid,integer,uuid,text,jsonb)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.list_offer_package_page(uuid,text,text,integer,integer)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.search_offer_package_options(uuid,text,integer)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.get_offer_package(uuid,uuid)', 'EXECUTE')
      or has_function_privilege(v_role, 'app_private.offer_package_lines_json(uuid,uuid)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.save_offer_content(uuid,uuid,uuid,integer,uuid,jsonb,jsonb)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.get_offer_with_costs(uuid,uuid)', 'EXECUTE') then
      raise exception '% can execute a Paket function', v_role;
    end if;
  end loop;
  if has_table_privilege('service_role', 'public.offer_package_versions', 'UPDATE')
    or has_table_privilege('service_role', 'public.offer_package_versions', 'DELETE')
    or has_table_privilege('service_role', 'public.offer_package_lines', 'UPDATE')
    or has_table_privilege('service_role', 'public.offer_package_lines', 'DELETE')
    or has_table_privilege('service_role', 'public.offer_packages', 'DELETE') then
    raise exception 'service_role can rewrite or delete a Paket version';
  end if;
  if exists (select 1 from pg_class
      where oid in ('public.offer_packages'::regclass, 'public.offer_package_versions'::regclass,
        'public.offer_package_lines'::regclass)
        and not relrowsecurity) then
    raise exception 'a Paket table runs without RLS';
  end if;
end;
$$;

set local role service_role;
create function pg_temp.lines(p_hours text, p_price integer) returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('kind', 'leistung', 'leistungId', '38870000-0000-4000-8000-000000000080', 'quantity', p_hours),
    jsonb_build_object('kind', 'article', 'articleId', '38870000-0000-4000-8000-000000000040', 'quantity', '1'),
    jsonb_build_object('kind', 'free', 'name', 'Wartungspauschale', 'description', 'Brenner reinigen',
      'unit', 'flat_rate', 'quantity', '1', 'unitPriceCents', p_price, 'taxRateBasisPoints', 1900));
$$;
create function pg_temp.save(p_actor uuid, p_package uuid, p_expected integer, p_key uuid, p_lines jsonb)
returns jsonb language sql as $$
  select public.save_offer_package(p_actor, '38870000-0000-4000-8000-000000000010', p_package, p_expected, p_key,
    'Heizungswartung Gas-Brennwert', p_lines);
$$;

-- Büro creates a Paket, a repeat under the same key answers it, and a second save is version 2.
do $$
declare
  v_first jsonb;
  v_repeat jsonb;
  v_second jsonb;
  v_package uuid;
begin
  v_first := pg_temp.save('38870000-0000-4000-8000-000000000002', null, 0,
    '38870000-0000-4000-8000-000000000101', pg_temp.lines('0.5', 8900));
  v_repeat := pg_temp.save('38870000-0000-4000-8000-000000000002', null, 0,
    '38870000-0000-4000-8000-000000000101', pg_temp.lines('0.5', 8900));
  if v_repeat is distinct from v_first or v_first ->> 'version' is distinct from '1' then
    raise exception 'a repeated first save answered % instead of %', v_repeat, v_first;
  end if;
  v_package := (v_first ->> 'packageId')::uuid;
  if (select count(*) from public.offer_packages package
      where package.organization_id = '38870000-0000-4000-8000-000000000010') <> 1 then
    raise exception 'a repeated first save created a second Paket';
  end if;
  v_second := pg_temp.save('38870000-0000-4000-8000-000000000002', v_package, 1,
    '38870000-0000-4000-8000-000000000102', pg_temp.lines('1.250', 9900));
  if v_second ->> 'version' is distinct from '2' then
    raise exception 'the second save answered %', v_second;
  end if;
  if (select count(*) from public.offer_package_lines line
      join public.offer_package_versions version on version.id = line.version_id
      where version.offer_package_id = v_package and version.organization_id = '38870000-0000-4000-8000-000000000010') <> 6 then
    raise exception 'the first version''s lines did not stay beside the second''s';
  end if;
  if (select line.quantity from public.offer_package_lines line
      join public.offer_package_versions version on version.id = line.version_id
      where version.offer_package_id = v_package and version.version = 1 and line.position = 1
        and version.organization_id = '38870000-0000-4000-8000-000000000010') is distinct from 0.5 then
    raise exception 'the first version''s hours changed with the second save';
  end if;
end;
$$;

create temp table ids on commit drop as
select package.id as package,
  (select version.id from public.offer_package_versions version
    where version.offer_package_id = package.id and version.version = 1
      and version.organization_id = '38870000-0000-4000-8000-000000000010') as first_version
from public.offer_packages package where package.organization_id = '38870000-0000-4000-8000-000000000010';
grant select on ids to service_role;

-- A stale form, an archived Paket, foreign entries, a foreign Paket, an employee and bad lines are refused.
select pg_temp.expect_refusal('a save against an older version',
  format($sql$select pg_temp.save('38870000-0000-4000-8000-000000000002', %L, 1, gen_random_uuid(),
    pg_temp.lines('1', 100))$sql$, (select package from ids)), 'package_changed');
select pg_temp.expect_refusal('an article of another organization',
  $sql$select pg_temp.save('38870000-0000-4000-8000-000000000002', null, 0, gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('kind', 'article', 'articleId', '38870000-0000-4000-8000-000000000049',
      'quantity', '1')))$sql$, 'article_not_found');
select pg_temp.expect_refusal('a Leistung of another organization',
  $sql$select pg_temp.save('38870000-0000-4000-8000-000000000002', null, 0, gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('kind', 'leistung', 'leistungId', '38870000-0000-4000-8000-000000000089',
      'quantity', '1')))$sql$, 'leistung_not_found');
select pg_temp.expect_refusal('a Paket of this organization saved for another',
  format($sql$select public.save_offer_package('38870000-0000-4000-8000-000000000004',
    '38870000-0000-4000-8000-000000000011', %L, 2, gen_random_uuid(), 'Fremd', pg_temp.lines('1', 100))$sql$,
    (select package from ids)), 'package_not_found');
select pg_temp.expect_refusal('an employee''s save',
  $sql$select pg_temp.save('38870000-0000-4000-8000-000000000003', null, 0, gen_random_uuid(),
    pg_temp.lines('1', 100))$sql$, 'not_authorized');
select pg_temp.expect_refusal('a quantity with four decimals',
  $sql$select pg_temp.save('38870000-0000-4000-8000-000000000002', null, 0, gen_random_uuid(),
    pg_temp.lines('0.1234', 100))$sql$, 'invalid_input');
select pg_temp.expect_refusal('a Paket without a line',
  $sql$select pg_temp.save('38870000-0000-4000-8000-000000000002', null, 0, gen_random_uuid(), '[]')$sql$,
  'invalid_input');
savepoint vat_refusal;
do $$
declare
  v_key uuid := gen_random_uuid();
  v_before bigint := (select count(*) from public.offer_packages
    where organization_id = '38870000-0000-4000-8000-000000000010');
begin
  perform pg_temp.expect_refusal('a free line at an unknown tax rate',
    format($sql$select pg_temp.save('38870000-0000-4000-8000-000000000002', null, 0, %L,
      jsonb_build_array(jsonb_build_object('kind', 'free', 'name', 'X', 'description', '', 'unit', 'piece',
        'quantity', '1', 'unitPriceCents', 100, 'taxRateBasisPoints', 1600)))$sql$, v_key), '23514');
  if (select count(*) from public.offer_packages
      where organization_id = '38870000-0000-4000-8000-000000000010') is distinct from v_before
    or exists (select 1 from public.offer_package_versions
      where organization_id = '38870000-0000-4000-8000-000000000010' and attempt_key = v_key) then
    raise exception 'a late VAT refusal left a package or version';
  end if;
  perform pg_temp.save('38870000-0000-4000-8000-000000000002', null, 0, v_key, pg_temp.lines('1', 100));
  if (select count(*) from public.offer_packages
      where organization_id = '38870000-0000-4000-8000-000000000010') is distinct from v_before + 1
    or (select count(*) from public.offer_package_versions
      where organization_id = '38870000-0000-4000-8000-000000000010' and attempt_key = v_key) is distinct from 1::bigint then
    raise exception 'a valid retry after a VAT refusal did not create exactly one package';
  end if;
end;
$$;
rollback to savepoint vat_refusal;

-- A version and its lines never change and are never deleted; a Paket is archived, never deleted.
select pg_temp.expect_refusal('a line appended to a saved version',
  format($sql$insert into public.offer_package_lines (organization_id, version_id, position, kind, leistung_id, quantity)
    values ('38870000-0000-4000-8000-000000000010', %L, 4, 'leistung', '38870000-0000-4000-8000-000000000080', 1)$sql$,
    (select first_version from ids)), 'offer_package_version_is_immutable');
select pg_temp.expect_refusal('an update of a version''s line',
  format($sql$update public.offer_package_lines set quantity = 9 where version_id = %L
    and organization_id = '38870000-0000-4000-8000-000000000010'$sql$, (select first_version from ids)), '42501');
reset role;
select pg_temp.expect_refusal('an update of a version''s line past the grants',
  format($sql$update public.offer_package_lines set quantity = 9 where version_id = %L
    and organization_id = '38870000-0000-4000-8000-000000000010'$sql$, (select first_version from ids)),
  'offer_package_version_is_immutable');
select pg_temp.expect_refusal('a deleted version',
  format($sql$delete from public.offer_package_versions where id = %L
    and organization_id = '38870000-0000-4000-8000-000000000010'$sql$, (select first_version from ids)),
  'offer_package_version_is_immutable');
select pg_temp.expect_refusal('a deleted Paket',
  format($sql$delete from public.offer_packages where id = %L
    and organization_id = '38870000-0000-4000-8000-000000000010'$sql$, (select package from ids)),
  'offer_package_is_archived_not_deleted');
set local role service_role;

-- The list and the insert read the newest version with each entry's number and name; another
-- organization reads nothing.
do $$
declare
  v_package jsonb := public.get_offer_package('38870000-0000-4000-8000-000000000010', (select package from ids));
  v_page jsonb := public.list_offer_package_page('38870000-0000-4000-8000-000000000010', 'aktiv', 'wartung', 1, 25);
begin
  if v_package ->> 'version' is distinct from '2'
    or v_package #>> '{lines,0,quantity}' is distinct from '1.250'
    or v_package #>> '{lines,0,number}' is distinct from 'L-7'
    or v_package #>> '{lines,1,name}' is distinct from 'Dichtungssatz Brenner'
    or v_package #>> '{lines,2,unitPriceCents}' is distinct from '9900'
    or v_package #>> '{lines,1,archived}' is distinct from 'false' then
    raise exception 'the Paket read answered %', v_package;
  end if;
  if v_page ->> 'total' is distinct from '1' or v_page #>> '{rows,0,lines,2,name}' is distinct from 'Wartungspauschale' then
    raise exception 'the Paket page answered %', v_page;
  end if;
  if public.get_offer_package('38870000-0000-4000-8000-000000000011', (select package from ids)) is not null
    or public.list_offer_package_page('38870000-0000-4000-8000-000000000011') ->> 'total' is distinct from '0'
    or public.search_offer_package_options('38870000-0000-4000-8000-000000000011') -> 'options'
      is distinct from '[]'::jsonb then
    raise exception 'another organization read the Paket';
  end if;
end;
$$;

-- An archived article says so in the Paket; an archived Paket leaves the picker and takes a new version.
update public.inventory_items set is_active = false
where id = '38870000-0000-4000-8000-000000000040' and organization_id = '38870000-0000-4000-8000-000000000010';
update public.offer_packages set archived_at = now()
where id = (select package from ids) and organization_id = '38870000-0000-4000-8000-000000000010';
do $$
begin
  if public.get_offer_package('38870000-0000-4000-8000-000000000010', (select package from ids))
      #>> '{lines,1,archived}' is distinct from 'true' then
    raise exception 'an archived article reads as active in its Paket';
  end if;
  if public.search_offer_package_options('38870000-0000-4000-8000-000000000010') -> 'options'
      is distinct from '[]'::jsonb then
    raise exception 'an archived Paket stays in the picker';
  end if;
end;
$$;

-- An offer Position keeps the version it was inserted from through the save, and a version of
-- another organization or on a text line is refused.
select public.create_offer('38870000-0000-4000-8000-000000000002', '38870000-0000-4000-8000-000000000010',
  '38870000-0000-4000-8000-000000000201', 'Wartung Lindenhof', '38870000-0000-4000-8000-000000000020',
  null, null, null, null);
create function pg_temp.content(p_version jsonb, p_kind text) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('title', 'Wartung', 'netCents', 4450, 'positions', jsonb_build_array(
    jsonb_build_object('kind', p_kind, 'name', 'Monteurstunde', 'description', '', 'quantity', '0.5', 'unit', 'hour',
      'unitLabel', 'Std', 'unitPriceCents', 8900, 'priceQuantity', 1, 'taxRateBasisPoints', 1900,
      'amountCents', 4450, 'source', jsonb_build_object('kind', 'leistung',
        'id', '38870000-0000-4000-8000-000000000080'),
      'priceSource', jsonb_build_object('kind', 'manuell'), 'packageSource', p_version))));
$$;
create function pg_temp.save_content(p_sections jsonb) returns jsonb language sql as $$
  select public.save_offer_content('38870000-0000-4000-8000-000000000002', '38870000-0000-4000-8000-000000000010',
    (select id from public.offers where organization_id = '38870000-0000-4000-8000-000000000010'),
    (select content_version from public.offers where organization_id = '38870000-0000-4000-8000-000000000010'),
    gen_random_uuid(), p_sections, '{"netCents": 4450, "taxCents": 846, "grossCents": 5296, "packages": true}');
$$;
select public.save_offer_package('38870000-0000-4000-8000-000000000004', '38870000-0000-4000-8000-000000000011',
  null, 0, '38870000-0000-4000-8000-000000000109', 'Fremdes Paket', jsonb_build_array(jsonb_build_object(
    'kind', 'article', 'articleId', '38870000-0000-4000-8000-000000000049', 'quantity', '1')));
select pg_temp.expect_refusal('a Paket version of another organization',
  $sql$select pg_temp.save_content(pg_temp.content(jsonb_build_object('versionId', (select version.id
    from public.offer_package_versions version
    where version.organization_id = '38870000-0000-4000-8000-000000000011'
      and version.attempt_key = '38870000-0000-4000-8000-000000000109')), 'free'))$sql$,
  'package_not_found');
select pg_temp.expect_refusal('a Paket version on a text line',
  $sql$select pg_temp.save_content(pg_temp.content(jsonb_build_object('versionId',
    (select first_version from ids)), 'text'))$sql$, 'invalid_input');
select pg_temp.save_content(pg_temp.content(jsonb_build_object('versionId', (select first_version from ids)), 'free'));

do $$
declare
  v_read jsonb := public.get_offer_with_costs('38870000-0000-4000-8000-000000000010',
    (select id from public.offers where organization_id = '38870000-0000-4000-8000-000000000010'));
begin
  if v_read #>> '{packageSources,0,0,versionId}' is distinct from (select first_version::text from ids)
    or v_read #>> '{packageSources,0,0,version}' is distinct from '1'
    or v_read #>> '{packageSources,0,0,name}' is distinct from 'Heizungswartung Gas-Brennwert' then
    raise exception 'the saved Position read its Paket as %', v_read -> 'packageSources';
  end if;
  if v_read #>> '{offer,sections,0,positions,0,quantity}' is distinct from '0.500'
    or v_read #>> '{offer,sections,0,positions,0,unitPriceCents}' is distinct from '8900' then
    raise exception 'the Position did not keep its own values';
  end if;
  perform public.save_offer_content('38870000-0000-4000-8000-000000000002',
    '38870000-0000-4000-8000-000000000010',
    (select id from public.offers where organization_id = '38870000-0000-4000-8000-000000000010'),
    (v_read #>> '{offer,contentVersion}')::integer, gen_random_uuid(),
    jsonb_set(jsonb_set(jsonb_set(pg_temp.content(v_read #> '{packageSources,0,0}', 'free'),
      '{0,positions,0,quantity}', '"1"'), '{0,positions,0,amountCents}', '8900'), '{0,netCents}', '8900'),
    '{"netCents": 8900, "taxCents": 1691, "grossCents": 10591, "packages": true}');
  v_read := public.get_offer_with_costs('38870000-0000-4000-8000-000000000010',
    (select id from public.offers where organization_id = '38870000-0000-4000-8000-000000000010'));
  if v_read #>> '{offer,sections,0,positions,0,quantity}' is distinct from '1.000'
    or v_read #>> '{packageSources,0,0,versionId}' is distinct from (select first_version::text from ids) then
    raise exception 'a second offer save lost its changed quantity or original package version';
  end if;
  -- get_offer, which a document reads, names no Paket.
  if public.get_offer('38870000-0000-4000-8000-000000000010',
      (select id from public.offers where organization_id = '38870000-0000-4000-8000-000000000010'))::text
      like '%packageSource%' then
    raise exception 'the document read carries the Paket';
  end if;
end;
$$;

-- A caller older than Pakete would drop the reference: its save of this offer is refused.
select pg_temp.expect_refusal('an older caller''s save of an offer holding a Paket Position',
  $sql$select public.save_offer_content('38870000-0000-4000-8000-000000000002', '38870000-0000-4000-8000-000000000010',
    (select id from public.offers where organization_id = '38870000-0000-4000-8000-000000000010'),
    (select content_version from public.offers where organization_id = '38870000-0000-4000-8000-000000000010'),
    gen_random_uuid(), pg_temp.content(null, 'free'),
    '{"netCents": 4450, "taxCents": 846, "grossCents": 5296, "positionTypes": true, "adjustments": true}')$sql$,
  'offer_not_editable');

-- A Paket saved after the insert, archived as it is, leaves the offer's Position as it was.
select pg_temp.save('38870000-0000-4000-8000-000000000002', (select package from ids), 2, gen_random_uuid(),
  pg_temp.lines('3', 1));
do $$
begin
  if (select line.quantity from public.offer_positions line
      where line.organization_id = '38870000-0000-4000-8000-000000000010'
        and line.package_version_id = (select first_version from ids)) is distinct from 1 then
    raise exception 'a later Paket save changed the offer''s Position';
  end if;
end;
$$;

-- No signed-in role reads a Paket row, not even the organization's admin.
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"38870000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select pg_temp.expect_refusal('an admin''s Data API read of a Paket',
  'select count(*) from public.offer_packages', '42501');
select pg_temp.expect_refusal('an admin''s Data API read of a Paket line',
  'select count(*) from public.offer_package_lines', '42501');

-- Deleting an organization removes its Pakete with their versions and lines, also a version an
-- offer Position names (legitimate teardown).
reset role;
delete from public.organizations where id = '38870000-0000-4000-8000-000000000010';
do $$
begin
  if exists (select 1 from public.offer_packages where organization_id = '38870000-0000-4000-8000-000000000010')
    or exists (select 1 from public.offer_package_versions
      where organization_id = '38870000-0000-4000-8000-000000000010')
    or exists (select 1 from public.offer_package_lines
      where organization_id = '38870000-0000-4000-8000-000000000010') then
    raise exception 'organization cascade left Paket rows';
  end if;
end;
$$;

rollback;
