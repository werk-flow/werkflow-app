-- A Wartungsvertrag covers one Anlage, a house or a customer with several
-- houses (migration 20270815090000_cover_houses_and_customers_with_one_maintenance_contract.sql):
-- * A contract without an Einsatzort covers every Einsatzort of its customer
--   and takes plans at two of them; a plan of another customer, or at another
--   Einsatzort than the contract's set one, is refused.
-- * Setting a contract's Einsatzort while a plan lies elsewhere is refused.
-- * „Vertrag zuordnen“ sets and clears a plan's contract with its history
--   event, replays without a second event, and refuses a stale version, a
--   foreign organization's contract, an employee and a finished plan.
-- * The plan form's search offers a site's contracts and the customer-wide ones.
-- * Only the service role executes the new function; an employee and anon
--   insert no contract.
-- Runs inside one transaction against the local stack and rolls back.
begin;

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('47300000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','contract-admin@example.test','',now(),'{}','{"first_name":"Erika","last_name":"Musterfrau"}',now(),now()),
('47300000-0000-4000-8000-000000000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','contract-employee@example.test','',now(),'{}','{"first_name":"Max","last_name":"Mustermann"}',now(),now()),
('47300000-0000-4000-8000-000000000003','00000000-0000-0000-0000-000000000000','authenticated','authenticated','contract-outsider@example.test','',now(),'{}','{"first_name":"Fremd","last_name":"Admin"}',now(),now());
insert into public.organizations(id,name,admin_id,unique_code) values
('47300000-0000-4000-8000-000000000010','Haustechnik Sonnenberg GmbH','47300000-0000-4000-8000-000000000001','CONTRA'),
('47300000-0000-4000-8000-000000000011','Fremde Haustechnik','47300000-0000-4000-8000-000000000003','CONTRB');
insert into public.organization_members(organization_id,user_id,role) values
('47300000-0000-4000-8000-000000000010','47300000-0000-4000-8000-000000000002','employee');
-- C1 has two houses (S1, S2), C2 one (S3); CF belongs to the other organization.
insert into public.clients(id,organization_id,name) values
('47300000-0000-4000-8000-000000000020','47300000-0000-4000-8000-000000000010','Hausverwaltung Lindenhof GmbH'),
('47300000-0000-4000-8000-000000000021','47300000-0000-4000-8000-000000000010','Erika Musterfrau'),
('47300000-0000-4000-8000-000000000022','47300000-0000-4000-8000-000000000011','Fremdkunde');
insert into public.client_sites(id,organization_id,client_id,name,is_primary,created_by) values
('47300000-0000-4000-8000-000000000030','47300000-0000-4000-8000-000000000010','47300000-0000-4000-8000-000000000020','Lindenhof 1',true,'47300000-0000-4000-8000-000000000001'),
('47300000-0000-4000-8000-000000000031','47300000-0000-4000-8000-000000000010','47300000-0000-4000-8000-000000000020','Lindenhof 2',false,'47300000-0000-4000-8000-000000000001'),
('47300000-0000-4000-8000-000000000032','47300000-0000-4000-8000-000000000010','47300000-0000-4000-8000-000000000021','Musterweg 3',true,'47300000-0000-4000-8000-000000000001'),
('47300000-0000-4000-8000-000000000033','47300000-0000-4000-8000-000000000011','47300000-0000-4000-8000-000000000022','Fremdort',true,'47300000-0000-4000-8000-000000000003');

-- Runs one statement and expects it to fail with the named code.
create function pg_temp.expect_refusal(p_label text, p_statement text, p_code text)
returns void language plpgsql as $$
begin
  begin
    execute p_statement;
  exception when others then
    if position(p_code in sqlerrm) = 0 then
      raise exception '%: expected %, got %', p_label, p_code, sqlerrm;
    end if;
    return;
  end;
  raise exception '%: expected %, but the statement passed', p_label, p_code;
end;
$$;
-- The stack grants no function to the API roles by default; the checks below run as them.
grant execute on function pg_temp.expect_refusal(text, text, text) to service_role, authenticated, anon;

