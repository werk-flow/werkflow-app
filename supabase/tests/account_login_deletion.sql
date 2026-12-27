-- Deleting the login of a former member (migration
-- delete_the_login_of_a_former_member, werk-flow/werkflow-planning#347).
-- Auth's soft deletion is one UPDATE of auth.users; the trigger on it applies
-- the rule and erases the personal rows in the same transaction. Checked here:
-- the rule per access state, what goes and what stays, that a refusal undoes
-- Auth's own change, that no other update of auth.users erases anything, that
-- the login cannot come back into a company, and that its old token writes
-- nothing. account_login_deletion_concurrency.sql holds the simultaneous cases.
-- Runs inside one transaction against the local stack and rolls back.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select person.id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  person.first_name || '.login-deletion@example.test', 'secret', now(), '{}',
  jsonb_build_object('first_name', person.first_name, 'last_name', 'Musterperson'), now(), now()
from (values
  ('34700000-0000-4000-8000-000000000001', 'olga'),
  ('34700000-0000-4000-8000-000000000002', 'erna'),
  ('34700000-0000-4000-8000-000000000003', 'sven'),
  ('34700000-0000-4000-8000-000000000004', 'paula'),
  ('34700000-0000-4000-8000-000000000005', 'anton'),
  ('34700000-0000-4000-8000-000000000006', 'gast'),
  ('34700000-0000-4000-8000-000000000007', 'rita'),
  ('34700000-0000-4000-8000-000000000008', 'wanda'),
  ('34700000-0000-4000-8000-000000000009', 'nina'),
  ('34700000-0000-4000-8000-00000000000a', 'romy')
) as person(id, first_name);
insert into public.organizations (id, name, admin_id, unique_code) values
('34700000-0000-4000-8000-000000000010', 'Login SQL', '34700000-0000-4000-8000-000000000001', 'LOGINSQL');
insert into public.organization_members (organization_id, user_id, role)
select '34700000-0000-4000-8000-000000000010', id::uuid, 'employee'
from unnest(array[
  '34700000-0000-4000-8000-000000000002', '34700000-0000-4000-8000-000000000003',
  '34700000-0000-4000-8000-000000000004', '34700000-0000-4000-8000-000000000005',
  '34700000-0000-4000-8000-000000000007', '34700000-0000-4000-8000-000000000008',
  '34700000-0000-4000-8000-000000000009', '34700000-0000-4000-8000-00000000000a'
]) as member(id);

create function pg_temp.record_of(p_user_id uuid) returns uuid language sql as $$
  select id from public.employee_records
  where organization_id = '34700000-0000-4000-8000-000000000010' and user_id = p_user_id;
$$;

create function pg_temp.step(p_user_id uuid, p_kind public.personnel_access_transition_kind, p_at timestamptz)
returns void language sql as $$
  select public.set_personnel_access_transition(
    '34700000-0000-4000-8000-000000000001', '34700000-0000-4000-8000-000000000010',
    pg_temp.record_of(p_user_id),
    coalesce((select version from public.personnel_access_lifecycles
      where employee_record_id = pg_temp.record_of(p_user_id)), 0),
    p_kind, p_at, 'Test', gen_random_uuid(), repeat('a', 64));
$$;

-- What Auth's soft deletion writes, in its one statement.
create function pg_temp.soft_delete(p_user_id uuid) returns void language sql as $$
  update auth.users set email = 'hash-of-' || p_user_id, phone = 'hash-' || right(p_user_id::text, 8),
    encrypted_password = null, deleted_at = now()
  where id = p_user_id;
$$;

create function pg_temp.expect_refusal(p_label text, p_statement text, p_message text) returns void
language plpgsql as $$
begin
  begin
    execute p_statement;
  exception when others then
    if sqlerrm not like '%' || p_message || '%' then
      raise exception '%: refused with "%", expected "%"', p_label, sqlerrm, p_message;
    end if;
    return;
  end;
  raise exception '%: was not refused', p_label;
end;
$$;

do $$
begin
  perform pg_temp.step('34700000-0000-4000-8000-000000000002', 'end_access', clock_timestamp());
  perform pg_temp.step('34700000-0000-4000-8000-000000000003', 'suspend_now', clock_timestamp());
  perform pg_temp.step('34700000-0000-4000-8000-000000000004', 'end_access', clock_timestamp());
  perform pg_temp.step('34700000-0000-4000-8000-000000000004', 'schedule_activation', clock_timestamp() + interval '30 days');
  perform pg_temp.step('34700000-0000-4000-8000-000000000007', 'end_access', clock_timestamp());
  -- Wanda's planned return is withdrawn; Nina's first access was planned and withdrawn.
  perform pg_temp.step('34700000-0000-4000-8000-000000000008', 'end_access', clock_timestamp());
  perform pg_temp.step('34700000-0000-4000-8000-000000000008', 'schedule_activation', clock_timestamp() + interval '30 days');
  perform pg_temp.step('34700000-0000-4000-8000-000000000008', 'cancel_scheduled', clock_timestamp());
  perform pg_temp.step('34700000-0000-4000-8000-000000000009', 'schedule_activation', clock_timestamp() + interval '30 days');
  perform pg_temp.step('34700000-0000-4000-8000-000000000009', 'cancel_scheduled', clock_timestamp());
  -- Romy was removed, so she has no membership, and the Admin then planned her return.
  perform public.remove_member_with_time_capture('34700000-0000-4000-8000-000000000010',
    '34700000-0000-4000-8000-00000000000a', '34700000-0000-4000-8000-000000000001', gen_random_uuid());
  perform pg_temp.step('34700000-0000-4000-8000-00000000000a', 'schedule_activation', clock_timestamp() + interval '30 days');
end;
$$;

-- Erna's personal rows, and a colleague's beside them.
update public.profiles set avatar_path = id || '/avatar.png'
where id = '34700000-0000-4000-8000-000000000002';
insert into public.vacation_requests (id, organization_id, employee_record_id, start_date, end_date, status) values
('34700000-0000-4000-8000-000000000040', '34700000-0000-4000-8000-000000000010',
 pg_temp.record_of('34700000-0000-4000-8000-000000000002'), '2037-11-02', '2037-11-03', 'approved');
insert into public.time_entries (organization_id, user_id, entry_type, timestamp) values
('34700000-0000-4000-8000-000000000010', '34700000-0000-4000-8000-000000000002', 'clock_in', now());
do $$
declare
  v_org constant uuid := '34700000-0000-4000-8000-000000000010';
  v_person uuid;
  v_thread uuid;
  v_file uuid;
begin
  foreach v_person in array array[
    '34700000-0000-4000-8000-000000000002', '34700000-0000-4000-8000-000000000005']::uuid[]
  loop
    v_thread := gen_random_uuid();
    v_file := gen_random_uuid();
    insert into public.organization_user_preferences (organization_id, user_id) values (v_org, v_person);
    insert into public.organization_join_attempts (user_id) values (v_person);
    insert into public.organization_join_requests (organization_id, user_id) values (v_org, v_person);
    insert into public.account_deletion_requests (organization_id, user_id) values (v_org, v_person);
    insert into public.email_change_challenges (user_id, current_email) values (v_person, 'alt@example.test');
    insert into app_private.email_change_send_windows (user_id) values (v_person);
    insert into public.attention_events (organization_id, user_id, source_type, source_id, event_type)
    values (v_org, v_person, 'vacation_decision', '34700000-0000-4000-8000-000000000040', 'marked_read');
    insert into public.attention_read_states (organization_id, user_id, source_type, source_id, state_version)
    values (v_org, v_person, 'vacation_decision', '34700000-0000-4000-8000-000000000040', '1');
    insert into public.problem_report_signals (organization_id, user_id) values (v_org, v_person);
    insert into public.field_sync_refusals (organization_id, operation_id, user_id, kind, outcome, code,
      fingerprint, captured_at, sent_at)
    values (v_org, gen_random_uuid(), v_person, 'clock.start', 'rejected', 'test', repeat('b', 64), now(), now());
    insert into public.subscriptions (user_id) values (v_person);
    insert into public.ai_threads (id, organization_id, user_id, title) values (v_thread, v_org, v_person, 'Test');
    insert into public.ai_thread_files (id, organization_id, user_id, storage_path, file_name, mime_type, size_bytes)
    values (v_file, v_org, v_person, format('%s/ki/%s/%s/bild.png', v_org, v_person, v_file), 'bild.png', 'image/png', 10);
    insert into public.problem_reports (id, organization_id, reporter_id, filed_by_id, description, context)
    values (v_thread, v_org, v_person, v_person, 'Speichern geht nicht', '{}');
    insert into public.problem_report_files (id, organization_id, report_id, kind, storage_path, file_name, mime_type, size_bytes)
    values (v_file, v_org, v_thread, 'screenshot',
      format('%s/problem-reports/%s/%s/screenshot', v_org, v_thread, v_file), 'bild.png', 'image/png', 10);
    insert into public.problem_report_events (organization_id, report_id, event_type, actor_id)
    values (v_org, v_thread, 'original_opened', v_person);
    insert into public.ai_runs (organization_id, thread_id, user_id, idempotency_key, reserved_micro_usd)
    values (v_org, v_thread, v_person, v_person::text, 1);
    insert into public.ai_memories (organization_id, document, user_id, content)
    values (v_org, 'person', v_person, 'Test');
    insert into public.ai_memory_proposals (organization_id, document, change, proposed_by, thread_id, call_key)
    values (v_org, 'betrieb', '{}', v_person, v_thread, v_person::text);
  end loop;
end;
$$;

-- The tables that a complete deletion takes along. A kept login keeps its
-- auth.users, profiles and organization_members rows, so no cascade reaches
-- them: app_private.erase_deleted_login deletes from each by name, except from
-- the company's own records, named here with the reason.
create temp table company_records (source text, person_column text, reason text);
insert into company_records values
('organization_members', 'user_id', 'who worked for the company, in which role and since when'),
('profiles', 'id', 'the name on the records; the deletion empties the rest'),
('profile_signals', 'id', 'the change notice for the retained name and login status'),
('profile_signals', 'member_id', 'the member notice, removed with the membership or profile'),
('time_entries', 'user_id', 'recorded working time'),
('job_assignments', 'user_id', 'who was assigned to a job'),
('document_links', 'employee_id', 'documents of the personnel file'),
('work_artifact_signature_uploads', 'created_by', 'the customer''s signature for an Arbeitsnachweis');
create temp view cascading_keys as
select key.conrelid::regclass::text as source, child.attname::text as person_column
from pg_constraint key
join pg_class source on source.oid = key.conrelid and source.relnamespace <> 'auth'::regnamespace
cross join lateral unnest(key.conkey, key.confkey) as pair(child, parent)
join pg_attribute child on child.attrelid = key.conrelid and child.attnum = pair.child
join pg_attribute parent on parent.attrelid = key.confrelid and parent.attnum = pair.parent
where key.contype = 'f' and key.confdeltype = 'c' and parent.attname in ('id', 'user_id')
  and key.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass, 'public.organization_members'::regclass);

