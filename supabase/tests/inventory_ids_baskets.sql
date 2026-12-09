-- The baskets a wholesaler shop returns through IDS Connect
-- (werk-flow/werkflow-planning#829, migration 20271020200000_receive_ids_baskets.sql):
-- the table is server-only and keeps every reference inside its organization;
-- receive_ids_basket stores a post once, under the token's row alone, never for
-- an unknown, used or expired token, and stores no content when the opening
-- user lost their role or access. The shop opening that writes an offen row
-- arrives with a later step of werk-flow/werkflow-planning#736; this file
-- inserts those rows directly. Made-up organizations, wholesalers and articles.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('c20a0000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'ids-admin@example.test', '', now(), '{}', '{}', now(), now()),
('c20a0000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'ids-buero@example.test', '', now(), '{}', '{}', now(), now()),
('c20a0000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'ids-outsider@example.test', '', now(), '{}', '{}', now(), now()),
('c20a0000-0000-4000-8000-000000000005', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'ids-buero-two@example.test', '', now(), '{}', '{}', now(), now());

-- 10 is ours, 11 the foreign organization.
insert into public.organizations (id, name, admin_id, unique_code) values
('c20a0000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH',
 'c20a0000-0000-4000-8000-000000000001', 'IDSBSK01'),
('c20a0000-0000-4000-8000-000000000011', 'Fremde Haustechnik',
 'c20a0000-0000-4000-8000-000000000004', 'IDSBSK02');
insert into public.organization_members (organization_id, user_id, role) values
('c20a0000-0000-4000-8000-000000000010', 'c20a0000-0000-4000-8000-000000000002', 'buero'),
('c20a0000-0000-4000-8000-000000000010', 'c20a0000-0000-4000-8000-000000000005', 'buero');

insert into public.inventory_suppliers (id, organization_id, name) values
('c20a0000-0000-4000-8000-000000000030', 'c20a0000-0000-4000-8000-000000000010', 'Großhandel Nordrohr'),
('c20a0000-0000-4000-8000-000000000032', 'c20a0000-0000-4000-8000-000000000011', 'Großhandel Nordrohr');
insert into public.inventory_locations (id, organization_id, name, location_type) values
('c20a0000-0000-4000-8000-000000000040', 'c20a0000-0000-4000-8000-000000000010', 'Hauptlager', 'storage');
insert into public.projects (id, organization_id, name, created_by) values
('c20a0000-0000-4000-8000-000000000050', 'c20a0000-0000-4000-8000-000000000010',
 'Bad Lindenweg', 'c20a0000-0000-4000-8000-000000000001');
insert into public.jobs (id, organization_id, title, created_by) values
('c20a0000-0000-4000-8000-000000000060', 'c20a0000-0000-4000-8000-000000000010',
 'Heizraum Sonnenberg', 'c20a0000-0000-4000-8000-000000000001'),
('c20a0000-0000-4000-8000-000000000062', 'c20a0000-0000-4000-8000-000000000011',
 'Fremder Auftrag', 'c20a0000-0000-4000-8000-000000000004');

-- The message a statement raises, or null when it succeeds.
create function pg_temp.refusal(statement text) returns text language plpgsql as $$
begin
  execute statement;
  return null;
exception when others then
  return sqlerrm;
end;
$$;

-- The SHA-256 of a made-up token, as the route stores it.
create function pg_temp.hash(token text) returns text language sql as $$
  select encode(pg_catalog.sha256(convert_to(token, 'UTF8')), 'hex');
$$;

-- An offen basket of our organization for its wholesaler Nordrohr, as a shop opening writes it.
create function pg_temp.open_basket(
  opener uuid, job uuid, project uuid, location uuid, token text,
  opened timestamptz default now()
) returns void language sql as $$
  insert into public.inventory_ids_baskets (organization_id, wholesaler_key, supplier_id,
    job_id, project_id, location_id, opened_by, opened_at, token_hash, expires_at)
  values ('c20a0000-0000-4000-8000-000000000010', 'nordrohr', 'c20a0000-0000-4000-8000-000000000030',
    job, project, location, opener, opened, pg_temp.hash(token), opened + interval '45 minutes');
$$;
grant execute on function pg_temp.refusal(text), pg_temp.hash(text) to service_role;

-- RLS is on with no policy; client roles hold no privilege on the table or the function.
do $$
declare
  api_role text;
begin
  if not (select relrowsecurity from pg_class where oid = 'public.inventory_ids_baskets'::regclass) then
    raise exception 'inventory_ids_baskets has RLS off';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'inventory_ids_baskets') then
    raise exception 'inventory_ids_baskets has a policy, so some client could read a basket';
  end if;
  foreach api_role in array array['anon', 'authenticated'] loop
    if has_table_privilege(api_role, 'public.inventory_ids_baskets',
        'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      or has_any_column_privilege(api_role, 'public.inventory_ids_baskets', 'SELECT,INSERT,UPDATE') then
      raise exception '% holds a privilege on inventory_ids_baskets', api_role;
    end if;
    if has_function_privilege(api_role, 'public.receive_ids_basket(text, text, boolean, jsonb, jsonb, text)',
        'execute') then
      raise exception '% may execute receive_ids_basket', api_role;
    end if;
  end loop;
  if has_table_privilege('service_role', 'public.inventory_ids_baskets', 'INSERT,UPDATE,DELETE,TRUNCATE') then
    raise exception 'service_role may write a basket outside receive_ids_basket';
  end if;
  -- The post names no organization or user: the token's row decides both.
  if exists (
    select 1 from pg_proc proc
    where proc.oid = 'public.receive_ids_basket(text, text, boolean, jsonb, jsonb, text)'::regprocedure
      and proc.proargnames && array['p_organization_id', 'p_actor_id', 'p_user_id']
  ) then
    raise exception 'receive_ids_basket takes an organization or a user from its caller';
  end if;
end;
$$;

-- A basket's target and supplier belong to its own organization.
do $$
begin
  if coalesce(pg_temp.refusal($refused$
      insert into public.inventory_ids_baskets (organization_id, wholesaler_key, supplier_id, job_id,
        opened_by, token_hash, expires_at)
      values ('c20a0000-0000-4000-8000-000000000010', 'nordrohr', 'c20a0000-0000-4000-8000-000000000030',
        'c20a0000-0000-4000-8000-000000000062', 'c20a0000-0000-4000-8000-000000000001',
        pg_temp.hash('foreign-job'), now() + interval '45 minutes')
    $refused$), '') not like '%foreign key%'
    or coalesce(pg_temp.refusal($refused$
      insert into public.inventory_ids_baskets (organization_id, wholesaler_key, supplier_id, location_id,
        opened_by, token_hash, expires_at)
      values ('c20a0000-0000-4000-8000-000000000010', 'nordrohr', 'c20a0000-0000-4000-8000-000000000032',
        'c20a0000-0000-4000-8000-000000000040', 'c20a0000-0000-4000-8000-000000000001',
        pg_temp.hash('foreign-supplier'), now() + interval '45 minutes')
    $refused$), '') not like '%foreign key%' then
    raise exception 'a basket referenced another organization''s job or supplier';
  end if;
end;
$$;

select pg_temp.open_basket('c20a0000-0000-4000-8000-000000000001', 'c20a0000-0000-4000-8000-000000000060',
  null, null, 'job-token');
select pg_temp.open_basket('c20a0000-0000-4000-8000-000000000002', null,
  'c20a0000-0000-4000-8000-000000000050', null, 'project-token');
select pg_temp.open_basket('c20a0000-0000-4000-8000-000000000002', null, null,
  'c20a0000-0000-4000-8000-000000000040', 'lager-token');
-- Opened three hours ago, so expired an hour ago.
select pg_temp.open_basket('c20a0000-0000-4000-8000-000000000001', 'c20a0000-0000-4000-8000-000000000060',
  null, null, 'expired-token', now() - interval '3 hours');
-- The foreign organization's open basket, for the boundary below.
insert into public.inventory_ids_baskets (organization_id, wholesaler_key, supplier_id, job_id,
  opened_by, token_hash, expires_at) values
('c20a0000-0000-4000-8000-000000000011', 'nordrohr', 'c20a0000-0000-4000-8000-000000000032',
 'c20a0000-0000-4000-8000-000000000062', 'c20a0000-0000-4000-8000-000000000004',
 pg_temp.hash('foreign-token'), now() + interval '45 minutes');
-- A return key lives at most 45 minutes: its path can reach the platform's request logs.
do $expiry$ begin
  if coalesce(pg_temp.refusal($refused$
    insert into public.inventory_ids_baskets (organization_id, wholesaler_key, supplier_id, job_id,
      opened_by, opened_at, token_hash, expires_at) values
    ('c20a0000-0000-4000-8000-000000000010', 'nordrohr', 'c20a0000-0000-4000-8000-000000000030',
     'c20a0000-0000-4000-8000-000000000060', 'c20a0000-0000-4000-8000-000000000001', now(),
     pg_temp.hash('too-long-token'), now() + interval '46 minutes')
  $refused$), '') not like '%inventory_ids_baskets_expiry%' then
    raise exception 'a return key must expire within 45 minutes of the shop opening';
  end if;
end $expiry$;
insert into public.inventory_page_signals (organization_id, updated_at) values
('c20a0000-0000-4000-8000-000000000010', now() - interval '1 day'),
('c20a0000-0000-4000-8000-000000000011', now() - interval '1 day')
on conflict (organization_id) do update set updated_at = excluded.updated_at;

-- Receiving: once, under the token's row, never for an unknown, used or expired token.
set local role service_role;
do $$
declare
  v_header constant jsonb := '{"supplierOrderNumber":"AB-77001","kommission":"Baustelle Lindenweg"}';
  v_lines constant jsonb := '[{"articleNumber":"NR-1001","quantity":"10","unitCode":"MTR","shortText":"Kupferrohr 15 mm"}]';
  v_result jsonb;
  v_basket public.inventory_ids_baskets%rowtype;
begin
  v_result := public.receive_ids_basket(pg_temp.hash('unknown-token'), 'warenkorb', false, v_header, v_lines, null);
  if v_result is distinct from '{"outcome":"unbekannt","basketId":null,"failure":null}'::jsonb then
    raise exception 'an unknown token answered %', v_result;
  end if;
  v_result := public.receive_ids_basket(pg_temp.hash('expired-token'), 'warenkorb', false, v_header, v_lines, null);
  if v_result is distinct from '{"outcome":"unbekannt","basketId":null,"failure":null}'::jsonb
    or (select state from public.inventory_ids_baskets where token_hash = pg_temp.hash('expired-token')) is distinct from 'offen' then
    raise exception 'an expired token stored a basket: %', v_result;
  end if;

  v_result := public.receive_ids_basket(pg_temp.hash('job-token'), 'bestellt', false, v_header, v_lines, null);
  select * into v_basket from public.inventory_ids_baskets where token_hash = pg_temp.hash('job-token');
  if v_result->>'outcome' is distinct from 'empfangen' or (v_result->>'basketId')::uuid is distinct from v_basket.id
    or v_basket.state is distinct from 'empfangen' or v_basket.received_at is distinct from now()
    or v_basket.return_kind is distinct from 'bestellt' or v_basket.header is distinct from v_header
    or v_basket.lines is distinct from v_lines or v_basket.line_count is distinct from 1 or v_basket.failure is not null then
    raise exception 'a received basket must store its return kind, header and lines';
  end if;
  if (select updated_at from public.inventory_page_signals
      where organization_id = 'c20a0000-0000-4000-8000-000000000010') is distinct from now() then
    raise exception 'a received basket must touch its organization''s inventory signal';
  end if;
  -- The foreign organization's signal stays as it was.
  if (select updated_at from public.inventory_page_signals
      where organization_id = 'c20a0000-0000-4000-8000-000000000011') is distinct from now() - interval '1 day' then
    raise exception 'a received basket touched another organization''s signal';
  end if;

  -- A second post of the same token stores nothing and changes nothing.
  v_result := public.receive_ids_basket(pg_temp.hash('job-token'), 'warenkorb', true, '{}', '[]', null);
  if v_result->>'outcome' is distinct from 'unbekannt'
    or (select (header, lines, return_kind) from public.inventory_ids_baskets where token_hash = pg_temp.hash('job-token'))
      is distinct from (v_header, v_lines, 'bestellt'::text) then
    raise exception 'a used token stored a second basket';
  end if;

  -- Another organization's token lands only in that organization's row.
  v_result := public.receive_ids_basket(pg_temp.hash('foreign-token'), 'warenkorb', false, v_header, v_lines, null);
  select * into v_basket from public.inventory_ids_baskets where id = (v_result->>'basketId')::uuid;
  if v_basket.organization_id is distinct from 'c20a0000-0000-4000-8000-000000000011'
    or exists (select 1 from public.inventory_ids_baskets
      where organization_id = 'c20a0000-0000-4000-8000-000000000010' and token_hash = pg_temp.hash('foreign-token')) then
    raise exception 'a token stored its basket outside its own organization';
  end if;
end;
$$;
reset role;

-- A refused or empty post uses the token up and stores no content; malformed input stores nothing at all.
set local role service_role;
do $$
declare
  v_result jsonb;
  v_many jsonb;
begin
  v_result := public.receive_ids_basket(pg_temp.hash('project-token'), null, null, null, null, 'unlesbar');
  if v_result->>'outcome' is distinct from 'fehlgeschlagen'
    or (select (state, failure, header, lines) from public.inventory_ids_baskets where token_hash = pg_temp.hash('project-token'))
      is distinct from ('fehlgeschlagen'::text, 'unlesbar'::text, null::jsonb, null::jsonb) then
    raise exception 'a refused post must use the token up as unlesbar and store no content';
  end if;

  select jsonb_agg(jsonb_build_object('articleNumber', 'NR-' || n, 'quantity', '1', 'unitCode', 'PCE'))
  into v_many from generate_series(1, 501) n;
  if pg_temp.refusal(format('select public.receive_ids_basket(%L, %L, false, %L, %L, null)',
      pg_temp.hash('lager-token'), 'warenkorb', '{}', v_many)) is distinct from 'invalid_input'
    or pg_temp.refusal(format('select public.receive_ids_basket(%L, null, null, null, null, %L)',
      pg_temp.hash('lager-token'), 'kein_zugriff')) is distinct from 'invalid_input'
    or pg_temp.refusal(format('select public.receive_ids_basket(%L, %L, false, %L, %L, null)',
      pg_temp.hash('lager-token'), 'warenkorb', '{}', '[1]')) is distinct from 'invalid_input'
    or (select state from public.inventory_ids_baskets where token_hash = pg_temp.hash('lager-token')) is distinct from 'offen' then
    raise exception 'more than 500 lines, a forged failure or a non-object line must be refused before the claim';
  end if;

  v_result := public.receive_ids_basket(pg_temp.hash('lager-token'), 'warenkorb', false, '{}', '[]', null);
  if v_result->>'outcome' is distinct from 'fehlgeschlagen' or v_result->>'failure' is distinct from 'leer'
    or (select (failure, lines) from public.inventory_ids_baskets where token_hash = pg_temp.hash('lager-token'))
      is distinct from ('leer'::text, null::jsonb) then
    raise exception 'an empty basket must be stored as fehlgeschlagen, leer';
  end if;
end;
$$;
reset role;

-- An opener who lost Admin or Büro, or their access, before the post: the token is used up, nothing is stored.
select pg_temp.open_basket('c20a0000-0000-4000-8000-000000000002', 'c20a0000-0000-4000-8000-000000000060',
  null, null, 'demoted-token');
select pg_temp.open_basket('c20a0000-0000-4000-8000-000000000005', 'c20a0000-0000-4000-8000-000000000060',
  null, null, 'suspended-token');
update public.organization_members set role = 'employee'
where organization_id = 'c20a0000-0000-4000-8000-000000000010' and user_id = 'c20a0000-0000-4000-8000-000000000002';
do $$
declare
  v_record uuid := (select id from public.employee_records
    where organization_id = 'c20a0000-0000-4000-8000-000000000010' and user_id = 'c20a0000-0000-4000-8000-000000000005');
begin
  if v_record is null then raise exception 'the second Büro member has no employee record'; end if;
  update public.personnel_access_lifecycles set state = 'suspended', state_effective_at = now()
  where employee_record_id = v_record;
  if not found then
    insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at)
    values ('c20a0000-0000-4000-8000-000000000010', v_record, 'suspended', now());
  end if;
end;
$$;
set local role service_role;
do $$
declare
  v_token text;
  v_result jsonb;
begin
  foreach v_token in array array['demoted-token', 'suspended-token'] loop
    v_result := public.receive_ids_basket(pg_temp.hash(v_token), 'warenkorb', false,
      '{"kommission":"Baustelle"}', '[{"articleNumber":"NR-1","quantity":"1","unitCode":"PCE"}]', null);
    if v_result->>'outcome' is distinct from 'fehlgeschlagen' or v_result->>'failure' is distinct from 'kein_zugriff'
      or (select (state, failure, header, lines) from public.inventory_ids_baskets where token_hash = pg_temp.hash(v_token))
        is distinct from ('fehlgeschlagen'::text, 'kein_zugriff'::text, null::jsonb, null::jsonb) then
      raise exception 'a basket was stored for an opener who lost their role or access (%)', v_token;
    end if;
  end loop;
end;
$$;
reset role;

rollback;
