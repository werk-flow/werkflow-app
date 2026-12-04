-- The stored wholesaler logins (werk-flow/werkflow-planning#756, migration
-- 20271020110000_store_wholesaler_logins_encrypted.sql): RLS is on, no role
-- but service_role reads or writes the table or runs its save function, a
-- foreign organization's row stays invisible even to a granted reader, and
-- the save refuses a lower role, a foreign supplier, a supplier change and a
-- stale form, and the page's live signal reaches only Admin and Büro.
-- Made-up organizations and wholesalers; the ciphertexts are placeholders.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('47710000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'access-admin@example.test', '', now(), '{}', '{}', now(), now()),
('47710000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'access-buero@example.test', '', now(), '{}', '{}', now(), now()),
('47710000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'access-employee@example.test', '', now(), '{}', '{}', now(), now()),
('47710000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'access-outsider@example.test', '', now(), '{}', '{}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('47710000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH',
 '47710000-0000-4000-8000-000000000001', 'ACCESS01'),
('47710000-0000-4000-8000-000000000011', 'Fremde Haustechnik',
 '47710000-0000-4000-8000-000000000004', 'ACCESS02');
insert into public.organization_members (organization_id, user_id, role) values
('47710000-0000-4000-8000-000000000010', '47710000-0000-4000-8000-000000000002', 'buero'),
('47710000-0000-4000-8000-000000000010', '47710000-0000-4000-8000-000000000003', 'employee');

-- 30 and 31 are ours, 32 is the foreign organization's.
insert into public.inventory_suppliers (id, organization_id, name) values
('47710000-0000-4000-8000-000000000030', '47710000-0000-4000-8000-000000000010', 'Großhandel Nordrohr'),
('47710000-0000-4000-8000-000000000031', '47710000-0000-4000-8000-000000000010', 'Großhandel Westrohr'),
('47710000-0000-4000-8000-000000000032', '47710000-0000-4000-8000-000000000011', 'Großhandel Nordrohr');

-- RLS is on; client roles hold no privilege on the table or the function.
do $$
declare
  api_role text;
  v_function constant text :=
    'public.save_inventory_supplier_connection(uuid, uuid, text, uuid, text, text, text, text, smallint, text, text, smallint, uuid, timestamptz)';
begin
  if not (select relrowsecurity from pg_class where oid = 'public.inventory_supplier_connections'::regclass) then
    raise exception 'inventory_supplier_connections has RLS off';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'inventory_supplier_connections') then
    raise exception 'inventory_supplier_connections has a policy, so some client could read it';
  end if;
  foreach api_role in array array['anon', 'authenticated'] loop
    if has_table_privilege(api_role, 'public.inventory_supplier_connections',
        'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      or has_any_column_privilege(api_role, 'public.inventory_supplier_connections', 'SELECT,INSERT,UPDATE') then
      raise exception '% holds a privilege on inventory_supplier_connections', api_role;
    end if;
    if has_function_privilege(api_role, v_function, 'execute') then
      raise exception '% may execute save_inventory_supplier_connection', api_role;
    end if;
  end loop;
  if not has_table_privilege('service_role', 'public.inventory_supplier_connections', 'SELECT')
    or not has_function_privilege('service_role', v_function, 'execute') then
    raise exception 'service_role lost its read or the save';
  end if;
end;
$$;

-- The service role saves A's login for Nordrohr, as the Admin.
set local role service_role;
select public.save_inventory_supplier_connection(
  '47710000-0000-4000-8000-000000000010', '47710000-0000-4000-8000-000000000001', 'nordrohr',
  '47710000-0000-4000-8000-000000000030', null, 'sonnenberg', '40711',
  'cGxhY2Vob2xkZXI=', 1::smallint, 'set', 'Y2xpZW50', 1::smallint, null, null
);
-- And B's login for the same wholesaler.
select public.save_inventory_supplier_connection(
  '47710000-0000-4000-8000-000000000011', '47710000-0000-4000-8000-000000000004', 'nordrohr',
  '47710000-0000-4000-8000-000000000032', null, 'fremd', null,
  'ZnJlbWQ=', 1::smallint, 'keep', null, null, null, null
);
reset role;

-- The real denials, as the Data API roles meet them: an Admin and an outsider read nothing.
do $$
declare
  v_user uuid;
begin
  foreach v_user in array array[
    '47710000-0000-4000-8000-000000000001'::uuid, '47710000-0000-4000-8000-000000000004'::uuid
  ] loop
    perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin
      perform 1 from public.inventory_supplier_connections;
      raise exception 'authenticated read inventory_supplier_connections';
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.save_inventory_supplier_connection(
        '47710000-0000-4000-8000-000000000010', v_user, 'westrohr',
        '47710000-0000-4000-8000-000000000031', null, 'x', null, 'eA==', 1::smallint, 'keep', null, null, null, null
      );
      raise exception 'authenticated executed save_inventory_supplier_connection';
    exception when insufficient_privilege then null;
    end;
    execute 'reset role';
  end loop;
end;
$$;
reset role;

-- Even a reader granted by mistake sees no row of any organization: RLS has no policy.
grant select on public.inventory_supplier_connections to authenticated;
select set_config('request.jwt.claims',
  json_build_object('sub', '47710000-0000-4000-8000-000000000004', 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.inventory_supplier_connections) <> 0 then
    raise exception 'a granted reader saw a wholesaler login';
  end if;
end;
$$;
reset role;
revoke select on public.inventory_supplier_connections from authenticated;

-- The save's refusals, by name.
set local role service_role;
do $$
declare
  v_org constant uuid := '47710000-0000-4000-8000-000000000010';
  v_admin constant uuid := '47710000-0000-4000-8000-000000000001';
  v_buero constant uuid := '47710000-0000-4000-8000-000000000002';
  v_nord constant uuid := '47710000-0000-4000-8000-000000000030';
  v_west constant uuid := '47710000-0000-4000-8000-000000000031';
  v_foreign constant uuid := '47710000-0000-4000-8000-000000000032';
  v_new uuid := gen_random_uuid();
  v_message text;
  v_row public.inventory_supplier_connections%rowtype;
  v_stored uuid;
  v_revision timestamptz;
begin
  select id, updated_at into v_stored, v_revision from public.inventory_supplier_connections
  where organization_id = v_org and wholesaler_key = 'nordrohr';
  -- Büro and an outsider never set a login.
  begin
    perform public.save_inventory_supplier_connection(v_org, v_buero, 'westrohr', v_west, null,
      'buero', null, 'eA==', 1::smallint, 'keep', null, null, null, null);
    raise exception 'Büro saved a wholesaler login';
  exception when raise_exception then
    get stacked diagnostics v_message = message_text;
    if v_message is distinct from 'not_authorized' then raise; end if;
  end;
  begin
    perform public.save_inventory_supplier_connection(v_org, '47710000-0000-4000-8000-000000000004',
      'westrohr', v_west, null, 'fremd', null, 'eA==', 1::smallint, 'keep', null, null, null, null);
    raise exception 'an outsider saved a wholesaler login';
  exception when raise_exception then
    get stacked diagnostics v_message = message_text;
    if v_message is distinct from 'not_authorized' then raise; end if;
  end;
  -- A foreign organization's supplier is refused.
  begin
    perform public.save_inventory_supplier_connection(v_org, v_admin, 'westrohr', v_foreign, null,
      'x', null, 'eA==', 1::smallint, 'keep', null, null, null, null);
    raise exception 'a foreign supplier was connected';
  exception when raise_exception then
    get stacked diagnostics v_message = message_text;
    if v_message is distinct from 'supplier_not_found' then raise; end if;
  end;
  -- One supplier holds one wholesaler's login.
  begin
    perform public.save_inventory_supplier_connection(v_org, v_admin, 'westrohr', v_nord, null,
      'x', null, 'eA==', 1::smallint, 'keep', null, null, null, null);
    raise exception 'a supplier took a second login';
  exception when raise_exception then
    get stacked diagnostics v_message = message_text;
    if v_message is distinct from 'supplier_connected' then raise; end if;
  end;
  -- A stored login keeps its supplier, since its ciphertexts are bound to it.
  begin
    perform public.save_inventory_supplier_connection(v_org, v_admin, 'nordrohr', v_west, null,
      'x', null, null, null, 'keep', null, null, v_stored, v_revision);
    raise exception 'a stored login changed its supplier';
  exception when raise_exception then
    get stacked diagnostics v_message = message_text;
    if v_message is distinct from 'supplier_fixed' then raise; end if;
  end;
  -- A form that saw no login never overwrites a stored one, and one that saw
  -- another login (removed and recreated meanwhile) changes nothing.
  begin
    perform public.save_inventory_supplier_connection(v_org, v_admin, 'nordrohr', v_nord, null,
      'x', null, 'eA==', 1::smallint, 'keep', null, null, null, null);
    raise exception 'a stale form overwrote a stored login';
  exception when raise_exception then
    get stacked diagnostics v_message = message_text;
    if v_message is distinct from 'connection_changed' then raise; end if;
  end;
  begin
    perform public.save_inventory_supplier_connection(v_org, v_admin, 'westrohr', v_west, null,
      'x', null, null, null, 'keep', null, null, gen_random_uuid(), null);
    raise exception 'a stale form changed a removed login';
  exception when raise_exception then
    get stacked diagnostics v_message = message_text;
    if v_message is distinct from 'connection_changed' then raise; end if;
  end;
  -- A form that showed an older revision of the same login changes nothing,
  -- so its user name never pairs with a password another Admin saved since.
  begin
    perform public.save_inventory_supplier_connection(v_org, v_admin, 'nordrohr', v_nord, null,
      'veraltet', '99999', null, null, 'keep', null, null, v_stored, v_revision - interval '1 second');
    raise exception 'a stale revision overwrote the login';
  exception when raise_exception then
    get stacked diagnostics v_message = message_text;
    if v_message is distinct from 'connection_changed' then raise; end if;
  end;
  if exists (select 1 from public.inventory_supplier_connections
             where id = v_stored and (user_name is distinct from 'sonnenberg'
               or customer_number is distinct from '40711' or password_ciphertext is distinct from 'cGxhY2Vob2xkZXI=')) then
    raise exception 'a refused stale save changed the stored login';
  end if;
  -- A connection that fails after its new supplier was inserted leaves neither row.
  begin
    perform public.save_inventory_supplier_connection(v_org, v_admin, 'ostrohr', v_new,
      'Großhandel Ostrohr', ' ', null, 'eA==', 1::smallint, 'keep', null, null, null, null);
    raise exception 'a blank user name was saved';
  exception when check_violation then null;
  end;
  if exists (select 1 from public.inventory_suppliers where id = v_new)
    or exists (select 1 from public.inventory_supplier_connections where organization_id = v_org and wholesaler_key = 'ostrohr') then
    raise exception 'a failed save left its new supplier or connection behind';
  end if;
  -- A new supplier must not collide with an existing name.
  begin
    perform public.save_inventory_supplier_connection(v_org, v_admin, 'westrohr', v_new,
      'großhandel westrohr', 'x', null, 'eA==', 1::smallint, 'keep', null, null, null, null);
    raise exception 'a duplicate supplier was created';
  exception when raise_exception then
    get stacked diagnostics v_message = message_text;
    if v_message is distinct from 'supplier_exists' then raise; end if;
  end;

  -- Replacing: a null password keeps the stored one; the client secret is removed.
  perform public.save_inventory_supplier_connection(v_org, v_admin, 'nordrohr', v_nord, null,
    'sonnenberg-buero', null, null, null, 'remove', null, null, v_stored, v_revision);
  select * into v_row from public.inventory_supplier_connections
  where organization_id = v_org and wholesaler_key = 'nordrohr';
  if v_row.user_name is distinct from 'sonnenberg-buero' or v_row.customer_number is not null
    or v_row.password_ciphertext is distinct from 'cGxhY2Vob2xkZXI='
    or v_row.password_set_by is distinct from v_admin
    or v_row.client_secret_ciphertext is not null or v_row.client_secret_set_at is not null then
    raise exception 'the replace changed the wrong fields: %', row_to_json(v_row);
  end if;

  -- A new supplier named like the wholesaler is created with the connection.
  perform public.save_inventory_supplier_connection(v_org, v_admin, 'suedrohr', v_new,
    'Großhandel Südrohr', 'sonnenberg', null, 'eA==', 2::smallint, 'keep', null, null, null, null);
  if not exists (
    select 1 from public.inventory_suppliers supplier
    join public.inventory_supplier_connections connection on connection.supplier_id = supplier.id
    where supplier.id = v_new and supplier.organization_id = v_org and supplier.name = 'Großhandel Südrohr'
      and connection.password_key_version = 2
  ) then
    raise exception 'the new supplier and its login were not saved together';
  end if;

  -- B's login is untouched by every save of A.
  if (select user_name from public.inventory_supplier_connections
      where organization_id = '47710000-0000-4000-8000-000000000011') is distinct from 'fremd' then
    raise exception 'a save of A changed B''s login';
  end if;
end;
$$;
reset role;

-- Each save and removal touches the organization's signal row, which Admin and
-- Büro read and an employee or outsider does not; it holds no login data.
do $$
declare
  v_org constant uuid := '47710000-0000-4000-8000-000000000010';
  v_user uuid;
  v_seen bigint;
begin
  if (select count(*) from public.inventory_supplier_connection_signals where organization_id = v_org) is distinct from 1 then
    raise exception 'a save did not signal its organization';
  end if;
  update public.inventory_supplier_connection_signals set updated_at = now() - interval '1 hour'
  where organization_id = v_org;
  delete from public.inventory_supplier_connections where organization_id = v_org and wholesaler_key = 'suedrohr';
  if exists (select 1 from public.inventory_supplier_connection_signals
             where organization_id = v_org and updated_at < now()) then
    raise exception 'a removal did not touch the signal row';
  end if;
  foreach v_user in array array[
    '47710000-0000-4000-8000-000000000001'::uuid, '47710000-0000-4000-8000-000000000002'::uuid,
    '47710000-0000-4000-8000-000000000003'::uuid, '47710000-0000-4000-8000-000000000004'::uuid
  ] loop
    perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    select count(*) into v_seen from public.inventory_supplier_connection_signals where organization_id = v_org;
    execute 'reset role';
    if v_seen is distinct from (case when v_user in ('47710000-0000-4000-8000-000000000001',
        '47710000-0000-4000-8000-000000000002') then 1 else 0 end) then
      raise exception 'user % saw % signal rows of Sonnenberg', v_user, v_seen;
    end if;
  end loop;
end;
$$;

-- Deleting an organization removes its logins and signals nothing that blocks it.
delete from public.organizations where id = '47710000-0000-4000-8000-000000000011';
do $$
begin
  if exists (select 1 from public.inventory_supplier_connections
             where organization_id = '47710000-0000-4000-8000-000000000011')
    or exists (select 1 from public.inventory_supplier_connection_signals
               where organization_id = '47710000-0000-4000-8000-000000000011') then
    raise exception 'a deleted organization kept a login or a signal';
  end if;
end;
$$;

rollback;