-- The personal tables that hold (or hold no) row of a person.
create function pg_temp.personal_tables(p_user_id uuid, p_with_rows boolean) returns text
language plpgsql as $$
declare
  v_key record;
  v_has_rows boolean;
  v_tables text;
begin
  for v_key in select source, person_column from cascading_keys
    except select source, person_column from company_records order by 1, 2
  loop
    execute format('select exists (select 1 from %s where %I = $1)', v_key.source, v_key.person_column)
      into v_has_rows using p_user_id;
    if v_has_rows = p_with_rows then
      v_tables := concat_ws(', ', v_tables, v_key.source || '.' || v_key.person_column);
    end if;
  end loop;
  return v_tables;
end;
$$;
do $$
declare
  v_tables text := pg_temp.personal_tables('34700000-0000-4000-8000-000000000002', false);
begin
  if v_tables is not null then
    raise exception 'Undecided for a deleted login: %. Delete from it in app_private.erase_deleted_login and add a row above, or name it in company_records with the reason', v_tables;
  end if;
  select string_agg(source || '.' || person_column, ', ') into v_tables
  from (select source, person_column from company_records except select source, person_column from cascading_keys) gone;
  if v_tables is not null then
    raise exception 'company_records names what no complete deletion takes along: %', v_tables;
  end if;
