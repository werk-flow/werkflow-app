-- Opening a wholesaler's shop, and logins without a password
-- (werk-flow/werkflow-planning#904, migration 20271204110007_open_wholesaler_shops_through_ids.sql):
-- save_wholesaler_connection keeps no password where the server says the
-- wholesaler needs none, clears one stored before, and asks for one where it
-- needs one; the password columns are set or empty together. open_ids_basket
-- writes an offen row only for Admin or Büro, for the wholesaler's connection
-- and its supplier, and for a job, project or Lager of the organization that is
-- neither cancelled nor inactive; receive_ids_basket then claims that row.
-- Client roles run neither function. Made-up organizations and wholesalers;
-- the ciphertexts are placeholders.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('c20b0000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'shop-admin@example.test', '', now(), '{}', '{}', now(), now()),
('c20b0000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'shop-buero@example.test', '', now(), '{}', '{}', now(), now()),
('c20b0000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'shop-employee@example.test', '', now(), '{}', '{}', now(), now()),
('c20b0000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'shop-outsider@example.test', '', now(), '{}', '{}', now(), now());

-- 10 is ours, 11 the foreign organization, whose Admin is the outsider.
insert into public.organizations (id, name, admin_id, unique_code) values
('c20b0000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH',
 'c20b0000-0000-4000-8000-000000000001', 'IDSSHP01'),
('c20b0000-0000-4000-8000-000000000011', 'Fremde Haustechnik',
 'c20b0000-0000-4000-8000-000000000004', 'IDSSHP02');
insert into public.organization_members (organization_id, user_id, role) values
('c20b0000-0000-4000-8000-000000000010', 'c20b0000-0000-4000-8000-000000000002', 'buero'),
('c20b0000-0000-4000-8000-000000000010', 'c20b0000-0000-4000-8000-000000000003', 'employee');

insert into public.inventory_suppliers (id, organization_id, name) values
('c20b0000-0000-4000-8000-000000000030', 'c20b0000-0000-4000-8000-000000000010', 'Großhandel Nordrohr'),
('c20b0000-0000-4000-8000-000000000031', 'c20b0000-0000-4000-8000-000000000010', 'Großhandel Westrohr'),
('c20b0000-0000-4000-8000-000000000032', 'c20b0000-0000-4000-8000-000000000011', 'Großhandel Nordrohr'),
('c20b0000-0000-4000-8000-000000000033', 'c20b0000-0000-4000-8000-000000000011', 'Großhandel Westrohr');
-- The foreign organization's Westrohr login, with a password: no read or write here may reach it.
insert into public.inventory_supplier_connections (
  organization_id, wholesaler_key, supplier_id, user_name,
  password_ciphertext, password_key_version, password_set_at, password_set_by
) values (
  'c20b0000-0000-4000-8000-000000000011', 'westrohr', 'c20b0000-0000-4000-8000-000000000033', 'fremd',
  'ZnJlbWQ=', 1, now(), 'c20b0000-0000-4000-8000-000000000004'
);
insert into public.inventory_locations (id, organization_id, name, location_type, is_active) values
('c20b0000-0000-4000-8000-000000000040', 'c20b0000-0000-4000-8000-000000000010', 'Hauptlager', 'storage', true),
('c20b0000-0000-4000-8000-000000000041', 'c20b0000-0000-4000-8000-000000000010', 'Altes Lager', 'storage', false);
-- 50 runs, 51 is cancelled by its override, 52 by its only job; 53 is the foreign organization's.
insert into public.projects (id, organization_id, name, created_by) values
('c20b0000-0000-4000-8000-000000000050', 'c20b0000-0000-4000-8000-000000000010',
 'Bad Lindenweg', 'c20b0000-0000-4000-8000-000000000001'),
('c20b0000-0000-4000-8000-000000000051', 'c20b0000-0000-4000-8000-000000000010',
 'Abgesagtes Bad', 'c20b0000-0000-4000-8000-000000000001'),
('c20b0000-0000-4000-8000-000000000052', 'c20b0000-0000-4000-8000-000000000010',
 'Abgebrochene Heizung', 'c20b0000-0000-4000-8000-000000000001'),
('c20b0000-0000-4000-8000-000000000053', 'c20b0000-0000-4000-8000-000000000011',
 'Fremdes Projekt', 'c20b0000-0000-4000-8000-000000000004');
-- Each fixture write of the execution state passes its guard, which takes the flag per row.
select set_config('app.work_execution_write', 'true', true);
update public.projects set execution_state_override = 'cancelled'
where id = 'c20b0000-0000-4000-8000-000000000051';
-- 60 runs, 61 is cancelled, 62 is the foreign organization's, 63 is project 52's only job.
insert into public.jobs (id, organization_id, title, created_by, project_id) values
('c20b0000-0000-4000-8000-000000000060', 'c20b0000-0000-4000-8000-000000000010',
 'Heizraum Sonnenberg', 'c20b0000-0000-4000-8000-000000000001', null),
('c20b0000-0000-4000-8000-000000000061', 'c20b0000-0000-4000-8000-000000000010',
 'Abgebrochener Auftrag', 'c20b0000-0000-4000-8000-000000000001', null),
('c20b0000-0000-4000-8000-000000000062', 'c20b0000-0000-4000-8000-000000000011',
 'Fremder Auftrag', 'c20b0000-0000-4000-8000-000000000004', null),
('c20b0000-0000-4000-8000-000000000063', 'c20b0000-0000-4000-8000-000000000010',
 'Heizung tauschen', 'c20b0000-0000-4000-8000-000000000001', 'c20b0000-0000-4000-8000-000000000052');
select set_config('app.work_execution_write', 'true', true);
update public.jobs set execution_state = 'cancelled' where id = 'c20b0000-0000-4000-8000-000000000061';
select set_config('app.work_execution_write', 'true', true);
update public.jobs set execution_state = 'cancelled' where id = 'c20b0000-0000-4000-8000-000000000063';

-- The message a statement raises, or null when it succeeds.
create function pg_temp.refusal(statement text) returns text language plpgsql as $$
begin
  execute statement;
  return null;
exception when others then
  return sqlerrm;
end;
$$;

-- A save as the Admin of our organization, with only what each case changes.
create function pg_temp.save(
  wholesaler text, supplier uuid, required boolean, ciphertext text,
  expected_id uuid, expected_revision timestamptz, actor uuid default 'c20b0000-0000-4000-8000-000000000001'
) returns text language sql as $$
  select pg_temp.refusal(format(
    'select public.save_wholesaler_connection(%L, %L, %L, %L, null, %L, null, %L, %L, %L, %L, null, null, %L, %L)',
    'c20b0000-0000-4000-8000-000000000010', actor, wholesaler, supplier, 'sonnenberg', required,
    ciphertext, case when ciphertext is null then null else 1 end, 'keep', expected_id, expected_revision));
$$;

-- One opening by the given actor for one target, with the token hash of the given text.
create function pg_temp.open(
  actor uuid, wholesaler text, supplier uuid, job uuid, project uuid, location uuid, token text,
  organization uuid default 'c20b0000-0000-4000-8000-000000000010'
) returns text language sql as $$
  select pg_temp.refusal(format(
    'select public.open_ids_basket(%L, %L, %L, %L, %L, %L, %L, %L)',
    organization, actor, wholesaler, supplier, job, project, location,
    encode(pg_catalog.sha256(convert_to(token, 'UTF8')), 'hex')));
$$;
grant execute on function pg_temp.refusal(text),
  pg_temp.save(text, uuid, boolean, text, uuid, timestamptz, uuid),
  pg_temp.open(uuid, text, uuid, uuid, uuid, uuid, text, uuid) to service_role;

-- Client roles run neither function; service_role runs both.
do $$
declare
  api_role text;
  v_function text;
begin
  foreach v_function in array array[
    'public.save_wholesaler_connection(uuid, uuid, text, uuid, text, text, text, boolean, text, smallint, text, text, smallint, uuid, timestamptz)',
    'public.open_ids_basket(uuid, uuid, text, uuid, uuid, uuid, uuid, text)'
  ] loop
    foreach api_role in array array['anon', 'authenticated'] loop
      if has_function_privilege(api_role, v_function, 'execute') then
        raise exception '% may execute %', api_role, v_function;
      end if;
    end loop;
    if not has_function_privilege('service_role', v_function, 'execute') then
      raise exception 'service_role may not execute %', v_function;
    end if;
  end loop;
end;
$$;

set local role service_role;
do $$
declare
  v_nord constant uuid := 'c20b0000-0000-4000-8000-000000000030';
  v_west constant uuid := 'c20b0000-0000-4000-8000-000000000031';
  v_row public.inventory_supplier_connections%rowtype;
  v_message text;
begin
  -- A wholesaler that needs no password: a sent one is refused, none is kept.
  v_message := pg_temp.save('westrohr', v_west, false, 'cGFzcw==', null, null);
  if v_message is distinct from 'invalid_input' then
    raise exception 'a password for a wholesaler that needs none must be refused: %', v_message;
  end if;
  v_message := pg_temp.save('westrohr', v_west, false, null, null, null);
  if v_message is not null then raise exception 'a login without a password must save: %', v_message; end if;
  select * into strict v_row from public.inventory_supplier_connections
  where organization_id = 'c20b0000-0000-4000-8000-000000000010' and wholesaler_key = 'westrohr';
  if v_row.password_ciphertext is not null or v_row.password_key_version is not null
    or v_row.password_set_at is not null or v_row.password_set_by is not null then
    raise exception 'a login of a wholesaler that needs no password kept one';
  end if;
  -- Should the wholesaler later need one, the stored login asks for it before anything else changes.
  v_message := pg_temp.save('westrohr', v_west, true, null, v_row.id, v_row.updated_at);
  if v_message is distinct from 'password_required' then
    raise exception 'a stored login without a password must ask for one once it is needed: %', v_message;
  end if;
  v_message := pg_temp.save('westrohr', v_west, true, 'bmV1', v_row.id, v_row.updated_at);
  if v_message is not null then raise exception 'the needed password must save: %', v_message; end if;
  select * into strict v_row from public.inventory_supplier_connections
  where organization_id = 'c20b0000-0000-4000-8000-000000000010' and wholesaler_key = 'westrohr';
  if v_row.password_ciphertext is distinct from 'bmV1' or v_row.password_set_at is null
    or v_row.password_set_by is distinct from 'c20b0000-0000-4000-8000-000000000001' then
    raise exception 'the needed password was not stored with its time and author';
  end if;
  -- And once it needs none again, the stored password is cleared.
  v_message := pg_temp.save('westrohr', v_west, false, null, v_row.id, v_row.updated_at);
  if v_message is not null then raise exception 'a save without need must succeed: %', v_message; end if;
  select * into strict v_row from public.inventory_supplier_connections
  where organization_id = 'c20b0000-0000-4000-8000-000000000010' and wholesaler_key = 'westrohr';
  if v_row.password_ciphertext is not null or v_row.password_set_at is not null then
    raise exception 'a password the wholesaler no longer needs stayed stored';
  end if;

  -- A wholesaler that needs one: a new login without it is refused, with it saved.
  v_message := pg_temp.save('nordrohr', v_nord, true, null, null, null);
  if v_message is distinct from 'password_required' then
    raise exception 'a new login without the needed password must be refused: %', v_message;
  end if;
  v_message := pg_temp.save('nordrohr', v_nord, true, 'cGxhY2Vob2xkZXI=', null, null);
  if v_message is not null then raise exception 'a new login with its password must save: %', v_message; end if;
  -- Büro saves no login.
  v_message := pg_temp.save('nordrohr', v_nord, true, 'eA==', null, null, 'c20b0000-0000-4000-8000-000000000002');
  if v_message is distinct from 'not_authorized' then
    raise exception 'Büro must not save a login: %', v_message;
  end if;
end;
$$;
reset role;

-- The foreign organization's login kept its password through every save above.
do $$
begin
  if not exists (
    select 1 from public.inventory_supplier_connections
    where organization_id = 'c20b0000-0000-4000-8000-000000000011' and wholesaler_key = 'westrohr'
      and password_ciphertext = 'ZnJlbWQ=' and password_set_at is not null
  ) then
    raise exception 'a save reached another organization''s login';
  end if;
end;
$$;

-- The password's ciphertext, key version and time are set or empty together, for every writer.
do $$
begin
  begin
    update public.inventory_supplier_connections set password_key_version = null
    where organization_id = 'c20b0000-0000-4000-8000-000000000010' and wholesaler_key = 'nordrohr';
    raise exception 'a password without its key version was stored';
  exception when check_violation then null;
  end;
  begin
    update public.inventory_supplier_connections set password_set_at = null
    where organization_id = 'c20b0000-0000-4000-8000-000000000010' and wholesaler_key = 'nordrohr';
    raise exception 'a password without its time was stored';
  exception when check_violation then null;
  end;
end;
$$;

set local role service_role;
do $$
declare
  v_admin constant uuid := 'c20b0000-0000-4000-8000-000000000001';
  v_buero constant uuid := 'c20b0000-0000-4000-8000-000000000002';
  v_employee constant uuid := 'c20b0000-0000-4000-8000-000000000003';
  v_outsider constant uuid := 'c20b0000-0000-4000-8000-000000000004';
  v_nord constant uuid := 'c20b0000-0000-4000-8000-000000000030';
  v_west constant uuid := 'c20b0000-0000-4000-8000-000000000031';
  v_foreign_supplier constant uuid := 'c20b0000-0000-4000-8000-000000000032';
  v_job constant uuid := 'c20b0000-0000-4000-8000-000000000060';
  v_message text;
  v_basket public.inventory_ids_baskets%rowtype;
  v_case record;
begin
  -- Büro opens Nordrohr's shop for a job: one offen row, bound to opener, supplier and target.
  v_message := pg_temp.open(v_buero, 'nordrohr', v_nord, v_job, null, null, 'token-buero-job');
  if v_message is not null then raise exception 'Büro must open a shop for a job: %', v_message; end if;
  select * into v_basket from public.inventory_ids_baskets
  where organization_id = 'c20b0000-0000-4000-8000-000000000010'
    and token_hash = encode(pg_catalog.sha256(convert_to('token-buero-job', 'UTF8')), 'hex');
  if v_basket.state is distinct from 'offen' or v_basket.opened_by is distinct from v_buero
    or v_basket.supplier_id is distinct from v_nord or v_basket.job_id is distinct from v_job
    or v_basket.wholesaler_key is distinct from 'nordrohr'
    or v_basket.expires_at is distinct from v_basket.opened_at + interval '45 minutes' then
    raise exception 'the opening row is not bound as opened: %', row_to_json(v_basket);
  end if;
  -- The Admin opens Westrohr's, which keeps no password, for a project and for a Lager.
  if pg_temp.open(v_admin, 'westrohr', v_west, null, 'c20b0000-0000-4000-8000-000000000050', null, 'token-project')
      is not null
    or pg_temp.open(v_admin, 'westrohr', v_west, null, null, 'c20b0000-0000-4000-8000-000000000040', 'token-lager')
      is not null then
    raise exception 'the Admin must open a shop for a project and for a Lager';
  end if;

  -- Each refusal by name, and none writes a row.
  for v_case in
    select * from (values
      ('an employee', v_employee, 'nordrohr', v_nord, v_job, null::uuid, null::uuid, 'not_authorized'),
      ('the foreign Admin', v_outsider, 'nordrohr', v_nord, v_job, null, null, 'not_authorized'),
      ('a wholesaler without a login', v_admin, 'suedrohr', v_nord, v_job, null, null, 'not_connected'),
      ('another supplier than the login''s', v_admin, 'nordrohr', v_west, v_job, null, null, 'supplier_changed'),
      ('a foreign organization''s supplier', v_admin, 'nordrohr', v_foreign_supplier, v_job, null, null,
        'supplier_changed'),
      ('a foreign organization''s job', v_admin, 'nordrohr', v_nord,
        'c20b0000-0000-4000-8000-000000000062'::uuid, null, null, 'job_not_found'),
      ('a cancelled job', v_admin, 'nordrohr', v_nord, 'c20b0000-0000-4000-8000-000000000061'::uuid, null, null,
        'work_cancelled'),
      ('a foreign organization''s project', v_admin, 'nordrohr', v_nord, null,
        'c20b0000-0000-4000-8000-000000000053'::uuid, null, 'project_not_found'),
      ('a project cancelled by its override', v_admin, 'nordrohr', v_nord, null,
        'c20b0000-0000-4000-8000-000000000051'::uuid, null, 'work_cancelled'),
      ('a project whose every job is cancelled', v_admin, 'nordrohr', v_nord, null,
        'c20b0000-0000-4000-8000-000000000052'::uuid, null, 'work_cancelled'),
      ('an inactive Lager', v_admin, 'nordrohr', v_nord, null, null,
        'c20b0000-0000-4000-8000-000000000041'::uuid, 'location_not_found'),
      ('two targets', v_admin, 'nordrohr', v_nord, v_job, 'c20b0000-0000-4000-8000-000000000050'::uuid, null,
        'invalid_input'),
      ('no target', v_admin, 'nordrohr', v_nord, null, null, null, 'invalid_input')
    ) as refused(label, actor, wholesaler, supplier, job, project, location, expected)
  loop
    v_message := pg_temp.open(v_case.actor, v_case.wholesaler, v_case.supplier, v_case.job, v_case.project,
      v_case.location, 'token-refused');
    if v_message is distinct from v_case.expected then
      raise exception 'an opening for % must be refused with %: %', v_case.label, v_case.expected, v_message;
    end if;
  end loop;
  -- Another organization's id in the call names nothing of ours: the outsider's own organization has no login.
  v_message := pg_temp.open(v_outsider, 'nordrohr', v_foreign_supplier, 'c20b0000-0000-4000-8000-000000000062',
    null, null, 'token-foreign', 'c20b0000-0000-4000-8000-000000000011');
  if v_message is distinct from 'not_connected' then
    raise exception 'an organization without a login must open no shop: %', v_message;
  end if;
  if exists (select 1 from public.inventory_ids_baskets
      where organization_id in ('c20b0000-0000-4000-8000-000000000010', 'c20b0000-0000-4000-8000-000000000011')
        and token_hash in (encode(pg_catalog.sha256(convert_to('token-refused', 'UTF8')), 'hex'),
        encode(pg_catalog.sha256(convert_to('token-foreign', 'UTF8')), 'hex'))) then
    raise exception 'a refused opening wrote a row';
  end if;
  v_message := pg_temp.refusal(format('select public.open_ids_basket(%L, %L, %L, %L, %L, null, null, %L)',
    'c20b0000-0000-4000-8000-000000000010', v_admin, 'nordrohr', v_nord, v_job, 'kein-hash'));
  if v_message is distinct from 'invalid_input' then
    raise exception 'a token hash of the wrong shape must be refused: %', v_message;
  end if;

  -- The opened row is what the shop's return claims: once, under its token alone.
  if (public.receive_ids_basket(
      encode(pg_catalog.sha256(convert_to('token-buero-job', 'UTF8')), 'hex'), 'warenkorb', false,
      '{}'::jsonb, '[{"artNo": "NR-1001"}]'::jsonb, null) ->> 'outcome') is distinct from 'empfangen'
    or (public.receive_ids_basket(
      encode(pg_catalog.sha256(convert_to('token-buero-job', 'UTF8')), 'hex'), 'warenkorb', false,
      '{}'::jsonb, '[{"artNo": "NR-1001"}]'::jsonb, null) ->> 'outcome') is distinct from 'unbekannt' then
    raise exception 'an opened row must take one basket';
  end if;
end;
$$;
reset role;

rollback;
