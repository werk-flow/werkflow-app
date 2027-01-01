-- P1-01, P1-02 and P1-10: customer records, requests and relationship data are
-- readable by admin and Büro of the owning organization only. Employees and
-- other organizations read none of them. A contact exception sent again under
-- its retry key adds no second history entry. Only an Admin or Büro member with
-- current access takes over a follow-up; one who lost it keeps those they have.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('10100000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'customer-sql-admin@example.test', '', now(), '{}',
 '{"first_name":"Admin","last_name":"Kunden"}', now(), now()),
('10100000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'customer-sql-buero@example.test', '', now(), '{}',
 '{"first_name":"Büro","last_name":"Kunden"}', now(), now()),
('10100000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'customer-sql-employee@example.test', '', now(), '{}',
 '{"first_name":"Employee","last_name":"Kunden"}', now(), now()),
('10100000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'customer-sql-outsider@example.test', '', now(), '{}',
 '{"first_name":"Outsider","last_name":"Kunden"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('10100000-0000-0000-0000-000000000010', 'Customer SQL',
 '10100000-0000-0000-0000-000000000001', 'CUSTSQL'),
('10100000-0000-0000-0000-000000000011', 'Customer SQL Other',
 '10100000-0000-0000-0000-000000000004', 'CUSTSQLOTHER');

insert into public.organization_members (organization_id, user_id, role) values
('10100000-0000-0000-0000-000000000010', '10100000-0000-0000-0000-000000000002', 'buero'),
('10100000-0000-0000-0000-000000000010', '10100000-0000-0000-0000-000000000003', 'employee');

insert into public.clients (id, organization_id, name) values
('10100000-0000-0000-0000-000000000020', '10100000-0000-0000-0000-000000000010', 'SQL Kunde');
insert into public.client_contacts (id, organization_id, client_id, name, phone) values
('10100000-0000-0000-0000-000000000021', '10100000-0000-0000-0000-000000000010',
 '10100000-0000-0000-0000-000000000020', 'SQL Ansprechpartnerin', '+49 30 101');
insert into public.client_sites (id, organization_id, client_id, name, city) values
('10100000-0000-0000-0000-000000000022', '10100000-0000-0000-0000-000000000010',
 '10100000-0000-0000-0000-000000000020', 'SQL Heizraum', 'Berlin');
insert into public.client_requests (id, organization_id, client_id, summary) values
('10100000-0000-0000-0000-000000000023', '10100000-0000-0000-0000-000000000010',
 '10100000-0000-0000-0000-000000000020', 'SQL Anfrage');
insert into public.client_follow_ups (
  id, organization_id, client_id, title, owner_user_id, due_at, created_by, updated_by
) values (
  '10100000-0000-0000-0000-000000000024', '10100000-0000-0000-0000-000000000010',
  '10100000-0000-0000-0000-000000000020', 'SQL Rückruf',
  '10100000-0000-0000-0000-000000000002', '2026-09-01T08:00:00Z',
  '10100000-0000-0000-0000-000000000001', '10100000-0000-0000-0000-000000000001'
);
insert into public.client_follow_up_events (
  organization_id, client_id, follow_up_id, event_type, actor_id
) values (
  '10100000-0000-0000-0000-000000000010', '10100000-0000-0000-0000-000000000020',
  '10100000-0000-0000-0000-000000000024', 'created', '10100000-0000-0000-0000-000000000001'
);
insert into public.client_communication_settings (
  organization_id, client_id, preferred_contact_id, preferred_channel, created_by, updated_by
) values (
  '10100000-0000-0000-0000-000000000010', '10100000-0000-0000-0000-000000000020',
  '10100000-0000-0000-0000-000000000021', 'phone',
  '10100000-0000-0000-0000-000000000001', '10100000-0000-0000-0000-000000000001'
);
insert into public.client_communication_preferences (
  id, organization_id, client_id, contact_id, channel, purpose, state, created_by, updated_by
) values (
  '10100000-0000-0000-0000-000000000025', '10100000-0000-0000-0000-000000000010',
  '10100000-0000-0000-0000-000000000020', '10100000-0000-0000-0000-000000000021',
  'email', 'appointment_service', 'disallowed',
  '10100000-0000-0000-0000-000000000001', '10100000-0000-0000-0000-000000000001'
);
insert into public.client_communication_preference_events (
  organization_id, client_id, preference_id, event_type, actor_id
) values (
  '10100000-0000-0000-0000-000000000010', '10100000-0000-0000-0000-000000000020',
  '10100000-0000-0000-0000-000000000025', 'preference_created',
  '10100000-0000-0000-0000-000000000001'
);