-- Plans are written only through their RPCs; this writes the plan row alone,
-- through the write guard, so the plan check runs as it does in every RPC.
create function pg_temp.insert_plan(p_id uuid, p_org uuid, p_number text, p_client uuid, p_site uuid, p_coverage uuid, p_actor uuid)
returns void language plpgsql as $$
begin
  perform set_config('app.maintenance_write', 'true', true);
  insert into public.maintenance_plans(id,organization_id,plan_number,client_id,site_id,maintenance_coverage_id,status,created_by,updated_by)
  values (p_id, p_org, p_number, p_client, p_site, p_coverage, 'draft', p_actor, p_actor);
  perform set_config('app.maintenance_write', 'false', true);
end;
$$;

-- Changes a contract's Einsatzort through the write guard, as a later writer would.
create function pg_temp.set_contract_site(p_coverage uuid, p_site uuid)
returns void language plpgsql as $$
begin
  perform set_config('app.maintenance_write', 'true', true);
  update public.maintenance_coverages set site_id = p_site where id = p_coverage;
  perform set_config('app.maintenance_write', 'false', true);
end;
$$;

do $$ begin
  if has_function_privilege('anon', 'public.set_maintenance_plan_coverage(uuid,uuid,bigint,uuid,uuid,uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.set_maintenance_plan_coverage(uuid,uuid,bigint,uuid,uuid,uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.set_maintenance_plan_coverage(uuid,uuid,bigint,uuid,uuid,uuid)', 'execute') then
    raise exception 'only the service role executes set_maintenance_plan_coverage';
  end if;
end $$;

-- Contracts: K1 covers every house of C1, K2 only S1, K3 every house of C1
-- with its one plan at S1, KF belongs to the other organization.
do $$ declare
  v_org constant uuid := '47300000-0000-4000-8000-000000000010';
  v_admin constant uuid := '47300000-0000-4000-8000-000000000001';
  v_contract public.maintenance_coverages%rowtype;
begin
  v_contract := public.create_maintenance_coverage(v_org, '47300000-0000-4000-8000-000000000040',
    '{"clientId":"47300000-0000-4000-8000-000000000020","siteId":"","reference":"Altvertrag 4711"}'::jsonb,
    v_admin, gen_random_uuid());
  if v_contract.site_id is not null or v_contract.client_id is distinct from '47300000-0000-4000-8000-000000000020'::uuid then
    raise exception 'a contract without an Einsatzort was not saved for every Einsatzort of its customer: %', to_jsonb(v_contract);
  end if;
  perform public.create_maintenance_coverage(v_org, '47300000-0000-4000-8000-000000000041',
    '{"clientId":"47300000-0000-4000-8000-000000000020","siteId":"47300000-0000-4000-8000-000000000030"}'::jsonb,
    v_admin, gen_random_uuid());
  perform public.create_maintenance_coverage(v_org, '47300000-0000-4000-8000-000000000042',
    '{"clientId":"47300000-0000-4000-8000-000000000020"}'::jsonb, v_admin, gen_random_uuid());
  -- K4 covers every house of the other customer C2.
  perform public.create_maintenance_coverage(v_org, '47300000-0000-4000-8000-000000000044',
    '{"clientId":"47300000-0000-4000-8000-000000000021"}'::jsonb, v_admin, gen_random_uuid());
  perform public.create_maintenance_coverage('47300000-0000-4000-8000-000000000011', '47300000-0000-4000-8000-000000000043',
    '{"clientId":"47300000-0000-4000-8000-000000000022"}'::jsonb, '47300000-0000-4000-8000-000000000003', gen_random_uuid());
  -- A contract's set Einsatzort still belongs to its customer.
  perform pg_temp.expect_refusal('a contract at another customer''s Einsatzort', format(
    'select public.create_maintenance_coverage(%L, gen_random_uuid(), %L::jsonb, %L, gen_random_uuid())', v_org,
    '{"clientId":"47300000-0000-4000-8000-000000000020","siteId":"47300000-0000-4000-8000-000000000032"}', v_admin),
    'maintenance_coverage_site_mismatch');
end $$;

-- A customer-wide contract takes plans at two Einsatzorte of its customer;
-- another customer and another Einsatzort than the contract's are refused.
do $$ declare
  v_org constant uuid := '47300000-0000-4000-8000-000000000010';
  v_admin constant uuid := '47300000-0000-4000-8000-000000000001';
  v_plan_statement constant text := 'select pg_temp.insert_plan(gen_random_uuid(), %L, %L, %L, %L, %L, %L)';
