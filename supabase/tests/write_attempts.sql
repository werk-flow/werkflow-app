-- One retry key answers one attempt: app_private.claim_write_attempt claims a
-- key for one operation, actor and request, and refuses its reuse for
-- anything else (migration 20271021090001_claim_each_write_attempt_once.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('80300000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'attempt-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('80300000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'attempt-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('80300000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'attempt-outsider@example.test', '', now(), '{}',
 '{"first_name":"Otto","last_name":"Fremd"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('80300000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH', '80300000-0000-4000-8000-000000000001', 'ATTMSQL'),
('80300000-0000-4000-8000-000000000011', 'Fremde Haustechnik GmbH', '80300000-0000-4000-8000-000000000004', 'ATTMSQO');
insert into public.organization_members (organization_id, user_id, role) values
('80300000-0000-4000-8000-000000000010', '80300000-0000-4000-8000-000000000002', 'buero');

create function pg_temp.expect_refusal(p_label text, p_statement text, p_refusal text) returns void
language plpgsql as $$
begin
  begin
    execute p_statement;
  exception when others then
    if sqlerrm is distinct from p_refusal then
      raise exception '% refused with % (%) instead of %', p_label, sqlerrm, sqlstate, p_refusal;
    end if;
    return;
  end;
  raise exception '% was not refused', p_label;
end;
$$;
grant execute on function pg_temp.expect_refusal(text, text, text) to service_role;

-- Grants: no role reads or writes a claim; only the server runs the helper.
do $$
declare
  v_role text;
begin
  foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
    if has_table_privilege(v_role, 'app_private.write_attempts', 'SELECT')
      or has_table_privilege(v_role, 'app_private.write_attempts', 'INSERT')
      or has_table_privilege(v_role, 'app_private.write_attempts', 'UPDATE')
      or has_table_privilege(v_role, 'app_private.write_attempts', 'DELETE') then
      raise exception '% holds a privilege on write attempts', v_role;
    end if;
  end loop;
  if has_function_privilege('anon', 'app_private.claim_write_attempt(uuid,uuid,uuid,text,jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'app_private.claim_write_attempt(uuid,uuid,uuid,text,jsonb)', 'EXECUTE') then
    raise exception 'a client role can claim a write attempt';
  end if;
  if not has_function_privilege('service_role', 'app_private.claim_write_attempt(uuid,uuid,uuid,text,jsonb)', 'EXECUTE') then
    raise exception 'the server cannot claim a write attempt';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'app_private.write_attempts'::regclass) then
    raise exception 'write attempts run without RLS';
  end if;
end;
$$;

set local role service_role;
create function pg_temp.claim(p_organization uuid, p_actor uuid, p_key uuid, p_operation text, p_request jsonb)
returns boolean language sql as $$
  select app_private.claim_write_attempt(p_organization, p_actor, p_key, p_operation, p_request);
$$;

-- The first claim answers true; a repeat of the same request, whatever its key order, answers false.
do $$
begin
  if pg_temp.claim('80300000-0000-4000-8000-000000000010', '80300000-0000-4000-8000-000000000002',
      '80300000-0000-4000-8000-000000000101', 'save_condition', '{"clientId": "c1", "discount": 100}')
    is distinct from true then
    raise exception 'the first claim did not answer as the first attempt';
  end if;
  if pg_temp.claim('80300000-0000-4000-8000-000000000010', '80300000-0000-4000-8000-000000000002',
      '80300000-0000-4000-8000-000000000101', 'save_condition', '{"discount": 100,  "clientId": "c1"}')
    is distinct from false then
    raise exception 'a repeat did not answer as a repeat';
  end if;
end;
$$;

-- The same key with a changed request, another operation or another actor is refused.
select pg_temp.expect_refusal('a changed request', $sql$
  select pg_temp.claim('80300000-0000-4000-8000-000000000010', '80300000-0000-4000-8000-000000000002',
    '80300000-0000-4000-8000-000000000101', 'save_condition', '{"clientId": "c1", "discount": 150}')
$sql$, 'attempt_changed');
select pg_temp.expect_refusal('another operation', $sql$
  select pg_temp.claim('80300000-0000-4000-8000-000000000010', '80300000-0000-4000-8000-000000000002',
    '80300000-0000-4000-8000-000000000101', 'save_offer', '{"clientId": "c1", "discount": 100}')
$sql$, 'attempt_changed');
select pg_temp.expect_refusal('another actor', $sql$
  select pg_temp.claim('80300000-0000-4000-8000-000000000010', '80300000-0000-4000-8000-000000000001',
    '80300000-0000-4000-8000-000000000101', 'save_condition', '{"clientId": "c1", "discount": 100}')
$sql$, 'attempt_changed');

-- An actor outside the organization claims nothing, and a missing part is no claim.
select pg_temp.expect_refusal('an outsider', $sql$
  select pg_temp.claim('80300000-0000-4000-8000-000000000010', '80300000-0000-4000-8000-000000000004',
    gen_random_uuid(), 'save_condition', '{}')
$sql$, 'not_authorized');
select pg_temp.expect_refusal('a claim without a request', $sql$
  select pg_temp.claim('80300000-0000-4000-8000-000000000010', '80300000-0000-4000-8000-000000000002',
    gen_random_uuid(), 'save_condition', null)
$sql$, 'invalid_input');
select pg_temp.expect_refusal('a claim without an operation', $sql$
  select pg_temp.claim('80300000-0000-4000-8000-000000000010', '80300000-0000-4000-8000-000000000002',
    gen_random_uuid(), '', '{}')
$sql$, 'invalid_input');
-- An operation is a function name, whatever its case: capitals name the same operation.
do $$
begin
  if pg_temp.claim('80300000-0000-4000-8000-000000000010', '80300000-0000-4000-8000-000000000002',
      '80300000-0000-4000-8000-000000000101', 'SAVE_CONDITION', '{"clientId": "c1", "discount": 100}')
    is distinct from false then
    raise exception 'an operation in capitals is another operation';
  end if;
end;
$$;
select pg_temp.expect_refusal('an operation that is no function name', $sql$
  select pg_temp.claim('80300000-0000-4000-8000-000000000010', '80300000-0000-4000-8000-000000000002',
    gen_random_uuid(), 'save condition', '{}')
$sql$, 'invalid_input');

-- Another organization's member claims the same key as its own attempt.
select pg_temp.claim('80300000-0000-4000-8000-000000000011', '80300000-0000-4000-8000-000000000004',
  '80300000-0000-4000-8000-000000000101', 'save_offer', '{"offer": 1}');

-- A write refused after its claim rolls the claim back: the key then takes another request.
do $$
begin
  begin
    perform pg_temp.claim('80300000-0000-4000-8000-000000000010', '80300000-0000-4000-8000-000000000002',
      '80300000-0000-4000-8000-000000000102', 'save_condition', '{"discount": 100}');
    raise exception 'client_archived';
  exception when raise_exception then
    if sqlerrm is distinct from 'client_archived' then raise; end if;
  end;
  perform pg_temp.claim('80300000-0000-4000-8000-000000000010', '80300000-0000-4000-8000-000000000002',
    '80300000-0000-4000-8000-000000000102', 'save_condition', '{"discount": 120}');
end;
$$;

reset role;
do $$
begin
  if (select array_agg(claim.operation || ':' || claim.actor_id order by claim.attempt_key)
      from app_private.write_attempts claim
      where claim.organization_id = '80300000-0000-4000-8000-000000000010')
    is distinct from array['save_condition:80300000-0000-4000-8000-000000000002',
      'save_condition:80300000-0000-4000-8000-000000000002'] then
    raise exception 'the organization holds other claims than its two attempts';
  end if;
  if (select array_agg(claim.operation || ':' || claim.actor_id) from app_private.write_attempts claim
      where claim.organization_id = '80300000-0000-4000-8000-000000000011')
    is distinct from array['save_offer:80300000-0000-4000-8000-000000000004'] then
    raise exception 'the other organization''s key is not its own claim';
  end if;
end;
$$;

-- A deleted actor's keys stay claimed: no other actor's repeat matches them.
delete from auth.users where id = '80300000-0000-4000-8000-000000000002';
set local role service_role;
select pg_temp.expect_refusal('another actor after the first one left', $sql$
  select pg_temp.claim('80300000-0000-4000-8000-000000000010', '80300000-0000-4000-8000-000000000001',
    '80300000-0000-4000-8000-000000000101', 'save_condition', '{"clientId": "c1", "discount": 100}')
$sql$, 'attempt_changed');
reset role;

rollback;