create function pg_temp.visible_customer_counts() returns jsonb language plpgsql as $$
declare
  table_name text;
  visible_count bigint;
  result jsonb := '{}'::jsonb;
begin
  foreach table_name in array array[
    'clients',
    'client_contacts',
    'client_sites',
    'client_requests',
    'client_follow_ups',
    'client_follow_up_events',
    'client_communication_settings',
    'client_communication_preferences',
    'client_communication_preference_events'
  ] loop
    execute format('select count(*) from public.%I where organization_id = $1', table_name)
      into visible_count using '10100000-0000-0000-0000-000000000010'::uuid;
    result := result || jsonb_build_object(table_name, visible_count);
  end loop;
  return result;
end;
$$;
grant execute on function pg_temp.visible_customer_counts() to authenticated;

create temporary table customer_visibility (viewer text primary key, counts jsonb not null);
grant select, insert on customer_visibility to authenticated;

set local role authenticated;

select set_config('request.jwt.claim.sub', '10100000-0000-0000-0000-000000000001', true);
insert into customer_visibility values ('admin', pg_temp.visible_customer_counts());
select set_config('request.jwt.claim.sub', '10100000-0000-0000-0000-000000000002', true);
insert into customer_visibility values ('buero', pg_temp.visible_customer_counts());
select set_config('request.jwt.claim.sub', '10100000-0000-0000-0000-000000000003', true);
insert into customer_visibility values ('employee', pg_temp.visible_customer_counts());
select set_config('request.jwt.claim.sub', '10100000-0000-0000-0000-000000000004', true);
insert into customer_visibility values ('outsider', pg_temp.visible_customer_counts());

reset role;

do $$
declare
  admin_counts jsonb := (select counts from customer_visibility where viewer = 'admin');
  entry record;
begin
  for entry in select key, value from jsonb_each(admin_counts) loop
    if entry.value::bigint < 1 then
      raise exception 'admin cannot read own-organization % rows', entry.key;
    end if;
  end loop;
  if (select counts from customer_visibility where viewer = 'buero') is distinct from admin_counts then
    raise exception 'Büro does not read the same customer relationship rows as admin: %',
      (select counts from customer_visibility where viewer = 'buero');
  end if;
  for entry in
    select viewer, key, value from customer_visibility, jsonb_each(counts)
    where viewer in ('employee', 'outsider')
  loop
    if entry.value::bigint is distinct from 0 then
      raise exception '% can read % customer relationship rows of %', entry.viewer, entry.value, entry.key;
    end if;
  end loop;
end;
$$;

-- A reasoned contact exception under a retry key.
insert into public.clients (id, organization_id, name) values
('10100000-0000-0000-0000-000000000030', '10100000-0000-0000-0000-000000000011', 'SQL Fremdkunde');

do $$
declare
  signature constant text :=
    'public.record_client_communication_exception(uuid,uuid,uuid,text,text,jsonb,text,uuid,uuid)';
begin
  if (select count(*) from pg_proc
      where pronamespace = 'public'::regnamespace and proname = 'record_client_communication_exception')
    is distinct from 1::bigint then
    raise exception 'a second version of the contact exception function makes the call ambiguous';
  end if;
  if has_function_privilege('anon', signature, 'EXECUTE')
    or has_function_privilege('authenticated', signature, 'EXECUTE')
    or not has_function_privilege('service_role', signature, 'EXECUTE') then
    raise exception 'another role than the server records a contact exception';
  end if;
end;
$$;