end;
$$;

-- Auth's own log, as Auth v2.196.0 writes it: one entry of what each person
-- did, one of what an Admin did to them, and one that only repeats the address.
insert into auth.audit_log_entries (id, payload, created_at)
select gen_random_uuid(), entry.payload, now()
from unnest(array['34700000-0000-4000-8000-000000000002', '34700000-0000-4000-8000-000000000005', '34700000-0000-4000-8000-000000000006']) as person(id)
cross join lateral (values
  (json_build_object('actor_id', person.id, 'actor_username', person.id || '@example.test', 'action', 'login')),
  (json_build_object('actor_id', '34700000-0000-4000-8000-000000000001', 'actor_username', 'olga.login-deletion@example.test',
    'action', 'user_invited', 'traits', json_build_object('user_id', person.id, 'user_email', person.id || '@example.test')))
) as entry(payload);
insert into auth.audit_log_entries (id, payload, created_at) values
(gen_random_uuid(), null, now()),
(gen_random_uuid(), '{"actor_id":"34700000-0000-4000-8000-000000000001","action":"login","traits":null}', now());
create function pg_temp.log_entries(p_user_id uuid) returns bigint language sql as $$
  select count(*) from auth.audit_log_entries where payload::text like '%' || p_user_id || '%';
$$;