begin
  perform pg_temp.insert_plan('47300000-0000-4000-8000-000000000050', v_org, 'WPL-K1-S1',
    '47300000-0000-4000-8000-000000000020', '47300000-0000-4000-8000-000000000030', '47300000-0000-4000-8000-000000000040', v_admin);
  perform pg_temp.insert_plan('47300000-0000-4000-8000-000000000051', v_org, 'WPL-K1-S2',
    '47300000-0000-4000-8000-000000000020', '47300000-0000-4000-8000-000000000031', '47300000-0000-4000-8000-000000000040', v_admin);
  perform pg_temp.insert_plan('47300000-0000-4000-8000-000000000052', v_org, 'WPL-K3-S1',
    '47300000-0000-4000-8000-000000000020', '47300000-0000-4000-8000-000000000030', '47300000-0000-4000-8000-000000000042', v_admin);
  -- P4 lies at S2 without a contract; „Vertrag zuordnen“ works on it below.
  perform pg_temp.insert_plan('47300000-0000-4000-8000-000000000053', v_org, 'WPL-FREI-S2',
    '47300000-0000-4000-8000-000000000020', '47300000-0000-4000-8000-000000000031', null, v_admin);
  if (select count(*) from public.maintenance_plans plan
      where plan.organization_id = v_org
        and plan.maintenance_coverage_id = '47300000-0000-4000-8000-000000000040') <> 2 then
    raise exception 'a customer-wide contract did not take plans at two Einsatzorte of its customer';
  end if;

  perform pg_temp.expect_refusal('a plan of another customer', format(v_plan_statement, v_org, 'WPL-ANDERER',
    '47300000-0000-4000-8000-000000000021', '47300000-0000-4000-8000-000000000032', '47300000-0000-4000-8000-000000000040', v_admin),
    'maintenance_plan_coverage_mismatch');
  perform pg_temp.expect_refusal('a plan at another Einsatzort than the contract''s', format(v_plan_statement, v_org, 'WPL-K2-S2',
    '47300000-0000-4000-8000-000000000020', '47300000-0000-4000-8000-000000000031', '47300000-0000-4000-8000-000000000041', v_admin),
    'maintenance_plan_coverage_mismatch');
  perform pg_temp.expect_refusal('a plan with another organization''s contract', format(v_plan_statement, v_org, 'WPL-FREMD',
    '47300000-0000-4000-8000-000000000020', '47300000-0000-4000-8000-000000000030', '47300000-0000-4000-8000-000000000043', v_admin),
    'maintenance_plan_coverage_mismatch');
end $$;

-- Setting an Einsatzort while a plan lies elsewhere is refused; setting the
-- one where all its plans lie, or clearing it, is kept.
do $$ begin
  perform pg_temp.expect_refusal('an Einsatzort while a plan lies elsewhere', format(
    'select pg_temp.set_contract_site(%L, %L)', '47300000-0000-4000-8000-000000000040', '47300000-0000-4000-8000-000000000030'),
    'maintenance_coverage_plan_site_mismatch');
  perform pg_temp.set_contract_site('47300000-0000-4000-8000-000000000042', '47300000-0000-4000-8000-000000000030');
  if (select coverage.site_id from public.maintenance_coverages coverage
      where coverage.id = '47300000-0000-4000-8000-000000000042') is distinct from '47300000-0000-4000-8000-000000000030'::uuid then
    raise exception 'the Einsatzort where every plan of the contract lies was not kept';
  end if;
  perform pg_temp.set_contract_site('47300000-0000-4000-8000-000000000042', null);
end $$;

set local role service_role;

-- „Vertrag zuordnen“ sets the contract, bumps the version and records the
-- old and new contract; a replay adds nothing; clearing records again.
do $$ declare
  v_org constant uuid := '47300000-0000-4000-8000-000000000010';
  v_admin constant uuid := '47300000-0000-4000-8000-000000000001';
  v_plan constant uuid := '47300000-0000-4000-8000-000000000053';
  v_contract constant uuid := '47300000-0000-4000-8000-000000000040';
  v_key constant uuid := '47300000-0000-4000-8000-000000000090';
  v_after public.maintenance_plans%rowtype;
  v_event public.maintenance_plan_events%rowtype;