-- One call for the first organization's customer by its Büro, unless a parameter names another.
create function pg_temp.record_exception(
  p_key uuid,
  p_reason text default 'Notdienst',
  p_warnings jsonb default '["disallowed_channel"]',
  p_channel text default 'phone',
  p_contact uuid default null,
  p_actor uuid default '10100000-0000-0000-0000-000000000002',
  p_organization uuid default '10100000-0000-0000-0000-000000000010',
  p_client uuid default '10100000-0000-0000-0000-000000000020',
  p_purpose text default 'appointment_service'
) returns void language sql as $$
  select public.record_client_communication_exception(
    p_organization_id => p_organization, p_client_id => p_client, p_contact_id => p_contact,
    p_channel => p_channel, p_purpose => p_purpose, p_warnings => p_warnings,
    p_reason => p_reason, p_actor_id => p_actor, p_attempt_key => p_key);
$$;
-- The refusal of a call, or null when it answered.
create function pg_temp.exception_refusal(p_statement text) returns text language plpgsql as $$
begin
  execute p_statement;
  return null;
exception when raise_exception then
  return sqlerrm;
end;
$$;
create function pg_temp.recorded_exceptions(p_organization uuid default '10100000-0000-0000-0000-000000000010')
returns bigint language sql as $$
  select count(*) from public.client_communication_preference_events
  where organization_id = p_organization and event_type = 'exception_acknowledged';
$$;
grant execute on function pg_temp.record_exception, pg_temp.exception_refusal, pg_temp.recorded_exceptions
to service_role;

set local role service_role;
do $$
declare
  first_key constant uuid := '10100000-0000-4000-8000-000000000101';
  free_key constant uuid := '10100000-0000-4000-8000-000000000102';
  other_organization constant uuid := '10100000-0000-0000-0000-000000000011';
  refused record;