-- No client role runs the rule or the trigger functions.
do $$
declare
  v_function regprocedure;
begin
  foreach v_function in array array[
    'public.read_login_deletion_rule(uuid)', 'app_private.erase_deleted_login()',
    'app_private.erase_auth_log_of_login()',
    'app_private.lock_login_is_deleted(uuid)', 'app_private.refuse_membership_of_deleted_login()',
    'app_private.refuse_access_of_deleted_login()', 'app_private.refuse_reservation_of_deleted_login()',
    'public.list_unfinished_login_deletions(integer)']::regprocedure[]
  loop
    if has_function_privilege('anon', v_function, 'EXECUTE')
      or has_function_privilege('authenticated', v_function, 'EXECUTE') then
      raise exception 'a client role executes %', v_function;
    end if;
  end loop;
  if has_column_privilege('authenticated', 'public.profiles', 'login_deleted_at', 'INSERT,UPDATE') then
    raise exception 'authenticated writes profiles.login_deleted_at';
  end if;
end;
$$;

-- The rule: no access anywhere, none that time alone opens, and no organization of one's own.
do $$
declare
  v_expected record;
begin
  for v_expected in select * from (values
    ('34700000-0000-4000-8000-000000000001'::uuid, 'owns_organization'),
    ('34700000-0000-4000-8000-000000000002', 'keep_record'),
    ('34700000-0000-4000-8000-000000000003', 'has_access'),
    ('34700000-0000-4000-8000-000000000004', 'has_access'),
    ('34700000-0000-4000-8000-000000000005', 'has_access'),
    ('34700000-0000-4000-8000-000000000006', 'erase'),
    ('34700000-0000-4000-8000-000000000008', 'keep_record'),
    ('34700000-0000-4000-8000-000000000009', 'keep_record'),
    ('34700000-0000-4000-8000-00000000000a', 'has_access')
  ) as expected(user_id, rule) loop
    if public.read_login_deletion_rule(v_expected.user_id) is distinct from v_expected.rule then
      raise exception '% answers %, expected %', v_expected.user_id,
        public.read_login_deletion_rule(v_expected.user_id), v_expected.rule;
    end if;
  end loop;
