-- What get_caller_memberships returns: the memberships of the token's own person, and
-- only where their access is in force. Runs in one transaction and rolls back.
-- It is no identity check; tests/audit/security/caller-identity.spec.ts proves
-- that the server drops the answer when Supabase Auth refuses the caller.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('cc000000-0000-4000-8000-00000000000' || number)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'caller-' || number || '@example.test', '', now(), '{}',
  jsonb_build_object('first_name', 'Person', 'last_name', number::text), now(), now()
from generate_series(1, 3) as number;

set local role service_role;
insert into public.organizations (id, name, admin_id, unique_code) values
('cc000000-0000-4000-8000-000000000010', 'Eigener Betrieb', 'cc000000-0000-4000-8000-000000000001', 'CCSQL001'),
('cc000000-0000-4000-8000-000000000011', 'Fremder Betrieb', 'cc000000-0000-4000-8000-000000000002', 'CCSQL002');
-- Creating an organization makes its admin a member. Person 3 works in both.
insert into public.organization_members (organization_id, user_id, role, joined_at) values
('cc000000-0000-4000-8000-000000000010', 'cc000000-0000-4000-8000-000000000003', 'employee', now() - interval '2 days'),
('cc000000-0000-4000-8000-000000000011', 'cc000000-0000-4000-8000-000000000003', 'buero', now() - interval '1 day');
insert into public.automation_releases (organization_id) values ('cc000000-0000-4000-8000-000000000010');
reset role;

-- What the Data API would answer to this person's token.
create function pg_temp.answer(p_person integer) returns jsonb language plpgsql as $$
declare result jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object(
    'sub', 'cc000000-0000-4000-8000-00000000000' || p_person, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  result := public.get_caller_memberships();
  execute 'reset role';
  return result;
end;
$$;

-- "organization:role" of every returned membership, in order.
create function pg_temp.expect_memberships(p_label text, p_person integer, p_expected text) returns void
language plpgsql as $$
declare
  answer jsonb := pg_temp.answer(p_person);
  actual text;
begin
  select coalesce(string_agg(right(row ->> 'organization_id', 2) || ':' || (row ->> 'role'), ' ' order by position), '')
  into actual
  from jsonb_array_elements(answer -> 'memberships') with ordinality as listed(row, position);
  if answer is null or actual is distinct from p_expected then
    raise exception '%: memberships are "%", expected "%"', p_label, actual, p_expected;
  end if;
end;
$$;

-- The answer holds the caller's own id and memberships, and nothing else.
do $$
declare
  answer jsonb := pg_temp.answer(3);
  member jsonb;
begin
  if answer ->> 'user_id' is distinct from 'cc000000-0000-4000-8000-000000000003'
    or (select array_agg(key order by key) from jsonb_object_keys(answer) as key)
      is distinct from array['memberships', 'user_id'] then
    raise exception 'The answer carries more or less than the own memberships: %', answer;
  end if;
  for member in select jsonb_array_elements(answer -> 'memberships') loop
    if jsonb_array_length(member #> '{organizations,employee_records}') is distinct from 1
      or member #>> '{organizations,employee_records,0,user_id}' is distinct from 'cc000000-0000-4000-8000-000000000003' then
      raise exception 'A membership carries another person''s employee record: %', member;
    end if;
  end loop;

  perform set_config('request.jwt.claims', '', true);
  execute 'set local role authenticated';
  answer := public.get_caller_memberships();
  execute 'reset role';
  if answer is not null then
    raise exception 'A request without a person must get no answer, got %', answer;
  end if;
end;
$$;

-- The release of the automations: for the office of a released organization, for nobody else.
do $$
declare
  expected record;
  actual text;
begin
  for expected in select * from (values
    ('the Admin of the released organization', 1, 0, 'cc000000-0000-4000-8000-000000000010'),
    ('the Admin of an organization without the release', 2, 0, null),
    ('a field worker of the released organization', 3, 0, null),
    ('Büro of an organization without the release', 3, 1, null)
  ) as listed(label, person, position, release) loop
    actual := pg_temp.answer(expected.person) -> 'memberships' -> expected.position
      #>> '{organizations,automation_releases,organization_id}';
    if actual is distinct from expected.release then
      raise exception 'The release for % is %, expected %', expected.label, actual, expected.release;
    end if;
  end loop;
end;
$$;

-- Memberships: only the caller's own, only with effective access.
select pg_temp.expect_memberships('An admin sees only their own organization', 1, '10:admin');
select pg_temp.expect_memberships('The foreign admin', 2, '11:admin');
select pg_temp.expect_memberships('A person in two organizations', 3, '10:employee 11:buero');

create function pg_temp.set_access(p_version bigint, p_kind public.personnel_access_transition_kind,
  p_effective_at timestamptz, p_operation uuid) returns void language plpgsql as $$
begin
  execute 'set local role service_role';
  perform public.set_personnel_access_transition(
    'cc000000-0000-4000-8000-000000000001', 'cc000000-0000-4000-8000-000000000010',
    (select id from public.employee_records where organization_id = 'cc000000-0000-4000-8000-000000000010'
      and user_id = 'cc000000-0000-4000-8000-000000000003'),
    p_version, p_kind, p_effective_at, 'Zugang geändert', p_operation, repeat('c', 64)
  );
  execute 'reset role';
end;
$$;
select pg_temp.set_access(0, 'suspend_now', clock_timestamp(), 'cc000000-0000-4000-8000-000000000050');
select pg_temp.expect_memberships('Suspended in one organization', 3, '11:buero');
select pg_temp.set_access(1, 'schedule_activation', clock_timestamp() + interval '1 day',
  'cc000000-0000-4000-8000-000000000051');
select pg_temp.expect_memberships('Access planned for tomorrow in one organization', 3, '11:buero');

set local role service_role;
delete from public.organization_members
where organization_id = 'cc000000-0000-4000-8000-000000000011' and user_id = 'cc000000-0000-4000-8000-000000000003';
reset role;
select pg_temp.expect_memberships('Removed from the other organization', 3, '');

-- Reach: only `authenticated`, with a fixed search path and no argument.
do $$
declare
  signature text;
  api_role text;
begin
  foreach signature in array array['public.get_caller_memberships()', 'app_private.get_caller_memberships()'] loop
    foreach api_role in array array['anon', 'service_role'] loop
      if has_function_privilege(api_role, signature, 'execute') then
        raise exception '% is executable by %', signature, api_role;
      end if;
    end loop;
    if not has_function_privilege('authenticated', signature, 'execute') then
      raise exception '% is not executable by authenticated', signature;
    end if;
    if (select prosrc from pg_proc where oid = signature::regprocedure) ~ 'auth\.(?!uid\(\))' then
      raise exception '% reads the auth schema', signature;
    end if;
    if (select proconfig from pg_proc where oid = signature::regprocedure) is distinct from array['search_path=""'] then
      raise exception '% does not pin search_path to empty', signature;
    end if;
  end loop;
  if (select count(*) from pg_proc where proname = 'get_caller_memberships') <> 2 then
    raise exception 'An overload of get_caller_memberships exists; it must take no argument';
  end if;
end;
$$;

rollback;
