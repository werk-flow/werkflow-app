-- Who confirm_caller confirms, and what it returns
-- (docs/technical/caller-identity.md, "Confirming the caller"). Runs in one
-- transaction and rolls back. PostgREST verifies the signature before the
-- function runs, so the claims are set here directly; real signed tokens are
-- driven through the Data API by tests/audit/security/caller-identity.spec.ts.
--
-- Each refusal starts from a caller who is confirmed and changes one fact. It
-- fails when the function loses the condition for that fact.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('cc000000-0000-4000-8000-00000000000' || number)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'caller-' || number || '@example.test', '', now(), '{}',
  jsonb_build_object('first_name', 'Person', 'last_name', number::text), now(), now()
from generate_series(1, 3) as number;

-- One session each; the last digit names the person.
insert into auth.sessions (id, user_id, created_at, updated_at, aal)
select ('cc000000-0000-4000-8000-0000000000a' || number)::uuid,
  ('cc000000-0000-4000-8000-00000000000' || number)::uuid, now(), now(), 'aal1'
from generate_series(1, 3) as number;

set local role service_role;
insert into public.organizations (id, name, admin_id, unique_code) values
('cc000000-0000-4000-8000-000000000010', 'Eigener Betrieb', 'cc000000-0000-4000-8000-000000000001', 'CCSQL001'),
('cc000000-0000-4000-8000-000000000011', 'Fremder Betrieb', 'cc000000-0000-4000-8000-000000000002', 'CCSQL002');
-- Creating an organization makes its admin a member. Person 3 works in both.
insert into public.organization_members (organization_id, user_id, role, joined_at) values
('cc000000-0000-4000-8000-000000000010', 'cc000000-0000-4000-8000-000000000003', 'employee', now() - interval '2 days'),
('cc000000-0000-4000-8000-000000000011', 'cc000000-0000-4000-8000-000000000003', 'buero', now() - interval '1 day');
reset role;

create function pg_temp.claims(p_person integer, p_changes jsonb default '{}') returns jsonb
language sql as $$
  select jsonb_build_object(
    'sub', 'cc000000-0000-4000-8000-00000000000' || p_person,
    'session_id', 'cc000000-0000-4000-8000-0000000000a' || p_person,
    'role', 'authenticated',
    'aud', 'authenticated',
    'exp', extract(epoch from clock_timestamp() + interval '1 hour')::bigint,
    'is_anonymous', false
  ) || p_changes;
$$;

-- What the Data API would answer to these claims.
create function pg_temp.answer(p_claims jsonb) returns jsonb language plpgsql as $$
declare result jsonb;
begin
  perform set_config('request.jwt.claims', coalesce(p_claims::text, ''), true);
  execute 'set local role authenticated';
  result := public.confirm_caller();
  execute 'reset role';
  return result;
end;
$$;

create function pg_temp.expect_confirmed(p_label text, p_claims jsonb) returns void language plpgsql as $$
declare actual jsonb := pg_temp.answer(p_claims);
begin
  if actual #>> '{user,id}' is distinct from p_claims ->> 'sub' then
    raise exception '% must be confirmed as itself, got %', p_label, actual;
  end if;
end;
$$;

create function pg_temp.expect_refused(p_label text, p_claims jsonb) returns void language plpgsql as $$
declare actual jsonb := pg_temp.answer(p_claims);
begin
  if actual is not null then
    raise exception '% must not be confirmed, got %', p_label, actual;
  end if;
end;
$$;

-- "organization:role" of every returned membership, in order.
create function pg_temp.expect_memberships(p_label text, p_person integer, p_expected text) returns void
language plpgsql as $$
declare
  answer jsonb := pg_temp.answer(pg_temp.claims(p_person));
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

-- The answer holds the caller's own id, address and memberships, and nothing else.
select pg_temp.expect_confirmed('A signed-in person', pg_temp.claims(1));
do $$
declare
  answer jsonb := pg_temp.answer(pg_temp.claims(3));
  member jsonb;