end;
$$;

-- A return planned after the access ended opens by time alone, with no write
-- that a trigger could refuse. It is stored as `scheduled`, never as `ended`,
-- so Paula was refused above from the moment the Admin planned it.
do $$
declare
  v_paula constant uuid := '34700000-0000-4000-8000-000000000004';
begin
  if (select state || ' ' || app_private.p1_24_effective_access_state(organization_id, v_paula, scheduled_for)
    from public.personnel_access_lifecycles where employee_record_id = pg_temp.record_of(v_paula))
    is distinct from 'scheduled active' then
    raise exception 'a planned return no longer counts as planned access';
  end if;
end;
$$;

-- Owner, suspended, planned with and without a membership, and active: the failing trigger takes Auth's own change back.
do $$
declare
  v_person uuid;
begin
  foreach v_person in array array[
    '34700000-0000-4000-8000-000000000001', '34700000-0000-4000-8000-000000000003',
    '34700000-0000-4000-8000-000000000004', '34700000-0000-4000-8000-000000000005',
    '34700000-0000-4000-8000-00000000000a']::uuid[]
  loop
    perform pg_temp.expect_refusal('soft deletion of ' || v_person,
      format('select pg_temp.soft_delete(%L)', v_person), 'login_deletion_refused');
    if not exists (
      select 1 from auth.users login join public.profiles profile on profile.id = login.id
      where login.id = v_person and login.deleted_at is null and login.encrypted_password = 'secret'
        and login.email like '%@example.test' and profile.email = login.email
        and profile.login_deleted_at is null
    ) then raise exception 'a refused deletion changed the login %', v_person; end if;
  end loop;
  if pg_temp.personal_tables('34700000-0000-4000-8000-000000000005', false) is not null then
    raise exception 'a refused deletion removed personal rows';
  end if;
  if pg_temp.log_entries('34700000-0000-4000-8000-000000000005') is distinct from 2 then
    raise exception 'a refused deletion removed entries of Auth''s log';
  end if;
end;
$$;

-- Any other update of auth.users leaves the rows, an address change included.
do $$
begin
  update auth.users set email = 'erna.neu@example.test', last_sign_in_at = now(), encrypted_password = 'neu',
    raw_user_meta_data = '{}', updated_at = now()
  where id = '34700000-0000-4000-8000-000000000002';
  if pg_temp.personal_tables('34700000-0000-4000-8000-000000000002', false) is not null
    or (select email from public.profiles where id = '34700000-0000-4000-8000-000000000002')
      is distinct from 'erna.neu@example.test'
  then raise exception 'an ordinary update of the login erased rows or lost the address'; end if;
end;
$$;

-- A complete deletion is a DELETE, which the erasure above never sees: its log entries go too.
do $$
begin
  if pg_temp.log_entries('34700000-0000-4000-8000-000000000006') is distinct from 2 then
    raise exception 'the log of the person without a record is not set up';
  end if;
  begin
    delete from auth.users where id = '34700000-0000-4000-8000-000000000006';
    if pg_temp.log_entries('34700000-0000-4000-8000-000000000006') is distinct from 0
      or pg_temp.log_entries('34700000-0000-4000-8000-000000000005') is distinct from 2 then
      raise exception 'a complete deletion left the person''s log entries or took another person''s';
    end if;
    raise exception 'undo';
  exception when others then
    if sqlerrm is distinct from 'undo' then raise; end if;
  end;
end;
$$;

-- An ordinary deletion from the ledger stays refused, for a live and later for a deleted login.
grant execute on function pg_temp.expect_refusal(text, text, text) to service_role;
set local role service_role;
select pg_temp.expect_refusal('ledger deletion of a live login',
  $$delete from public.attention_events where user_id = '34700000-0000-4000-8000-000000000002'$$,
  'event_ledger_history_immutable');
reset role;