begin
  -- The same exception twice. In between a colleague lifted the preference, so the repeat has no warning.
  perform pg_temp.record_exception(first_key);
  perform pg_temp.record_exception(first_key);
  if pg_temp.recorded_exceptions() is distinct from 1::bigint then
    raise exception 'a repeated contact exception is in the history % times', pg_temp.recorded_exceptions();
  end if;
  perform pg_temp.record_exception(first_key, p_warnings => '[]');
  perform pg_temp.record_exception(first_key, p_warnings => '["do_not_contact"]');
  if (select jsonb_agg(event_payload -> 'warnings') from public.client_communication_preference_events
      where organization_id = '10100000-0000-0000-0000-000000000010' and event_type = 'exception_acknowledged')
    is distinct from '[["disallowed_channel"]]'::jsonb then
    raise exception 'a repeat after the preference changed did not leave the first entry alone';
  end if;

  for refused in select * from (values
    ('another reason under the key', format('select pg_temp.record_exception(%L, %L)', first_key, 'Rückfrage'),
      'attempt_changed'),
    ('another channel under the key',
      format('select pg_temp.record_exception(%L, p_channel => %L)', first_key, 'email'), 'attempt_changed'),
    ('another Ansprechpartner under the key', format('select pg_temp.record_exception(%L, p_contact => %L)',
      first_key, '10100000-0000-0000-0000-000000000021'), 'attempt_changed'),
    ('another customer under the key', format('select pg_temp.record_exception(%L, p_client => %L)',
      first_key, '10100000-0000-0000-0000-000000000030'), 'attempt_changed'),
    ('another purpose under the key',
      format('select pg_temp.record_exception(%L, p_purpose => %L)', first_key, 'marketing'), 'attempt_changed'),
    ('another person under the key', format('select pg_temp.record_exception(%L, p_actor => %L)',
      first_key, '10100000-0000-0000-0000-000000000001'), 'attempt_changed'),
    ('an employee with the key', format('select pg_temp.record_exception(%L, p_actor => %L)',
      first_key, '10100000-0000-0000-0000-000000000003'),
      'P1-10 actor is not an active manager in the organization'),
    ('another organization''s admin with the key', format('select pg_temp.record_exception(%L, p_actor => %L)',
      first_key, '10100000-0000-0000-0000-000000000004'),
      'P1-10 actor is not an active manager in the organization'),
    ('another organization on this customer',
      format('select pg_temp.record_exception(%L, p_actor => %L, p_organization => %L)',
        first_key, '10100000-0000-0000-0000-000000000004', other_organization),
      'communication exception customer mismatch'),
    ('a first exception without a warning',
      format('select pg_temp.record_exception(%L, p_warnings => %L)', free_key, '[]'), 'exception_not_required')
  ) as calls(label, statement, refusal) loop
    if pg_temp.exception_refusal(refused.statement) is distinct from refused.refusal then
      raise exception '% was not refused with %', refused.label, refused.refusal;
    end if;
  end loop;
  if pg_temp.recorded_exceptions() is distinct from 1::bigint then
    raise exception 'a refused contact exception changed the history';
  end if;

  -- The same key in another organization is its own attempt and finds nothing of the first one.
  perform pg_temp.record_exception(first_key, p_actor => '10100000-0000-0000-0000-000000000004',
    p_organization => other_organization, p_client => '10100000-0000-0000-0000-000000000030');
  if pg_temp.recorded_exceptions(other_organization) is distinct from 1::bigint
    or pg_temp.recorded_exceptions() is distinct from 1::bigint then
    raise exception 'a retry key reached another organization''s contact exception';
  end if;

  -- A refused call leaves its key free.
  perform pg_temp.record_exception(free_key);
  if pg_temp.recorded_exceptions() is distinct from 2::bigint then
    raise exception 'a refused contact exception kept its retry key';
  end if;

  -- The previous release names no key: each of its calls records.
  for counter in 1..2 loop
    perform public.record_client_communication_exception(
      p_organization_id => '10100000-0000-0000-0000-000000000010',
      p_client_id => '10100000-0000-0000-0000-000000000020', p_contact_id => null, p_channel => 'phone',
      p_purpose => 'appointment_service', p_warnings => '["disallowed_channel"]', p_reason => 'Notdienst',
      p_actor_id => '10100000-0000-0000-0000-000000000002');
  end loop;
  if pg_temp.recorded_exceptions() is distinct from 4::bigint then
    raise exception 'a contact exception without a retry key was not recorded each time';
  end if;
end;
$$;
reset role;

-- Who may take over a follow-up. The Büro member has access at first, then loses it in each of the three ways.
create function pg_temp.owned_follow_up(
  p_owner uuid, p_follow_up uuid default null, p_title text default 'SQL Nachfassen'
) returns uuid language sql as $$
  select case when p_follow_up is null
    then (public.create_client_follow_up('10100000-0000-0000-0000-000000000010',
      '10100000-0000-0000-0000-000000000020', p_title, null, p_owner, '2026-09-01T08:00:00Z', null, null,
      '10100000-0000-0000-0000-000000000001')).id
    else (public.update_client_follow_up(p_follow_up, '10100000-0000-0000-0000-000000000010',
      p_title, null, p_owner, '2026-09-01T08:00:00Z', null, null,
      '10100000-0000-0000-0000-000000000001')).id end;
$$;
create function pg_temp.move_follow_up(p_follow_up uuid, p_status text) returns text language sql as $$
  select (public.transition_client_follow_up(p_follow_up, '10100000-0000-0000-0000-000000000010', p_status, null,
    '10100000-0000-0000-0000-000000000001', 'Geprüft')).status;
$$;
create function pg_temp.follow_up_writes() returns jsonb language sql as $$
  select jsonb_build_array(
    (select count(*) from public.client_follow_ups where organization_id = '10100000-0000-0000-0000-000000000010'),
    (select count(*) from public.client_follow_up_events
      where organization_id = '10100000-0000-0000-0000-000000000010'));
