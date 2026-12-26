-- Account deletion requests (migration
-- 20271222120030_request_the_deletion_of_an_account.sql): only the service
-- role writes, no client role reads who asked or when, only the Admin's client
-- sees that a request exists, one request per member, and it ends with the
-- access or the membership. read_office_attention_sets returns the waiting
-- requests. The last block walks the way the page shows an Admin: the
-- organization goes, then their own login.
-- Runs inside one transaction against the local stack and rolls back.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('72500000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'deletion-owner@example.test', '', now(), '{}',
 '{"first_name":"Olga","last_name":"Owner"}', now(), now()),
('72500000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'deletion-buero@example.test', '', now(), '{}',
 '{"first_name":"Bea","last_name":"Büro"}', now(), now()),
('72500000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'deletion-employee@example.test', '', now(), '{}',
 '{"first_name":"Emil","last_name":"Employee"}', now(), now()),
('72500000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'deletion-foreign@example.test', '', now(), '{}',
 '{"first_name":"Fritz","last_name":"Fremd"}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code) values
('72500000-0000-4000-8000-000000000010', 'Deletion SQL', '72500000-0000-4000-8000-000000000001', 'DELSQL'),
('72500000-0000-4000-8000-000000000011', 'Deletion Foreign', '72500000-0000-4000-8000-000000000004', 'DELFRN');
insert into public.organization_members (organization_id, user_id, role) values
('72500000-0000-4000-8000-000000000010', '72500000-0000-4000-8000-000000000002', 'buero'),
('72500000-0000-4000-8000-000000000010', '72500000-0000-4000-8000-000000000003', 'employee');

-- Grants.
do $$
declare
  requests constant regclass := 'public.account_deletion_requests';
begin
  if has_any_column_privilege('anon', requests, 'SELECT,INSERT,UPDATE,REFERENCES')
    or has_table_privilege('anon', requests, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then
    raise exception 'anon holds a privilege on account_deletion_requests';
  end if;
  if not has_column_privilege('authenticated', requests, 'id', 'SELECT')
    or not has_column_privilege('authenticated', requests, 'organization_id', 'SELECT')
    or has_column_privilege('authenticated', requests, 'user_id', 'SELECT')
    or has_column_privilege('authenticated', requests, 'requested_at', 'SELECT')
    or has_any_column_privilege('authenticated', requests, 'INSERT,UPDATE,REFERENCES')
    or has_table_privilege('authenticated', requests, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then
    raise exception 'authenticated must read only the ids of account_deletion_requests';
  end if;
  if has_table_privilege('service_role', requests, 'UPDATE')
    or not has_table_privilege('service_role', requests, 'SELECT')
    or not has_table_privilege('service_role', requests, 'INSERT')
    or not has_table_privilege('service_role', requests, 'DELETE') then
    raise exception 'service_role must read, insert and delete account_deletion_requests, never update';
  end if;
  if not (select relrowsecurity from pg_class where oid = requests) then
    raise exception 'account_deletion_requests has no row level security';
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'account_deletion_requests'
  ) then raise exception 'account_deletion_requests is missing from the Realtime publication'; end if;
end;
$$;

-- One request per member and organization, and only a member can ask.
set local role service_role;
insert into public.account_deletion_requests (organization_id, user_id) values
('72500000-0000-4000-8000-000000000010', '72500000-0000-4000-8000-000000000002'),
('72500000-0000-4000-8000-000000000010', '72500000-0000-4000-8000-000000000003');
do $$
begin
  begin
    insert into public.account_deletion_requests (organization_id, user_id) values
    ('72500000-0000-4000-8000-000000000010', '72500000-0000-4000-8000-000000000003');
    raise exception 'a second request of the same member was accepted';
  exception when unique_violation then null;
  end;
  begin
    insert into public.account_deletion_requests (organization_id, user_id) values
    ('72500000-0000-4000-8000-000000000011', '72500000-0000-4000-8000-000000000003');
    raise exception 'a request in an organization without the membership was accepted';
  exception when foreign_key_violation then null;
  end;
end;
$$;
reset role;

-- Row visibility, as the Data API roles meet it: only the Admin of the
-- organization, not Büro, the requester or a foreign Admin.
set local role authenticated;
do $$
declare
  reader record;
begin
  for reader in select * from (values
    ('the Admin', '72500000-0000-4000-8000-000000000001', 2),
    ('Büro', '72500000-0000-4000-8000-000000000002', 0),
    ('the employee', '72500000-0000-4000-8000-000000000003', 0),
    ('a foreign Admin', '72500000-0000-4000-8000-000000000004', 0)
  ) expected (label, user_id, visible) loop
    perform set_config('request.jwt.claim.sub', reader.user_id, true);
    if (
      select count(id) from public.account_deletion_requests
      where organization_id in ('72500000-0000-4000-8000-000000000010', '72500000-0000-4000-8000-000000000011')
    ) is distinct from reader.visible then
      raise exception '% does not see exactly % requests', reader.label, reader.visible;
    end if;
  end loop;
end;
$$;
reset role;

-- The pending set names who waits, never a foreign organization's, and leaves
-- out a member whose access has ended.
create function pg_temp.waiting(p_organization_id uuid) returns text
language sql as $$
  select coalesce(string_agg(entry ->> 'first_name', ',' order by entry ->> 'first_name'), '')
  from jsonb_array_elements(public.read_office_attention_sets(
    p_organization_id, '72500000-0000-4000-8000-000000000001', 50) -> 'account_deletion_requests') entry
$$;
do $$
begin
  if pg_temp.waiting('72500000-0000-4000-8000-000000000010') is distinct from 'Bea,Emil' then
    raise exception 'the waiting requests are %', pg_temp.waiting('72500000-0000-4000-8000-000000000010');
  end if;
  if pg_temp.waiting('72500000-0000-4000-8000-000000000011') is distinct from '' then
    raise exception 'a foreign organization received account deletion requests';
  end if;
end;
$$;

-- The migration replaces read_office_attention_sets. attention_pending_sets.sql checks the three plan settings
-- of every version; this is the fourth setting a rewrite has to carry on.
do $$
begin
  if (
    select proconfig @> array['search_path=""'] from pg_proc
    where oid = 'public.read_office_attention_sets(uuid, uuid, integer)'::regprocedure
  ) is distinct from true then raise exception 'read_office_attention_sets lost its empty search_path'; end if;
end;
$$;

-- A request is deleted when the access ends, so a reactivation brings none back. A suspension keeps it, and so
-- does the end in another organization.
create function pg_temp.asked(p_organization_id uuid, p_user_id uuid) returns boolean
language sql as $$
  select exists (
    select 1 from public.account_deletion_requests
    where organization_id = p_organization_id and user_id = p_user_id
  )
$$;
insert into public.organization_members (organization_id, user_id, role) values
('72500000-0000-4000-8000-000000000011', '72500000-0000-4000-8000-000000000003', 'employee');
insert into public.account_deletion_requests (organization_id, user_id) values
('72500000-0000-4000-8000-000000000011', '72500000-0000-4000-8000-000000000003');
do $$
declare
  org constant uuid := '72500000-0000-4000-8000-000000000010';
  other_org constant uuid := '72500000-0000-4000-8000-000000000011';
  owner_id constant uuid := '72500000-0000-4000-8000-000000000001';
  buero constant uuid := '72500000-0000-4000-8000-000000000002';
  employee constant uuid := '72500000-0000-4000-8000-000000000003';
  buero_record constant uuid := (
    select id from public.employee_records where organization_id = org and user_id = buero);
  employee_record constant uuid := (
    select id from public.employee_records where organization_id = org and user_id = employee);
begin
  perform public.set_personnel_access_transition(owner_id, org, employee_record, 0, 'end_access',
    clock_timestamp(), 'Austritt', gen_random_uuid(), repeat('a', 64));
  if pg_temp.asked(org, employee) is distinct from false then
    raise exception 'a request outlived the ended access';
  end if;
  if pg_temp.waiting(org) is distinct from 'Bea' then
    raise exception 'after an ended access % wait', pg_temp.waiting(org);
  end if;
  -- Stands for a request sent at the same moment as the end that committed just after it.
  insert into public.account_deletion_requests (organization_id, user_id) values (org, employee);
  perform public.set_personnel_access_transition(owner_id, org, employee_record, 1, 'reactivate',
    clock_timestamp(), 'Rückkehr', gen_random_uuid(), repeat('b', 64));
  if pg_temp.asked(org, employee) is distinct from false then
    raise exception 'a reactivation kept a request that came just after the end';
  end if;
  if pg_temp.asked(other_org, employee) is distinct from true then
    raise exception 'an ended access deleted the request in another organization';
  end if;

  perform public.set_personnel_access_transition(owner_id, org, buero_record, 0, 'suspend_now',
    clock_timestamp(), 'Pause', gen_random_uuid(), repeat('c', 64));
  perform public.set_personnel_access_transition(owner_id, org, buero_record, 1, 'reactivate',
    clock_timestamp(), 'Rückkehr', gen_random_uuid(), repeat('d', 64));
  if pg_temp.asked(org, buero) is distinct from true then
    raise exception 'a suspension deleted the request';
  end if;

  -- An end planned for a day that has come: nothing is written on that day, so the row is still there and the
  -- read decides. The function refuses a new planned end, so the test writes it. The reactivation first writes the
  -- due end, and the request goes.
  update public.personnel_access_lifecycles
  set scheduled_state = 'ended', scheduled_for = now() - interval '1 minute' where employee_record_id = buero_record;
  if pg_temp.asked(org, buero) is distinct from true then
    raise exception 'the planned end deleted the request before it was written';
  end if;
  if pg_temp.waiting(org) is distinct from '' then
    raise exception 'a request whose access has ended still waits: %', pg_temp.waiting(org);
  end if;
  perform public.set_personnel_access_transition(owner_id, org, buero_record, 2, 'reactivate',
    clock_timestamp(), 'Rückkehr', gen_random_uuid(), repeat('e', 64));
  if pg_temp.asked(org, buero) is distinct from false then
    raise exception 'a reactivation after a due planned end kept the old request';
  end if;
end;
$$;
-- Deleting a login clears updated_by as supabase_auth_admin, which reads no personnel record. The test role cannot
-- become that role, so this holds the setting instead of the deletion.
do $$ begin
  if (
    select prosecdef from pg_proc where oid = 'app_private.settle_account_deletion_request()'::regprocedure
  ) is distinct from true then raise exception 'settle_account_deletion_request does not run as its owner'; end if;
  if has_function_privilege('service_role', 'app_private.settle_account_deletion_request()', 'execute')
    or has_function_privilege('authenticated', 'app_private.settle_account_deletion_request()', 'execute')
    or has_function_privilege('anon', 'app_private.settle_account_deletion_request()', 'execute')
  then raise exception 'settle_account_deletion_request is executable'; end if;
end $$;

-- Both ask again. The request ends with the membership.
insert into public.account_deletion_requests (organization_id, user_id) values
('72500000-0000-4000-8000-000000000010', '72500000-0000-4000-8000-000000000002'),
('72500000-0000-4000-8000-000000000010', '72500000-0000-4000-8000-000000000003');
delete from public.organization_members
where organization_id = '72500000-0000-4000-8000-000000000010'
  and user_id = '72500000-0000-4000-8000-000000000002';
do $$
begin
  if exists (
    select 1 from public.account_deletion_requests where user_id = '72500000-0000-4000-8000-000000000002'
  ) then raise exception 'a request outlived its membership'; end if;
end;
$$;

-- The Admin's way: with a customer, a job and a request of a member on record,
-- but nothing the company has to keep, the organization goes and then the login.
insert into public.clients (id, organization_id, name) values
('72500000-0000-4000-8000-000000000020', '72500000-0000-4000-8000-000000000010', 'Kundin');
insert into public.jobs (organization_id, title, job_number, created_by) values
('72500000-0000-4000-8000-000000000010', 'Bad', 'DEL-0001', '72500000-0000-4000-8000-000000000001');
do $$
declare
  org constant uuid := '72500000-0000-4000-8000-000000000010';
  owner_id constant uuid := '72500000-0000-4000-8000-000000000001';
begin
  -- The owner trigger and the key of organizations.admin_id both refuse; which one comes first depends on
  -- the order in which the database created them.
  begin
    delete from auth.users where id = owner_id;
    raise exception 'an Admin login was deleted while the organization exists';
  exception
    when foreign_key_violation then null;
    when raise_exception then
      if sqlerrm <> 'organization_owner_is_protected' then raise; end if;
  end;
  perform public.delete_organization(org, owner_id, 'Deletion SQL');
  if exists (select 1 from public.account_deletion_requests where organization_id = org) then
    raise exception 'a request outlived its organization';
  end if;
  delete from auth.users where id = owner_id;
  if exists (select 1 from auth.users where id = owner_id)
    or exists (select 1 from public.profiles where id = owner_id) then
    raise exception 'the login of an Admin without an organization stayed';
  end if;
end;
$$;

rollback;