-- A payment recorded after the app ended the reservation refuses the deletion: nothing else would end that subscription.
do $$
begin
  begin
    perform public.begin_werkflow_checkout('34700000-0000-4000-8000-000000000052',
      '34700000-0000-4000-8000-000000000002', false, 'cus_login_deletion_paid');
    if public.record_werkflow_subscription_state('34700000-0000-4000-8000-000000000052', 'cus_login_deletion_paid',
      'sub_login_deletion_paid', 'active', false, clock_timestamp()) is distinct from 'recorded' then
      raise exception 'the reservation did not take its subscription';
    end if;
    perform pg_temp.expect_refusal('deletion while a reserved subscription runs',
      $q$select pg_temp.soft_delete('34700000-0000-4000-8000-000000000002')$q$, 'login_deletion_refused');
    raise exception 'undo';
  exception when others then
    if sqlerrm is distinct from 'undo' then raise; end if;
  end;
end;
$$;

-- The former member's login goes: personal rows, address and picture with it; records and the name stay.
-- A Checkout she once started for an organization of her own is still open.
do $$
begin
  perform public.begin_werkflow_checkout('34700000-0000-4000-8000-000000000050',
    '34700000-0000-4000-8000-000000000002', false, 'cus_login_deletion');
end;
$$;
select pg_temp.soft_delete('34700000-0000-4000-8000-000000000002');
do $$
begin
  -- `duplicate` makes billing refund and cancel it.
  if public.record_werkflow_subscription_state('34700000-0000-4000-8000-000000000050', 'cus_login_deletion',
    'sub_login_deletion', 'active', false, clock_timestamp()) is distinct from 'duplicate' then
    raise exception 'a subscription that lands after the deletion keeps running';
  end if;
end;
$$;
do $$
declare
  v_org constant uuid := '34700000-0000-4000-8000-000000000010';
  v_erna constant uuid := '34700000-0000-4000-8000-000000000002';
  v_profile public.profiles;
  v_email text;
begin
  if pg_temp.personal_tables(v_erna, true) is not null then
    raise exception 'personal rows stayed in %', pg_temp.personal_tables(v_erna, true);
  end if;
  if pg_temp.personal_tables('34700000-0000-4000-8000-000000000005', false) is not null then
    raise exception 'the deletion reached a colleague''s rows';
  end if;
  if pg_temp.log_entries(v_erna) is distinct from 0 then
    raise exception '% entries of Auth''s log still name the deleted login', pg_temp.log_entries(v_erna);
  end if;
  if pg_temp.log_entries('34700000-0000-4000-8000-000000000005') is distinct from 2
    or pg_temp.log_entries('34700000-0000-4000-8000-000000000006') is distinct from 2
    or (select count(*) from auth.audit_log_entries where payload ->> 'actor_id' = '34700000-0000-4000-8000-000000000001') < 3 then
    raise exception 'the deletion reached another person''s entries of Auth''s log';
  end if;
  if (select count(*) from public.storage_purge_queue where organization_id = v_org) is distinct from 2 then
    raise exception 'the files of the chats and the problem reports are not due for the purge';
  end if;
  if not exists (
    select 1 from public.ai_runs
    where organization_id = v_org and idempotency_key = v_erna::text and user_id is null
  ) then
    raise exception 'the KI run went instead of losing its person';
  end if;
  select * into v_profile from public.profiles where id = v_erna;
  if v_profile.email is not null or v_profile.avatar_path is not null or v_profile.login_deleted_at is null
    or v_profile.first_name is distinct from 'erna'
    or v_profile.last_name is distinct from 'Musterperson' then
    raise exception 'the kept profile is wrong: %', v_profile;
  end if;
  if not exists (select 1 from public.time_entries where user_id = v_erna)
    or not exists (select 1 from public.organization_members where user_id = v_erna and organization_id = v_org)
    or pg_temp.record_of(v_erna) is null then
    raise exception 'the deletion removed a record of the company';
  end if;
  select email into v_email from public.get_org_members_for_user(v_org, '34700000-0000-4000-8000-000000000001')
  where user_id = v_erna;
  if v_email is distinct from '' then raise exception 'the member list shows "%"', v_email; end if;
