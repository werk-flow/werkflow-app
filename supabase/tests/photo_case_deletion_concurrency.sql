-- One person makes an Auftrag of a sent case, or notes a follow-up to its Anfrage, while another one deletes the case
-- (werk-flow/werkflow-planning#1279). Each locks the Anfrage, so the first one wins whole and the other one is refused
-- with the reason. Two people who delete a photo for good and its case take the locks in one order, so both succeed.
--
-- The sessions need committed rows, so this file writes one synthetic organization through dblink connections and
-- deletes it at the start (a run that broke off) and at the end. The main session only orchestrates and rolls back.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('case_race_setup', 'dbname=postgres user=postgres');
select dblink_connect('case_race_first', 'dbname=postgres user=postgres');
select dblink_connect('case_race_second', 'dbname=postgres user=postgres');

create temporary table case_race_cleanup (statement text) on commit drop;
insert into case_race_cleanup values
  ('delete from public.storage_purge_queue where organization_id = ''12790000-0000-4000-8000-000000000010'''),
  ('delete from public.organizations where id = ''12790000-0000-4000-8000-000000000010'''),
  ('delete from auth.users where id in (''12790000-0000-4000-8000-000000000001'', ''12790000-0000-4000-8000-000000000002'')');
select dblink_exec('case_race_setup', statement) from case_race_cleanup;

select dblink_exec('case_race_setup', $setup$
do $$
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  ('12790000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'case-race-admin@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now()),
  ('12790000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'case-race-office@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Max","last_name":"Mustermann"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('12790000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Fotorennen',
   '12790000-0000-4000-8000-000000000001', 'CASERAC');
  insert into public.organization_members (organization_id, user_id, role) values
  ('12790000-0000-4000-8000-000000000010', '12790000-0000-4000-8000-000000000002', 'buero')
  on conflict do nothing;
  insert into public.automation_releases (organization_id) values ('12790000-0000-4000-8000-000000000010');
  insert into public.clients (id, organization_id, name) values
  ('12790000-0000-4000-8000-000000000020', '12790000-0000-4000-8000-000000000010', 'Rita Sommer');
  -- 40: the Auftrag comes first; 42: the follow-up comes first; 41 and 43: the deletion comes first;
  -- 44: its photo leaves the trash for good first.
  insert into public.client_requests (id, organization_id, summary, client_id) values
  ('12790000-0000-4000-8000-000000000040', '12790000-0000-4000-8000-000000000010', 'Heizung bleibt kalt',
   '12790000-0000-4000-8000-000000000020'),
  ('12790000-0000-4000-8000-000000000041', '12790000-0000-4000-8000-000000000010', 'Hahn tropft',
   '12790000-0000-4000-8000-000000000020'),
  ('12790000-0000-4000-8000-000000000042', '12790000-0000-4000-8000-000000000010', 'Bad wird nicht warm',
   '12790000-0000-4000-8000-000000000020'),
  ('12790000-0000-4000-8000-000000000043', '12790000-0000-4000-8000-000000000010', 'Heizkörper gluckert',
   '12790000-0000-4000-8000-000000000020'),
  ('12790000-0000-4000-8000-000000000044', '12790000-0000-4000-8000-000000000010', 'Abfluss verstopft',
   '12790000-0000-4000-8000-000000000020');
  insert into public.photo_cases (id, organization_id, customer_name, attempt_key, received_at, request_id) values
  ('12790000-0000-4000-8000-000000000050', '12790000-0000-4000-8000-000000000010', 'Rita Sommer',
   gen_random_uuid(), now(), '12790000-0000-4000-8000-000000000040'),
  ('12790000-0000-4000-8000-000000000051', '12790000-0000-4000-8000-000000000010', 'Rita Sommer',
   gen_random_uuid(), now(), '12790000-0000-4000-8000-000000000041'),
  ('12790000-0000-4000-8000-000000000052', '12790000-0000-4000-8000-000000000010', 'Rita Sommer',
   gen_random_uuid(), now(), '12790000-0000-4000-8000-000000000042'),
  ('12790000-0000-4000-8000-000000000053', '12790000-0000-4000-8000-000000000010', 'Rita Sommer',
   gen_random_uuid(), now(), '12790000-0000-4000-8000-000000000043'),
  ('12790000-0000-4000-8000-000000000054', '12790000-0000-4000-8000-000000000010', 'Rita Sommer',
   gen_random_uuid(), now(), '12790000-0000-4000-8000-000000000044');
  insert into public.documents (id, organization_id, storage_path, original_file_name, display_name, size_bytes,
    uploaded_by, deleted_at, deleted_by, delete_reason) values
  ('12790000-0000-4000-8000-000000000064', '12790000-0000-4000-8000-000000000010',
   '12790000-0000-4000-8000-000000000010/abfluss.jpg', 'Abfluss.jpg', 'Abfluss.jpg', 1000,
   '12790000-0000-4000-8000-000000000001', now(), '12790000-0000-4000-8000-000000000001', 'user_deleted');
  insert into public.photo_case_files (id, organization_id, case_id, topic, slot, title, document_id, size_bytes) values
  ('12790000-0000-4000-8000-000000000074', '12790000-0000-4000-8000-000000000010',
   '12790000-0000-4000-8000-000000000054', 'wasser', 'stelle', 'Betroffene Stelle',
   '12790000-0000-4000-8000-000000000064', 1000);
end $$
$setup$);
select dblink_exec(session, 'set role service_role') from unnest(array['case_race_first', 'case_race_second']) session;
create temporary table case_race_second_pid on commit drop as
select pid from dblink('case_race_second', 'select pg_backend_pid()') as second(pid integer);

-- Each call as the server sends it. Both answer with one text, so one reader fits both.
create function pg_temp.conversion(p_request text) returns text language sql as $$
  select format($call$select (public.convert_client_request_to_job('12790000-0000-4000-8000-000000000010',
    '12790000-0000-4000-8000-000000000001', %1$L,
    '{"title": "Heizung", "job_number": "RENNEN-%2$s", "client_id": "12790000-0000-4000-8000-000000000020"}',
    '{}', current_date, '{}', '[]', '{}', 'fingerprint', null, null, false, null, false)).id::text$call$,
    p_request, right(p_request, 2));
$$;
create function pg_temp.follow_up(p_request text) returns text language sql as $$
  select format($call$select (public.create_client_follow_up('12790000-0000-4000-8000-000000000010',
    '12790000-0000-4000-8000-000000000020', 'Zurückrufen', null, '12790000-0000-4000-8000-000000000001',
    now(), 'request', %L, '12790000-0000-4000-8000-000000000001')).id::text$call$, p_request);
$$;
create function pg_temp.deletion(p_case text) returns text language sql as $$
  select format($call$select public.delete_photo_case('12790000-0000-4000-8000-000000000002',
    '12790000-0000-4000-8000-000000000010', %L, true)::text$call$, p_case);
$$;

-- Runs `p_first` and keeps it open until `p_second` waits for it. Then the first one goes on with `p_then`, if given, and
-- commits, and `p_second` must answer `p_answer`: the reason of its refusal, or 'OK'.
create function pg_temp.expect_first_wins(
  p_label text, p_first text, p_second text, p_answer text, p_then text default null
) returns void
language plpgsql as $$
declare
  v_second_pid integer := (select pid from case_race_second_pid);
  v_error text;
begin
  perform dblink_exec('case_race_first', 'begin');
  perform * from dblink('case_race_first', p_first) as answer(value text);
  perform dblink_send_query('case_race_second', p_second);
  -- The second call waits, or ends without waiting; the runner bounds the file.
  while cardinality(pg_blocking_pids(v_second_pid)) = 0 and dblink_is_busy('case_race_second') = 1 loop
  end loop;
  if cardinality(pg_blocking_pids(v_second_pid)) = 0 then
    raise exception '%: the second call never waited', p_label;
  end if;
  if p_then is not null then perform * from dblink('case_race_first', p_then) as answer(value text); end if;
  perform dblink_exec('case_race_first', 'commit');
  perform * from dblink_get_result('case_race_second', false) as answer(value text);
  v_error := dblink_error_message('case_race_second');
  perform * from dblink_get_result('case_race_second', false) as answer(value text);
  if v_error not like '%' || p_answer || '%' then raise exception '%: the second call answered %', p_label, v_error; end if;
end;
$$;
select pg_temp.expect_first_wins('the Auftrag first', pg_temp.conversion('12790000-0000-4000-8000-000000000040'),
  pg_temp.deletion('12790000-0000-4000-8000-000000000050'), 'photo_case_has_work');
select pg_temp.expect_first_wins('the deletion first', pg_temp.deletion('12790000-0000-4000-8000-000000000051'),
  pg_temp.conversion('12790000-0000-4000-8000-000000000041'), 'request_not_found');
select pg_temp.expect_first_wins('the follow-up first', pg_temp.follow_up('12790000-0000-4000-8000-000000000042'),
  pg_temp.deletion('12790000-0000-4000-8000-000000000052'), 'photo_case_in_use');
select pg_temp.expect_first_wins('the deletion before a follow-up', pg_temp.deletion('12790000-0000-4000-8000-000000000053'),
  pg_temp.follow_up('12790000-0000-4000-8000-000000000043'), 'follow-up request source mismatch');
-- The permanent deletion in its two steps, the id's lock and then the row. A case deletion that held the row while it
-- waited for the id would end one of the two as a deadlock.
select pg_temp.expect_first_wins('the photo for good first',
  $call$select pg_advisory_xact_lock(hashtextextended('document_id:12790000-0000-4000-8000-000000000064', 0))::text$call$,
  pg_temp.deletion('12790000-0000-4000-8000-000000000054'), 'OK',
  $call$select public.permanently_delete_document('12790000-0000-4000-8000-000000000001',
    '12790000-0000-4000-8000-000000000010', '12790000-0000-4000-8000-000000000064')::text$call$);

do $$
declare
  v_left text;
begin
  select value into v_left from dblink('case_race_setup', $read$
    select concat_ws(' | ',
      (select string_agg(right(photo_case.id::text, 2), ',' order by photo_case.id) from public.photo_cases photo_case
        where photo_case.organization_id = '12790000-0000-4000-8000-000000000010'),
      (select string_agg(right(request.id::text, 2) || ' ' || request.status, ',' order by request.id)
        from public.client_requests request where request.organization_id = '12790000-0000-4000-8000-000000000010'),
      (select string_agg(job.job_number, ',') from public.jobs job
        where job.organization_id = '12790000-0000-4000-8000-000000000010'),
      (select string_agg(right(follow_up.source_id::text, 2), ',') from public.client_follow_ups follow_up
        where follow_up.organization_id = '12790000-0000-4000-8000-000000000010'))
  $read$) as answer(value text);
  if v_left is distinct from '50,52 | 40 umgewandelt,42 offen | RENNEN-40 | 42' then
    raise exception 'both people had their way, or neither: %', v_left;
  end if;
end $$;

select dblink_exec('case_race_setup', statement) from case_race_cleanup;
select dblink_disconnect('case_race_second');
select dblink_disconnect('case_race_first');
select dblink_disconnect('case_race_setup');
rollback;