$$;
-- Both ways to become the owner are refused and write nothing.
create function pg_temp.expect_no_takeover(p_label text, p_owner uuid, p_follow_up uuid)
returns void language plpgsql as $$
declare
  v_before jsonb := pg_temp.follow_up_writes();
  v_create text := pg_temp.exception_refusal(format('select pg_temp.owned_follow_up(%L)', p_owner));
  v_change text := pg_temp.exception_refusal(format('select pg_temp.owned_follow_up(%L, %L)', p_owner, p_follow_up));
begin
  if v_create is distinct from 'owner_not_found' or v_change is distinct from 'owner_not_found' then
    raise exception '% takes over a follow-up: new %, changed %', p_label, v_create, v_change;
  end if;
  if pg_temp.follow_up_writes() is distinct from v_before then
    raise exception 'a refused owner (%) changed a follow-up or its history', p_label;
  end if;
end;
$$;
grant execute on function pg_temp.owned_follow_up, pg_temp.move_follow_up, pg_temp.follow_up_writes,
  pg_temp.expect_no_takeover to service_role;

-- One save and one history entry per change, even if the answer never arrives.
insert into public.clients (id, organization_id, name) values
('10100000-0000-0000-0000-000000000025', '10100000-0000-0000-0000-000000000010', 'SQL Nachbarkunde');
insert into public.client_sites (id, organization_id, client_id, name, city) values
('10100000-0000-0000-0000-000000000026', '10100000-0000-0000-0000-000000000010',
 '10100000-0000-0000-0000-000000000025', 'SQL Nachbarhaus', 'Berlin');
set local role service_role;
do $$
declare
  org constant uuid := '10100000-0000-0000-0000-000000000010';
  customer constant uuid := '10100000-0000-0000-0000-000000000020';
  other_customer constant uuid := '10100000-0000-0000-0000-000000000030';
  manager constant uuid := '10100000-0000-0000-0000-000000000001';
  office constant uuid := '10100000-0000-0000-0000-000000000002';
  worker constant uuid := '10100000-0000-0000-0000-000000000003';
  outsider constant uuid := '10100000-0000-0000-0000-000000000004';
  attempt constant uuid := '10100000-0000-4000-8000-000000000103';
  free_key constant uuid := '10100000-0000-4000-8000-000000000104';
  due constant timestamptz := '2037-09-01T08:00:00Z';
  site constant uuid := '10100000-0000-0000-0000-000000000022';
  neighbor_site constant uuid := '10100000-0000-0000-0000-000000000026';
  payload constant jsonb := jsonb_build_object('title', ' Delta ', 'owner_user_id', office, 'due_at', due,
    'source_type', 'site', 'source_id', site);
  signature constant text := 'public.create_client_follow_up_once(uuid,uuid,uuid,uuid,jsonb)';
  saved public.client_follow_ups;
  repeated public.client_follow_ups;
  refused record;
  target text;