begin
  v_after := public.set_maintenance_plan_coverage(v_org, v_plan, 1, v_contract, v_admin, v_key);
  if v_after.maintenance_coverage_id is distinct from v_contract or v_after.version is distinct from 2::bigint then
    raise exception 'assigning did not set the contract with a new version: %', to_jsonb(v_after);
  end if;
  select * into v_event from public.maintenance_plan_events event
  where event.organization_id = v_org and event.maintenance_plan_id = v_plan and event.idempotency_key = v_key;
  if v_event.event_type is distinct from 'coverage_changed'
     or v_event.actor_id is distinct from v_admin
     or v_event.before_snapshot is null
     or (v_event.before_snapshot->>'maintenance_coverage_id') is not null
     or (v_event.after_snapshot->>'maintenance_coverage_id') is distinct from v_contract::text then
    raise exception 'the plan history does not name the old and the new contract: %', to_jsonb(v_event);
  end if;

  v_after := public.set_maintenance_plan_coverage(v_org, v_plan, 1, v_contract, v_admin, v_key);
  if v_after.version is distinct from 2::bigint
     or (select count(*) from public.maintenance_plan_events event
         where event.organization_id = v_org and event.maintenance_plan_id = v_plan) <> 1 then
    raise exception 'a replayed assignment changed the plan or its history again';
  end if;
  perform pg_temp.expect_refusal('changed replay', format(
    'select public.set_maintenance_plan_coverage(%L, %L, 1, null, %L, %L)', v_org, v_plan, v_admin, v_key),
    'maintenance_idempotency_conflict');

  v_after := public.set_maintenance_plan_coverage(v_org, v_plan, 2, null, v_admin, gen_random_uuid());
  if v_after.maintenance_coverage_id is not null or v_after.version is distinct from 3::bigint
     or (select count(*) from public.maintenance_plan_events event
         where event.organization_id = v_org and event.maintenance_plan_id = v_plan
           and event.event_type = 'coverage_changed'
           and event.before_snapshot->>'maintenance_coverage_id' = v_contract::text
           and event.after_snapshot->>'maintenance_coverage_id' is null) <> 1 then
    raise exception 'clearing the contract did not record the old contract: %', to_jsonb(v_after);
  end if;
end $$;

-- Refusals: a stale or missing version, another Einsatzort's contract, a foreign
-- organization's contract, an employee, another organization's admin, a
-- finished plan.
do $$ declare
  v_org constant uuid := '47300000-0000-4000-8000-000000000010';
  v_admin constant uuid := '47300000-0000-4000-8000-000000000001';
  v_plan constant uuid := '47300000-0000-4000-8000-000000000053';
  v_statement constant text := 'select public.set_maintenance_plan_coverage(%L, %L, %s, %L, %L, gen_random_uuid())';
begin
  perform pg_temp.expect_refusal('stale version', format(v_statement, v_org, v_plan, 1,
    '47300000-0000-4000-8000-000000000040', v_admin), 'maintenance_stale_version');
  perform pg_temp.expect_refusal('no expected version', format(v_statement, v_org, v_plan, 'null',
    '47300000-0000-4000-8000-000000000040', v_admin), 'maintenance_stale_version');
  perform pg_temp.expect_refusal('another Einsatzort''s contract', format(v_statement, v_org, v_plan, 3,
    '47300000-0000-4000-8000-000000000041', v_admin), 'maintenance_plan_coverage_mismatch');
  perform pg_temp.expect_refusal('a foreign organization''s contract', format(v_statement, v_org, v_plan, 3,
    '47300000-0000-4000-8000-000000000043', v_admin), 'maintenance_plan_coverage_mismatch');
  perform pg_temp.expect_refusal('an employee', format(v_statement, v_org, v_plan, 3,
    '47300000-0000-4000-8000-000000000040', '47300000-0000-4000-8000-000000000002'), 'maintenance_not_authorized');
  perform pg_temp.expect_refusal('another organization''s admin', format(v_statement, v_org, v_plan, 3,
    '47300000-0000-4000-8000-000000000040', '47300000-0000-4000-8000-000000000003'), 'maintenance_not_authorized');
  perform pg_temp.expect_refusal('a plan of another organization', format(v_statement,
    '47300000-0000-4000-8000-000000000011', v_plan, 3, '47300000-0000-4000-8000-000000000043',
    '47300000-0000-4000-8000-000000000003'), 'maintenance_plan_not_found');
  if (select plan.version from public.maintenance_plans plan where plan.id = v_plan) is distinct from 3::bigint then
    raise exception 'a refused assignment changed the plan';
  end if;