end;
$$;
-- A second request that read the login before the deletion: Auth logs the address, then writes the same values again.
insert into auth.audit_log_entries (id, payload, created_at) values
(gen_random_uuid(), '{"actor_username":"service_role","action":"user_deleted","traits":{"user_id":"34700000-0000-4000-8000-000000000002","user_email":"erna.login-deletion@example.test"}}', now());
select pg_temp.soft_delete('34700000-0000-4000-8000-000000000002');
do $$
begin
  if pg_temp.log_entries('34700000-0000-4000-8000-000000000002') is distinct from 0 then
    raise exception 'a repeated deletion left the address in Auth''s log';
  end if;
end;
$$;
-- A Checkout opened before the deletion reserves nothing after it, so nobody pays for a deleted login.
select pg_temp.expect_refusal('reservation of a deleted login',
  $$select public.begin_werkflow_checkout('34700000-0000-4000-8000-000000000051',
    '34700000-0000-4000-8000-000000000002', false, 'cus_login_deletion_late')$$, 'login_deleted');

insert into public.attention_events (organization_id, user_id, source_type, source_id, event_type) values
('34700000-0000-4000-8000-000000000010', '34700000-0000-4000-8000-000000000002', 'vacation_decision',
 '34700000-0000-4000-8000-000000000040', 'marked_read');
set local role service_role;
select pg_temp.expect_refusal('ledger deletion of a deleted login',
  $$delete from public.attention_events where user_id = '34700000-0000-4000-8000-000000000002'$$,
  'event_ledger_history_immutable');
reset role;

-- The deletion opens the reports of nobody else, now or later in its transaction.
select pg_temp.expect_refusal('deletion of a colleague''s problem report',
  $$delete from public.problem_reports where reporter_id = '34700000-0000-4000-8000-000000000005'$$,
  'problem_report_deletion_forbidden');

-- Access that was withdrawn before it opened keeps nobody's login, and nobody opens it afterwards.
do $$
declare
  v_person uuid;
begin
  foreach v_person in array array['34700000-0000-4000-8000-000000000008', '34700000-0000-4000-8000-000000000009']::uuid[]
  loop
    if (select state from public.personnel_access_lifecycles where employee_record_id = pg_temp.record_of(v_person))
      is distinct from 'not_configured' then
      raise exception 'withdrawn access of % is not stored as not_configured', v_person;
    end if;
    perform pg_temp.soft_delete(v_person);
    if (select login_deleted_at from public.profiles where id = v_person) is null then
      raise exception 'the login of % was not deleted', v_person;
    end if;
    perform pg_temp.expect_refusal('activation after the deletion of ' || v_person,
      format('select pg_temp.step(%L, ''activate_now'', clock_timestamp())', v_person), 'membership_required');
    perform pg_temp.expect_refusal('planned activation after the deletion of ' || v_person,
      format('select pg_temp.step(%L, ''schedule_activation'', clock_timestamp() + interval ''1 day'')', v_person),
      'membership_required');
  end loop;
end;
$$;

-- Nothing writes an address or a picture back, whatever order triggers run in.
select pg_temp.expect_refusal('address on a deleted login',
  $$update public.profiles set email = 'x' where id = '34700000-0000-4000-8000-000000000002'$$,
  'profiles_deleted_login_has_no_contact');

-- Repeating Auth's deletion passes and changes nothing.
do $$
declare
  v_before timestamptz := (select login_deleted_at from public.profiles
    where id = '34700000-0000-4000-8000-000000000002');
begin
  perform pg_temp.soft_delete('34700000-0000-4000-8000-000000000002');
  if v_before is distinct from (select login_deleted_at from public.profiles
    where id = '34700000-0000-4000-8000-000000000002') then
    raise exception 'a repeated deletion changed the profile';
  end if;
end;
$$;