begin
  if answer -> 'user' is distinct from jsonb_build_object(
      'id', 'cc000000-0000-4000-8000-000000000003', 'email', 'caller-3@example.test')
    or (select array_agg(key order by key) from jsonb_object_keys(answer) as key)
      is distinct from array['memberships', 'user'] then
    raise exception 'The answer carries more or less than the own identity: %', answer;
  end if;
  for member in select jsonb_array_elements(answer -> 'memberships') loop
    if jsonb_array_length(member #> '{organizations,employee_records}') is distinct from 1
      or member #>> '{organizations,employee_records,0,user_id}' is distinct from 'cc000000-0000-4000-8000-000000000003' then
      raise exception 'A membership carries another person''s employee record: %', member;
    end if;
  end loop;
end;
$$;

-- Refusals that lie in the token. PostgREST lets a token live 30 seconds past
-- its expiry and checks no audience, so the function must.
select pg_temp.expect_refused('No claims', null);
select pg_temp.expect_refused('A token without a person', pg_temp.claims(1) - 'sub');
select pg_temp.expect_refused('A token that expired a second ago', pg_temp.claims(1, jsonb_build_object(
  'exp', extract(epoch from clock_timestamp() - interval '1 second')::bigint)));
select pg_temp.expect_refused('A token without an expiry', pg_temp.claims(1) - 'exp');
select pg_temp.expect_refused('A token that is not valid yet', pg_temp.claims(1, jsonb_build_object(
  'nbf', extract(epoch from clock_timestamp() + interval '10 seconds')::bigint)));
select pg_temp.expect_confirmed('A token valid since a second ago', pg_temp.claims(1, jsonb_build_object(
  'nbf', extract(epoch from clock_timestamp() - interval '1 second')::bigint)));
select pg_temp.expect_refused('Another audience', pg_temp.claims(1, '{"aud": "other-service"}'));
select pg_temp.expect_refused('A list of audiences', pg_temp.claims(1, '{"aud": ["authenticated", "other-service"]}'));
select pg_temp.expect_refused('A token without an audience', pg_temp.claims(1) - 'aud');
select pg_temp.expect_refused('Another role', pg_temp.claims(1, '{"role": "service_role"}'));
select pg_temp.expect_refused('A token of an OAuth client', pg_temp.claims(1, '{"client_id": "cc000000-0000-4000-8000-0000000000c1"}'));
select pg_temp.expect_refused('A token of an anonymous sign-in', pg_temp.claims(1, '{"is_anonymous": true}'));
select pg_temp.expect_refused('A token without session_id', pg_temp.claims(1) - 'session_id');

-- Refusals that lie in the session and the account.
select pg_temp.expect_refused('A session that does not exist', pg_temp.claims(1,
  '{"session_id": "cc000000-0000-4000-8000-0000000000af"}'));
select pg_temp.expect_refused('The session of another person', pg_temp.claims(1,
  '{"session_id": "cc000000-0000-4000-8000-0000000000a2"}'));
select pg_temp.expect_refused('A person who does not exist', pg_temp.claims(1,
  '{"sub": "cc000000-0000-4000-8000-00000000000f"}'));

create function pg_temp.expect_refused_while(p_label text, p_change text) returns void language plpgsql as $$
begin
  perform pg_temp.expect_confirmed('Before "' || p_label || '", the person', pg_temp.claims(1));
  begin
    execute p_change;
    perform pg_temp.expect_refused(p_label, pg_temp.claims(1));
    raise exception using errcode = 'CC001', message = 'undo';
  exception when sqlstate 'CC001' then null;
  end;
end;
$$;

select pg_temp.expect_refused_while('A session past its end',
  $change$update auth.sessions set not_after = now() - interval '1 second'
    where id = 'cc000000-0000-4000-8000-0000000000a1'$change$);
select pg_temp.expect_refused_while('A session of an OAuth client',
  $change$insert into auth.oauth_clients (id, registration_type, redirect_uris, grant_types, client_type,
      token_endpoint_auth_method)
    values ('cc000000-0000-4000-8000-0000000000c1', 'manual', 'https://example.test', 'authorization_code',
      'public', 'none');
    update auth.sessions set oauth_client_id = 'cc000000-0000-4000-8000-0000000000c1'
    where id = 'cc000000-0000-4000-8000-0000000000a1'$change$);
select pg_temp.expect_refused_while('A signed-out session',
  $change$delete from auth.sessions where id = 'cc000000-0000-4000-8000-0000000000a1'$change$);
select pg_temp.expect_refused_while('A banned person',
  $change$update auth.users set banned_until = now() + interval '1 day'
    where id = 'cc000000-0000-4000-8000-000000000001'$change$);
select pg_temp.expect_refused_while('A soft-deleted person',
  $change$update auth.users set deleted_at = now() where id = 'cc000000-0000-4000-8000-000000000001'$change$);
select pg_temp.expect_refused_while('An anonymous account',
  $change$update auth.users set is_anonymous = true where id = 'cc000000-0000-4000-8000-000000000001'$change$);
select pg_temp.expect_refused_while('An account of another Auth instance',
  $change$update auth.users set instance_id = 'cc000000-0000-4000-8000-0000000000ff'
    where id = 'cc000000-0000-4000-8000-000000000001'$change$);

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
  foreach signature in array array['public.confirm_caller()', 'app_private.confirmed_caller()'] loop
    foreach api_role in array array['anon', 'service_role'] loop
      if has_function_privilege(api_role, signature, 'execute') then
        raise exception '% is executable by %', signature, api_role;
      end if;
    end loop;
    if not has_function_privilege('authenticated', signature, 'execute') then
      raise exception '% is not executable by authenticated', signature;
    end if;
    if (select proconfig from pg_proc where oid = signature::regprocedure) is distinct from array['search_path=""'] then
      raise exception '% does not pin search_path to empty', signature;
    end if;
  end loop;
  if (select count(*) from pg_proc where proname in ('confirm_caller', 'confirmed_caller')) <> 2 then
    raise exception 'An overload of confirm_caller exists; it must take no argument';
  end if;
end;
$$;

rollback;