end $$;

reset role;
do $$ begin
  perform set_config('app.maintenance_write', 'true', true);
  update public.maintenance_plans set status = 'terminated'
  where id = '47300000-0000-4000-8000-000000000053';
  perform set_config('app.maintenance_write', 'false', true);
  perform pg_temp.expect_refusal('a finished plan', format(
    'select public.set_maintenance_plan_coverage(%L, %L, 3, %L, %L, gen_random_uuid())',
    '47300000-0000-4000-8000-000000000010', '47300000-0000-4000-8000-000000000053',
    '47300000-0000-4000-8000-000000000040', '47300000-0000-4000-8000-000000000001'),
    'maintenance_plan_coverage_change_not_allowed');
end $$;

-- The plan form's search: at S2 the customer-wide contracts, without S1's.
do $$ declare
  v_ids uuid[];
begin
  select array_agg((option->>'id')::uuid order by option->>'coverageNumber') into v_ids
  from jsonb_array_elements(public.search_coverage_options('47300000-0000-4000-8000-000000000010', '',
    '47300000-0000-4000-8000-000000000020', '47300000-0000-4000-8000-000000000031', 0)->'options') option;
  -- coalesce: an empty search makes v_ids null, and a null membership must fail too.
  if not coalesce('47300000-0000-4000-8000-000000000040'::uuid = any(v_ids), false)
     or not coalesce('47300000-0000-4000-8000-000000000042'::uuid = any(v_ids), false)
     or coalesce('47300000-0000-4000-8000-000000000041'::uuid = any(v_ids), false) then
    raise exception 'the search at S2 does not offer exactly the customer-wide contracts: %', v_ids;
  end if;
  select array_agg((option->>'id')::uuid) into v_ids
  from jsonb_array_elements(public.search_coverage_options('47300000-0000-4000-8000-000000000010', '',
    '47300000-0000-4000-8000-000000000020', '47300000-0000-4000-8000-000000000030', 0)->'options') option;
  if coalesce(array_length(v_ids, 1), 0) <> 3 then
    raise exception 'the search at S1 does not offer its own and the customer-wide contracts: %', v_ids;
  end if;
  -- Without a customer, a site still offers only its own customer's customer-wide contracts.
  select array_agg((option->>'id')::uuid) into v_ids
  from jsonb_array_elements(public.search_coverage_options('47300000-0000-4000-8000-000000000010', '',
    null, '47300000-0000-4000-8000-000000000031', 0)->'options') option;
  if coalesce('47300000-0000-4000-8000-000000000044'::uuid = any(v_ids), false)
     or not coalesce('47300000-0000-4000-8000-000000000040'::uuid = any(v_ids), false) then
    raise exception 'a site-only search offered another customer''s customer-wide contract: %', v_ids;
  end if;
end $$;

-- An employee and anon insert no contract.
create function pg_temp.contract_insert() returns text language sql as $$
  select format(
    'insert into public.maintenance_coverages(id,organization_id,coverage_number,client_id,created_by,updated_by) values (gen_random_uuid(), %L, %L, %L, %L, %L)',
    '47300000-0000-4000-8000-000000000010', 'WDV-FREMD-1', '47300000-0000-4000-8000-000000000020',
    '47300000-0000-4000-8000-000000000002', '47300000-0000-4000-8000-000000000002');
$$;
grant execute on function pg_temp.contract_insert() to authenticated, anon;
select set_config('request.jwt.claims', '{"sub":"47300000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  perform pg_temp.expect_refusal('an employee''s insert', pg_temp.contract_insert(), 'permission denied');
end $$;
reset role;
set local role anon;
do $$ begin
  perform pg_temp.expect_refusal('an anonymous insert', pg_temp.contract_insert(), 'permission denied');
end $$;
reset role;

rollback;