begin
  if has_function_privilege('anon', signature, 'EXECUTE')
    or has_function_privilege('authenticated', signature, 'EXECUTE') then
    raise exception 'a browser role can create a follow-up under a retry key';
  end if;
  saved := public.create_client_follow_up_once(org, manager, attempt, customer, payload);
  repeated := public.create_client_follow_up_once(org, manager, attempt, customer, payload);
  if saved.id is distinct from attempt or saved.title is distinct from 'Delta'
    or repeated is distinct from saved or pg_temp.follow_up_writes() is distinct from '[2,2]'::jsonb then
    raise exception 'a repeated follow-up did not leave one new row and one event under its key';
  end if;
  if (saved.source_type, saved.source_id) is distinct from ('site'::text, site)
    or (select event_payload from public.client_follow_up_events
        where organization_id = org and follow_up_id = attempt and event_type = 'created') is distinct from
      jsonb_build_object('ownerUserId', office, 'dueAt', due, 'sourceType', 'site', 'sourceId', site) then
    raise exception 'a follow-up lost its source in the row or in its history';
  end if;

  for refused in select * from (values
    (manager, attempt, customer, payload || '{"note":"Delta"}', 'attempt_changed'),
    (manager, attempt, other_customer, payload, 'attempt_changed'),
    (office, attempt, customer, payload, 'attempt_changed'),
    (worker, attempt, customer, payload, 'not_authorized'),
    (outsider, free_key, customer, payload, 'not_authorized'),
    (manager, free_key, other_customer, payload, 'follow-up customer organization mismatch'),
    (manager, free_key, customer, jsonb_set(payload, '{source_id}', to_jsonb(neighbor_site)),
      'follow-up site source mismatch')
  ) as calls(actor, key, client, input, refusal) loop
    if pg_temp.exception_refusal(format('select public.create_client_follow_up_once(%L,%L,%L,%L,%L)',
      org, refused.actor, refused.key, refused.client, refused.input)) is distinct from refused.refusal then
      raise exception 'follow-up for % by % with % was not refused with %',
        refused.client, refused.actor, refused.input, refused.refusal;
    end if;
  end loop;

  saved := public.update_client_follow_up(attempt, org, 'Delta', 'Beta', office, due, null, null, office);
  repeated := public.update_client_follow_up(attempt, org, ' Delta ', ' Beta ', office, due, null, null, office);
  if saved.note is distinct from 'Beta' or repeated is distinct from saved
    or pg_temp.follow_up_writes() is distinct from '[2,3]'::jsonb then
    raise exception 'a changed follow-up and its repeat did not write exactly one update';
  end if;
  perform public.update_client_follow_up(attempt, org, 'Delta', 'Beta', office, due, null, null, office, 'Review');
  if pg_temp.follow_up_writes() is distinct from '[2,4]'::jsonb then
    raise exception 'a reasoned follow-up update lost its history entry';
  end if;

  foreach target in array array['completed', 'cancelled'] loop
    if target = 'cancelled' then
      perform public.transition_client_follow_up(attempt, org, 'open', null, office, 'Review');
    end if;
    saved := public.transition_client_follow_up(attempt, org, target, 'Done', office);
    repeated := public.transition_client_follow_up(attempt, org, target, ' Done ', office);
    if saved.status is distinct from target or repeated is distinct from saved
      or public.create_client_follow_up_once(org, manager, attempt, customer, payload) is distinct from saved
      or (select count(*) from public.client_follow_up_events
          where organization_id = org and follow_up_id = attempt and event_type = target) is distinct from 1 then
      raise exception 'a repeated % or create changed the saved follow-up or its history', target;
    end if;
    for refused in select * from (values
      (manager, target, 'Done', null),
      (office, target, 'Other', null),
      (office, target, 'Done', 'Review'),
      (office, case target when 'cancelled' then 'completed' else 'cancelled' end, 'Done', null)
    ) as calls(actor, status, note, reason) loop
      if pg_temp.exception_refusal(format('select public.transition_client_follow_up(%L,%L,%L,%L,%L,%L)',
        attempt, org, refused.status, refused.note, refused.actor, refused.reason))
        is distinct from 'only open follow-ups can be completed or cancelled' then
        raise exception 'a different transition passed on a % follow-up: %', target, refused;
      end if;
    end loop;
  end loop;
end;
$$;
reset role;

create temporary table follow_up_owner (of_office uuid not null, of_admin uuid not null);
grant select, insert on follow_up_owner to service_role;
insert into public.clients (id, organization_id, name) values
('10100000-0000-0000-0000-000000000026', '10100000-0000-0000-0000-000000000011', 'SQL Kunde der anderen Organisation');

set local role service_role;
do $$
declare
  v_admin constant uuid := '10100000-0000-0000-0000-000000000001';
  v_office constant uuid := '10100000-0000-0000-0000-000000000002';
  v_of_office uuid := pg_temp.owned_follow_up(v_office);
  v_of_admin uuid := pg_temp.owned_follow_up(v_office);
