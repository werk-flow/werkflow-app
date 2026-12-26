-- „Fotos vor der Fahrt“: Admin and Büro of a released organization create a customer's case, issue further
-- links and delete a case without an Anfrage. Links and codes are stored as hashes only, and no client role
-- reads them (migration 20271222120040_collect_photos_of_a_customer_before_the_visit.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('12760000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'photo-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('12760000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'photo-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('12760000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'photo-employee@example.test', '', now(), '{}',
 '{"first_name":"Lena","last_name":"Monteurin"}', now(), now()),
('12760000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'photo-outsider@example.test', '', now(), '{}',
 '{"first_name":"Otto","last_name":"Fremd"}', now(), now()),
('12760000-0000-4000-8000-000000000005', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'photo-unreleased@example.test', '', now(), '{}',
 '{"first_name":"Ute","last_name":"Ohne"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('12760000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH', '12760000-0000-4000-8000-000000000001', 'PHOSQL'),
('12760000-0000-4000-8000-000000000011', 'Fremde Haustechnik GmbH', '12760000-0000-4000-8000-000000000004', 'PHOSQO'),
('12760000-0000-4000-8000-000000000012', 'Haustechnik ohne Freigabe GmbH', '12760000-0000-4000-8000-000000000005', 'PHOSQU');
insert into public.organization_members (organization_id, user_id, role) values
('12760000-0000-4000-8000-000000000010', '12760000-0000-4000-8000-000000000002', 'buero'),
('12760000-0000-4000-8000-000000000010', '12760000-0000-4000-8000-000000000003', 'employee');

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
grant execute on function pg_temp.expect_refusal(text, text, text) to service_role;

-- Grants: a client role writes nothing, reads no release and no token, and of a case only its change notice.
do $$
declare
  v_role text;
  v_table text;
  v_function text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    foreach v_table in array array['public.automation_releases', 'public.photo_cases', 'public.photo_case_tokens'] loop
      if has_table_privilege(v_role, v_table, 'SELECT,INSERT,UPDATE,DELETE') then
        raise exception '% holds a privilege on the whole of %', v_role, v_table;
      end if;
    end loop;
    if has_any_column_privilege(v_role, 'public.automation_releases', 'SELECT')
      or has_any_column_privilege(v_role, 'public.photo_case_tokens', 'SELECT') then
      raise exception '% reads a release or a token', v_role;
    end if;
    foreach v_function in array array[
      'public.create_photo_case(uuid,uuid,uuid,text,text,text,text)',
      'public.issue_photo_case_link(uuid,uuid,uuid,text,text)',
      'public.delete_photo_case(uuid,uuid,uuid)'
    ] loop
      if has_function_privilege(v_role, v_function, 'EXECUTE') then
        raise exception '% can execute %', v_role, v_function;
      end if;
    end loop;
  end loop;
  if has_any_column_privilege('anon', 'public.photo_cases', 'SELECT') then
    raise exception 'anon reads a photo case';
  end if;
  if (select array_agg(attname::text order by attname) from pg_attribute
      where attrelid = 'public.photo_cases'::regclass and attnum > 0 and not attisdropped
        and has_column_privilege('authenticated', attrelid, attnum, 'SELECT'))
      is distinct from array['id', 'organization_id', 'updated_at'] then
    raise exception 'a signed-in session reads more of a photo case than its change notice';
  end if;
  if exists (select 1 from pg_class where oid in ('public.automation_releases'::regclass, 'public.photo_cases'::regclass,
      'public.photo_case_tokens'::regclass) and not relrowsecurity) then
    raise exception 'a photo case table runs without RLS';
  end if;
end;
$$;

set local role service_role;
insert into public.automation_releases (organization_id) values
('12760000-0000-4000-8000-000000000010'), ('12760000-0000-4000-8000-000000000011');

-- A hash as the server sends it, from a readable name.
create function pg_temp.hash(p_name text) returns text language sql as $$
  select encode(extensions.digest(p_name, 'sha256'), 'hex');
$$;
create function pg_temp.create_case(p_actor uuid, p_organization uuid, p_key uuid, p_name text, p_link text)
returns void language sql as $$
  select public.create_photo_case(p_actor, p_organization, p_key, p_name, ' ', pg_temp.hash(p_link), pg_temp.hash(p_link || '-code'));
$$;

-- Büro creates a case with a link for 14 days and a code for 24 hours.
select pg_temp.create_case('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
  '12760000-0000-4000-8000-000000000101', '  Erika Beispiel ', 'first');
create temp table ids on commit drop as
select photo_case.id from public.photo_cases photo_case
where photo_case.organization_id = '12760000-0000-4000-8000-000000000010';
do $$
declare
  v_case public.photo_cases;
begin
  select * into strict v_case from public.photo_cases photo_case where photo_case.id = (select id from ids)
    and photo_case.organization_id = '12760000-0000-4000-8000-000000000010';
  if v_case.customer_name is distinct from 'Erika Beispiel' or v_case.customer_phone is not null
    or v_case.created_by is distinct from '12760000-0000-4000-8000-000000000002'::uuid
    or num_nonnulls(v_case.link_opened_at, v_case.photos_at, v_case.checked_at, v_case.received_at, v_case.request_id) is distinct from 0 then
    raise exception 'the new case is not a trimmed one at its first stage: %', to_jsonb(v_case);
  end if;
  if (select jsonb_object_agg(token.kind, extract(epoch from token.expires_at - now()) / 3600)
      from public.photo_case_tokens token where token.organization_id = '12760000-0000-4000-8000-000000000010'
        and token.case_id = v_case.id) is distinct from '{"link": 336, "code": 24}'::jsonb then
    raise exception 'the link does not hold 14 days or the code not 24 hours';
  end if;
end;
$$;

-- A repeat under the same key is a further link for the same case: the reminder counts from it.
update public.photo_cases set link_issued_at = now() - interval '3 days'
where id = (select id from ids) and organization_id = '12760000-0000-4000-8000-000000000010';
select pg_temp.create_case('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
  '12760000-0000-4000-8000-000000000101', '  Erika Beispiel ', 'repeat');
do $$
begin
  if (select array_agg(photo_case.link_issued_at) from public.photo_cases photo_case
      where photo_case.organization_id = '12760000-0000-4000-8000-000000000010') is distinct from array[now()]
    or (select count(*) from public.photo_case_tokens token
      where token.organization_id = '12760000-0000-4000-8000-000000000010' and token.case_id = (select id from ids)) <> 4 then
    raise exception 'a repeated creation made a second case, no usable link or kept the old reminder time';
  end if;
end;
$$;
select pg_temp.expect_refusal('a repeat for another customer',
  $sql$select pg_temp.create_case('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
    '12760000-0000-4000-8000-000000000101', 'Max Anders', 'changed')$sql$, 'attempt_changed');

-- Only hashes are stored: a readable link or code is refused, and the same one never opens two cases.
select pg_temp.expect_refusal('a readable link',
  $sql$select public.create_photo_case('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
    gen_random_uuid(), 'Max Anders', null, 'ReadableLink', pg_temp.hash('readable-link-code'))$sql$, '23514');
select pg_temp.expect_refusal('a used link hash',
  $sql$select pg_temp.create_case('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
    gen_random_uuid(), 'Max Anders', 'first')$sql$, '23505');
select pg_temp.expect_refusal('a case without a name',
  $sql$select pg_temp.create_case('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
    gen_random_uuid(), '  ', 'unnamed')$sql$, '23514');

-- An employee, another organization's Admin and an organization without the release are refused by every
-- function; an own release opens no other organization's case.
create function pg_temp.expect_every_refusal(p_actor uuid, p_organization uuid, p_refusal text) returns void
language plpgsql as $$
begin
  perform pg_temp.expect_refusal(format('a further link by %s', p_actor), format(
    'select public.issue_photo_case_link(%L, %L, %L, pg_temp.hash(''x''), pg_temp.hash(''y''))',
    p_actor, p_organization, (select id from ids)), p_refusal);
  perform pg_temp.expect_refusal(format('a deletion by %s', p_actor), format(
    'select public.delete_photo_case(%L, %L, %L)', p_actor, p_organization, (select id from ids)), p_refusal);
  if p_refusal <> 'photo_case_not_found' then
    perform pg_temp.expect_refusal(format('a new case by %s', p_actor), format(
      'select pg_temp.create_case(%L, %L, gen_random_uuid(), ''Max Anders'', ''z'')', p_actor, p_organization), p_refusal);
  end if;
end;
$$;
select pg_temp.expect_every_refusal('12760000-0000-4000-8000-000000000003', '12760000-0000-4000-8000-000000000010',
  'not_authorized');
select pg_temp.expect_every_refusal('12760000-0000-4000-8000-000000000004', '12760000-0000-4000-8000-000000000010',
  'not_authorized');
select pg_temp.expect_every_refusal('12760000-0000-4000-8000-000000000005', '12760000-0000-4000-8000-000000000012',
  'automation_not_released');
select pg_temp.expect_every_refusal('12760000-0000-4000-8000-000000000004', '12760000-0000-4000-8000-000000000011',
  'photo_case_not_found');

-- A further link keeps the earlier ones and moves the time the reminder counts from.
update public.photo_cases set link_issued_at = now() - interval '3 days'
where id = (select id from ids) and organization_id = '12760000-0000-4000-8000-000000000010';
do $$
begin
  perform public.issue_photo_case_link('12760000-0000-4000-8000-000000000001', '12760000-0000-4000-8000-000000000010',
    (select id from ids), pg_temp.hash('further'), pg_temp.hash('further-code'));
  if (select photo_case.link_issued_at from public.photo_cases photo_case where photo_case.id = (select id from ids)
      and photo_case.organization_id = '12760000-0000-4000-8000-000000000010') is distinct from now()
    or (select count(*) from public.photo_case_tokens token
      where token.organization_id = '12760000-0000-4000-8000-000000000010' and token.expires_at > now()) <> 6 then
    raise exception 'a further link ended an earlier one or kept the old reminder time';
  end if;
end;
$$;

-- A sent case gets no further link, and one that became an Anfrage is not deleted.
reset role;
insert into public.client_requests (id, organization_id, summary) values
('12760000-0000-4000-8000-000000000201', '12760000-0000-4000-8000-000000000010', 'Heizung ausgefallen');
set local role service_role;
select pg_temp.expect_refusal('an Anfrage on an unsent case',
  $sql$update public.photo_cases set request_id = '12760000-0000-4000-8000-000000000201'
    where id = (select id from ids) and organization_id = '12760000-0000-4000-8000-000000000010'$sql$, '23514');
update public.photo_cases set received_at = now(), request_id = '12760000-0000-4000-8000-000000000201'
where id = (select id from ids) and organization_id = '12760000-0000-4000-8000-000000000010';
select pg_temp.expect_refusal('a further link on a sent case',
  $sql$select public.issue_photo_case_link('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
    (select id from ids), pg_temp.hash('late'), pg_temp.hash('late-code'))$sql$, 'photo_case_received');
select pg_temp.expect_refusal('a repeated creation of a sent case',
  $sql$select pg_temp.create_case('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
    '12760000-0000-4000-8000-000000000101', '  Erika Beispiel ', 'lateRepeat')$sql$, 'photo_case_received');
select pg_temp.expect_refusal('the deletion of a case with an Anfrage',
  $sql$select public.delete_photo_case('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
    (select id from ids))$sql$, 'photo_case_has_request');

-- A manager's session hears of its organization's cases; a field worker and another organization do not.
reset role;
create function pg_temp.rows_read_by(p_user uuid) returns bigint language plpgsql as $$
declare
  v_count bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(id) into v_count from public.photo_cases
  where organization_id::text like '12760000-0000-4000-8000-%';
  execute 'reset role';
  return v_count;
end;
$$;
do $$
begin
  if pg_temp.rows_read_by('12760000-0000-4000-8000-000000000001') is distinct from 1
    or pg_temp.rows_read_by('12760000-0000-4000-8000-000000000002') is distinct from 1 then
    raise exception 'Admin or Büro does not hear of its organization''s photo case';
  end if;
  if pg_temp.rows_read_by('12760000-0000-4000-8000-000000000003') is distinct from 0
    or pg_temp.rows_read_by('12760000-0000-4000-8000-000000000004') is distinct from 0 then
    raise exception 'a field worker or another organization reads a photo case';
  end if;
end;
$$;

-- Without its Anfrage the case can go, and its links and codes go with it.
delete from public.client_requests where id = '12760000-0000-4000-8000-000000000201'
  and organization_id = '12760000-0000-4000-8000-000000000010';
set local role service_role;
select public.delete_photo_case('12760000-0000-4000-8000-000000000002', '12760000-0000-4000-8000-000000000010',
  (select id from ids));
do $$
begin
  if exists (select 1 from public.photo_cases where organization_id = '12760000-0000-4000-8000-000000000010')
    or exists (select 1 from public.photo_case_tokens where organization_id = '12760000-0000-4000-8000-000000000010') then
    raise exception 'the deleted case left itself or a link';
  end if;
end;
$$;

-- Deleting an organization removes its release, cases and links.
select pg_temp.create_case('12760000-0000-4000-8000-000000000001', '12760000-0000-4000-8000-000000000010',
  gen_random_uuid(), 'Max Anders', 'cascade');
reset role;
delete from public.organizations where id = '12760000-0000-4000-8000-000000000010';
do $$
begin
  if exists (select 1 from public.photo_cases where organization_id = '12760000-0000-4000-8000-000000000010')
    or exists (select 1 from public.photo_case_tokens where organization_id = '12760000-0000-4000-8000-000000000010')
    or exists (select 1 from public.automation_releases where organization_id = '12760000-0000-4000-8000-000000000010') then
    raise exception 'the deleted organization left photo cases';
  end if;
end;
$$;

rollback;