-- The deleted login gets no access again and no new membership.
select pg_temp.expect_refusal('reactivation of a deleted login',
  $$select pg_temp.step('34700000-0000-4000-8000-000000000002', 'reactivate', clock_timestamp())$$,
  'membership_required');
select pg_temp.expect_refusal('planned activation of a deleted login',
  $$select pg_temp.step('34700000-0000-4000-8000-000000000002', 'schedule_activation', clock_timestamp() + interval '1 day')$$,
  'membership_required');
do $$
begin
  delete from public.organization_members where user_id = '34700000-0000-4000-8000-000000000002';
  perform pg_temp.expect_refusal('membership of a deleted login',
    $q$insert into public.organization_members (organization_id, user_id, role)
      values ('34700000-0000-4000-8000-000000000010', '34700000-0000-4000-8000-000000000002', 'employee')$q$,
    'login_deleted');
  -- Someone whose access merely ended comes back as before.
  perform pg_temp.step('34700000-0000-4000-8000-000000000007', 'reactivate', clock_timestamp());
end;
$$;

-- The old token stays valid at PostgREST and Storage until it expires, and writes nothing.
create function pg_temp.write_as(p_user_id uuid) returns text language plpgsql as $$
declare
  v_rows integer;
  v_upload text := 'stored';
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update public.profiles set first_name = 'Alt' where id = p_user_id;
  get diagnostics v_rows = row_count;
  begin
    insert into storage.objects (bucket_id, name) values ('profile-avatars', p_user_id || '/alt.png');
  exception when insufficient_privilege then v_upload := 'refused';
  end;
  reset role;
  return v_rows || ' ' || v_upload;
end;
$$;
do $$
declare
  v_live text := pg_temp.write_as('34700000-0000-4000-8000-000000000007');
  v_deleted text := pg_temp.write_as('34700000-0000-4000-8000-000000000002');
begin
  if v_live is distinct from '1 stored' then raise exception 'a live login writes "%"', v_live; end if;
  if v_deleted is distinct from '0 refused' then raise exception 'the old token of a deleted login writes "%"', v_deleted; end if;
end;
$$;

-- The nightly run finishes a deletion that left a picture, and later the login
-- whose last personnel record went, here with the organization. The name goes
-- with it, and a live login keeps everything.
do $$
declare
  v_erna constant uuid := '34700000-0000-4000-8000-000000000002';
  v_wanda constant uuid := '34700000-0000-4000-8000-000000000008';
  v_sven constant uuid := '34700000-0000-4000-8000-000000000003';
  v_due uuid[] := array(select public.list_unfinished_login_deletions(1000));
begin
  if v_due && array[v_erna, v_wanda, v_sven] then raise exception 'finished deletions are due: %', v_due; end if;
  insert into storage.objects (bucket_id, name) values
  ('profile-avatars', v_erna || '/spaet.png'), ('profile-avatars', v_sven || '/bild.png');
  v_due := array(select public.list_unfinished_login_deletions(1000));
  if not v_due @> array[v_erna] or v_due && array[v_wanda, v_sven] then
    raise exception 'with a late picture of one deleted login these are due: %', v_due;
  end if;

  delete from public.organizations where id = '34700000-0000-4000-8000-000000000010';
  v_due := array(select public.list_unfinished_login_deletions(1000));
  if not v_due @> array[v_erna, v_wanda] or v_due && array[v_sven] then
    raise exception 'without a personnel record these are due: %', v_due;
  end if;
  if (select count(*) from public.list_unfinished_login_deletions(1)) is distinct from 1 then
    raise exception 'the list ignores its limit';
  end if;
  if public.read_login_deletion_rule(v_wanda) is distinct from 'erase'
    or public.read_login_deletion_rule(v_sven) is distinct from 'erase' then
    raise exception 'a person without a record is not deleted completely';
  end if;
  delete from auth.users where id = v_wanda;
  if exists (select 1 from public.profiles where id = v_wanda) then
    raise exception 'the name outlived the login';
  end if;
end;
$$;

rollback;