begin
  perform pg_temp.owned_follow_up(v_admin, v_of_admin);
  insert into follow_up_owner values (v_of_office, v_of_admin);
  if (select array_agg(owner_user_id order by owner_user_id) from public.client_follow_ups
      where organization_id = '10100000-0000-0000-0000-000000000010' and id in (v_of_office, v_of_admin))
    is distinct from array[v_admin, v_office] then
    raise exception 'an Admin or Büro member with access did not take over a follow-up';
  end if;
  perform pg_temp.expect_no_takeover('a field worker', '10100000-0000-0000-0000-000000000003', v_of_admin);
  perform pg_temp.expect_no_takeover('another organization''s admin',
    '10100000-0000-0000-0000-000000000004', v_of_admin);
  -- The owner stays the same, but the other organization does not know them.
  if pg_temp.exception_refusal(format(
    'update public.client_follow_ups set organization_id = %L, client_id = %L where id = %L',
    '10100000-0000-0000-0000-000000000011', '10100000-0000-0000-0000-000000000026', v_of_admin))
    is distinct from 'owner_not_found' then
    raise exception 'a follow-up moved to another organization kept an owner who does not belong to it';
  end if;
end;
$$;
reset role;

do $$
declare
  v_office constant uuid := '10100000-0000-0000-0000-000000000002';
  v_admin constant uuid := '10100000-0000-0000-0000-000000000001';
  v_org constant uuid := '10100000-0000-0000-0000-000000000010';
  v_client constant uuid := '10100000-0000-0000-0000-000000000020';
  v_key uuid;
  v_payload jsonb;
  v_ids follow_up_owner := (select row(of_office, of_admin)::follow_up_owner from follow_up_owner);
  v_loss record;
  v_moves text[];
begin
  for v_loss in select * from (values
    ('a suspended Büro member', 'suspended', null, null),
    ('a Büro member whose access ended', 'ended', null, null),
    ('a Büro member before the first day', 'scheduled', 'active', now() + interval '7 days')
  ) as losses(label, state, scheduled_state, scheduled_for) loop
    insert into public.personnel_access_lifecycles (
      organization_id, employee_record_id, state, state_effective_at, scheduled_state, scheduled_for
    )
    select organization_id, id, v_loss.state::public.personnel_access_state, now(),
      v_loss.scheduled_state::public.personnel_access_state, v_loss.scheduled_for
    from public.employee_records
    where organization_id = '10100000-0000-0000-0000-000000000010' and user_id = v_office;
    if not found then raise exception 'the Büro member has no employee record'; end if;
    set local role service_role;
    perform pg_temp.expect_no_takeover(v_loss.label, v_office, v_ids.of_admin);

    v_key := gen_random_uuid();
    v_payload := jsonb_build_object('owner_user_id', v_office, 'title', 'Delta', 'due_at', '2037-09-01T08:00:00Z');
    if pg_temp.exception_refusal(format('select public.create_client_follow_up_once(%L,%L,%L,%L,%L)',
      v_org, v_admin, v_key, v_client, v_payload)) is distinct from 'owner_not_found' then
      raise exception '% can take over a new follow-up with a retry key', v_loss.label;
    end if;
    if (public.create_client_follow_up_once(v_org, v_admin, v_key, v_client,
      v_payload || jsonb_build_object('owner_user_id', v_admin))).id is distinct from v_key then
      raise exception 'a refused owner kept the follow-up key';
    end if;

    -- What they already own can still be edited, completed, reopened and cancelled under their name.
    perform pg_temp.owned_follow_up(v_office, v_ids.of_office, v_loss.label);
    v_moves := array[
      pg_temp.move_follow_up(v_ids.of_office, 'completed'), pg_temp.move_follow_up(v_ids.of_office, 'open'),
      pg_temp.move_follow_up(v_ids.of_office, 'cancelled'), pg_temp.move_follow_up(v_ids.of_office, 'open')];
    if v_moves is distinct from array['completed', 'open', 'cancelled', 'open'] or not exists (
      select 1 from public.client_follow_ups where organization_id = '10100000-0000-0000-0000-000000000010'
        and id = v_ids.of_office and title = v_loss.label and owner_user_id = v_office
    ) then
      raise exception 'a follow-up of % lost its owner, its edit or a step: %', v_loss.label, v_moves;
    end if;
    reset role;
    delete from public.personnel_access_lifecycles
    where organization_id = '10100000-0000-0000-0000-000000000010';
  end loop;
end;
$$;

rollback;
