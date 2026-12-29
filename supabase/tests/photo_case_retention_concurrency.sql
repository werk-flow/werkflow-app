-- The daily job deletes a photo case whose period has passed while somebody works on it (werk-flow/werkflow-planning#1281).
-- Both lock the case, then its Anfrage, and the job decides after that. So what came first counts: a new link, a further
-- request, an answer, a reopened or converted Anfrage or one with a new Wiedervorlage is never deleted, and after the
-- deletion the other call is refused. The office's own deletion keeps the same order with a Wiedervorlage. A
-- document restored from the trash keeps its Anfrage only when that came first, as without a race.
--
-- The sessions need committed rows, so this file writes one synthetic organization through dblink connections and
-- deletes it at the start (a run that broke off) and at the end. The main session only orchestrates and rolls back.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('retention_race_setup', 'dbname=postgres user=postgres');
select dblink_connect('retention_race_first', 'dbname=postgres user=postgres');
select dblink_connect('retention_race_second', 'dbname=postgres user=postgres');

create temporary table retention_race_cleanup (statement text) on commit drop;
insert into retention_race_cleanup values
  ('delete from public.organizations where id = ''12850000-0000-4000-8000-000000000010'''),
  ('delete from public.storage_purge_queue where organization_id = ''12850000-0000-4000-8000-000000000010'''),
  ('delete from auth.users where id = ''12850000-0000-4000-8000-000000000001''');
select dblink_exec('retention_race_setup', statement) from retention_race_cleanup;

-- Cases a and b were never sent, and their link ended 100 days ago. Every other one was sent and has an open further
-- request with an unsent photo. The Anfrage of 1 to 4 is open, every other one was closed 180 days ago. That of 9 and 0
-- has a document in the trash. The request's link still works for e and f; for the others it ended 10 days ago.
select dblink_exec('retention_race_setup', $setup$
do $$
declare
  v_race text;
  v_link_end interval;
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  ('12850000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'retention-race@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('12850000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Fristrennen',
   '12850000-0000-4000-8000-000000000001', 'RETRAC');
  insert into public.automation_releases (organization_id) values ('12850000-0000-4000-8000-000000000010');
  insert into public.clients (id, organization_id, name) values
  ('12850000-0000-4000-8000-000000000020', '12850000-0000-4000-8000-000000000010', 'Rita Sommer');
  foreach v_race in array array['a', 'b', 'c', 'd', 'e', 'f', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0'] loop
    v_link_end := case when v_race in ('a', 'b') then interval '-100 days' when v_race in ('e', 'f') then interval '1 day'
      else interval '-10 days' end;
    insert into public.photo_cases (id, organization_id, customer_name, attempt_key, link_issued_at) values
    (('12850000-0000-4000-8000-00000000005' || v_race)::uuid, '12850000-0000-4000-8000-000000000010', 'Rita Sommer',
     gen_random_uuid(), now() + v_link_end - interval '14 days');
    if v_race not in ('a', 'b') then
      insert into public.client_requests (id, organization_id, request_number, summary, client_id, status, closed_reason,
        closed_by, closed_at)
      select ('12850000-0000-4000-8000-00000000004' || v_race)::uuid, '12850000-0000-4000-8000-000000000010',
        'ANF-FRIST-' || v_race, 'Heizung bleibt kalt', '12850000-0000-4000-8000-000000000020',
        case when closed then 'geschlossen' else 'offen' end::public.request_status,
        case when closed then 'kein_bedarf' end::public.request_close_reason,
        case when closed then '12850000-0000-4000-8000-000000000001'::uuid end,
        case when closed then now() - interval '180 days' end
      from (select v_race in ('c', 'd', 'e', 'f', '5', '6', '7', '8', '9', '0') as closed) as anfrage;
      update public.photo_cases set received_at = now() - interval '190 days',
        request_id = ('12850000-0000-4000-8000-00000000004' || v_race)::uuid
      where id = ('12850000-0000-4000-8000-00000000005' || v_race)::uuid;
      insert into public.photo_case_rounds (id, organization_id, case_id, attempt_key, wanted) values
      (('12850000-0000-4000-8000-00000000006' || v_race)::uuid, '12850000-0000-4000-8000-000000000010',
       ('12850000-0000-4000-8000-00000000005' || v_race)::uuid, gen_random_uuid(), 'Typenschild');
      insert into public.photo_case_files (id, organization_id, case_id, topic, slot, title, storage_path, size_bytes) values
      (('12850000-0000-4000-8000-00000000007' || v_race)::uuid, '12850000-0000-4000-8000-000000000010',
       ('12850000-0000-4000-8000-00000000005' || v_race)::uuid, 'nachgereicht', 'eins', 'Nachgereicht',
       '12850000-0000-4000-8000-000000000010/fotos/12850000-0000-4000-8000-00000000005' || v_race
         || '/12850000-0000-4000-8000-00000000007' || v_race || '.jpg', 1000);
    end if;
    if v_race in ('9', '0') then
      insert into public.documents (id, organization_id, storage_path, original_file_name, display_name, category, mime_type,
        size_bytes, uploaded_by) values
      (('12850000-0000-4000-8000-00000000008' || v_race)::uuid, '12850000-0000-4000-8000-000000000010',
       '12850000-0000-4000-8000-000000000010/plan-' || v_race || '.pdf', 'Plan.pdf', 'Plan ' || v_race || '.pdf', 'other',
       'application/pdf', 1000, '12850000-0000-4000-8000-000000000001');
      insert into public.document_links (organization_id, document_id, request_id, created_by) values
      ('12850000-0000-4000-8000-000000000010', ('12850000-0000-4000-8000-00000000008' || v_race)::uuid,
       ('12850000-0000-4000-8000-00000000004' || v_race)::uuid, '12850000-0000-4000-8000-000000000001');
      update public.documents set deleted_at = now(), deleted_by = '12850000-0000-4000-8000-000000000001'
      where id = ('12850000-0000-4000-8000-00000000008' || v_race)::uuid;
    end if;
    insert into public.photo_case_tokens (organization_id, case_id, round_id, kind, token_hash, expires_at) values
    ('12850000-0000-4000-8000-000000000010', ('12850000-0000-4000-8000-00000000005' || v_race)::uuid,
     case when v_race not in ('a', 'b') then ('12850000-0000-4000-8000-00000000006' || v_race)::uuid end,
     'link', '1285' || repeat(v_race, 60), now() + v_link_end);
  end loop;
end $$
$setup$);
select dblink_exec(session, 'set role service_role')
from unnest(array['retention_race_first', 'retention_race_second']) session;
create temporary table retention_race_second_pid on commit drop as
select pid from dblink('retention_race_second', 'select pg_backend_pid()') as second(pid integer);

-- Each call as the server sends it. All answer with one text, so one reader fits all.
create function pg_temp.job(p_race text) returns text language sql as $$
  select format($call$select public.apply_photo_case_retention('12850000-0000-4000-8000-000000000010',
    '12850000-0000-4000-8000-00000000005%s')$call$, p_race);
$$;
create function pg_temp.new_link(p_race text) returns text language sql as $$
  select format($call$select public.issue_photo_case_link('12850000-0000-4000-8000-000000000001',
    '12850000-0000-4000-8000-000000000010', '12850000-0000-4000-8000-00000000005%1$s',
    encode(extensions.digest('neu-%1$s', 'sha256'), 'hex'),
    encode(extensions.digest('neu-%1$s-code', 'sha256'), 'hex'))::text$call$, p_race);
$$;
create function pg_temp.reopening(p_race text) returns text language sql as $$
  select format($call$select (public.reopen_client_request('12850000-0000-4000-8000-000000000001',
    '12850000-0000-4000-8000-000000000010', '12850000-0000-4000-8000-00000000004%s')).status::text$call$, p_race);
$$;
create function pg_temp.answer(p_race text) returns text language sql as $$
  select format($call$select public.send_photo_case_round('12850000-0000-4000-8000-000000000010', '1285' || repeat(%1$L, 60),
    '12850000-0000-4000-8000-00000000006%1$s', 'Es klebt unten.', array['12850000-0000-4000-8000-00000000007%1$s'::uuid])::text$call$,
    p_race);
$$;
create function pg_temp.further_request(p_race text) returns text language sql as $$
  select format($call$select public.ask_photo_case_customer('12850000-0000-4000-8000-000000000001',
    '12850000-0000-4000-8000-000000000010', '12850000-0000-4000-8000-00000000005%1$s', gen_random_uuid(), 'Heizkörper',
    '12850000-0000-4000-8000-00000000006%1$s', encode(extensions.digest('mehr-%1$s', 'sha256'), 'hex'),
    encode(extensions.digest('mehr-%1$s-code', 'sha256'), 'hex'))::text$call$, p_race);
$$;
create function pg_temp.conversion(p_race text) returns text language sql as $$
  select format($call$select (public.convert_client_request_to_job('12850000-0000-4000-8000-000000000010',
    '12850000-0000-4000-8000-000000000001', '12850000-0000-4000-8000-00000000004%1$s',
    '{"title": "Heizung", "job_number": "FRIST-%1$s", "client_id": "12850000-0000-4000-8000-000000000020"}',
    '{}', current_date, '{}', '[]', '{}', 'fingerprint', null, null, false, null, false)).job_number$call$, p_race);
$$;
create function pg_temp.office_deletion(p_race text) returns text language sql as $$
  select format($call$select public.delete_photo_case('12850000-0000-4000-8000-000000000001',
    '12850000-0000-4000-8000-000000000010', '12850000-0000-4000-8000-00000000005%s', true, 0)::text$call$, p_race);
$$;
create function pg_temp.restoring(p_race text) returns text language sql as $$
  select format($call$select 'restored' || public.restore_document('12850000-0000-4000-8000-000000000001',
    '12850000-0000-4000-8000-000000000010', '12850000-0000-4000-8000-00000000008%1$s', 'Plan %1$s.pdf')::text$call$, p_race);
$$;
create function pg_temp.follow_up(p_race text) returns text language sql as $$
  select format($call$select (public.create_client_follow_up('12850000-0000-4000-8000-000000000010',
    '12850000-0000-4000-8000-000000000020', 'Noch einmal anrufen', null, '12850000-0000-4000-8000-000000000001', now(),
    'request', '12850000-0000-4000-8000-00000000004%s', '12850000-0000-4000-8000-000000000001')).title$call$, p_race);
$$;

-- Runs `p_first` and keeps it open until `p_second` waits for it; then `p_second` answers or is refused with `p_answer`.
create function pg_temp.expect_second(p_label text, p_first text, p_second text, p_answer text) returns void
language plpgsql as $$
declare
  v_second_pid integer := (select pid from retention_race_second_pid);
  v_answer text;
  v_error text;
begin
  perform dblink_exec('retention_race_first', 'begin');
  perform * from dblink('retention_race_first', p_first) as answer(value text);
  perform dblink_send_query('retention_race_second', p_second);
  -- The second call waits, or ends without waiting; the runner bounds the file.
  while cardinality(pg_blocking_pids(v_second_pid)) = 0 and dblink_is_busy('retention_race_second') = 1 loop
  end loop;
  if cardinality(pg_blocking_pids(v_second_pid)) = 0 then
    raise exception '%: the second call never waited', p_label;
  end if;
  perform dblink_exec('retention_race_first', 'commit');
  select value into v_answer from dblink_get_result('retention_race_second', false) as answer(value text);
  v_error := dblink_error_message('retention_race_second');
  perform * from dblink_get_result('retention_race_second', false) as answer(value text);
  if v_error is distinct from 'OK' then v_answer := v_error; end if;
  if coalesce(position(p_answer in v_answer), 0) = 0 then
    raise exception '%: the second call answered %', p_label, v_answer;
  end if;
end;
$$;
select pg_temp.expect_second('a new link, then the job', pg_temp.new_link('a'), pg_temp.job('a'), 'not_due');
select pg_temp.expect_second('the job, then a new link', pg_temp.job('b'), pg_temp.new_link('b'), 'photo_case_not_found');
select pg_temp.expect_second('the reopening, then the job', pg_temp.reopening('c'), pg_temp.job('c'), 'photos_deleted');
select pg_temp.expect_second('the job, then the reopening', pg_temp.job('d'), pg_temp.reopening('d'), 'request_not_found');
select pg_temp.expect_second('the answer, then the job', pg_temp.answer('e'), pg_temp.job('e'), 'not_due');
select pg_temp.expect_second('the job, then the answer', pg_temp.job('f'), pg_temp.answer('f'), 'false');
select pg_temp.expect_second('a further request, then the job', pg_temp.further_request('1'), pg_temp.job('1'), 'not_due');
select pg_temp.expect_second('the job, then a further request', pg_temp.job('2'), pg_temp.further_request('2'), '');
select pg_temp.expect_second('the Auftrag, then the job', pg_temp.conversion('3'), pg_temp.job('3'), 'photos_deleted');
select pg_temp.expect_second('the job, then the Auftrag', pg_temp.job('4'), pg_temp.conversion('4'), 'FRIST-4');
select pg_temp.expect_second('a Wiedervorlage, then the job', pg_temp.follow_up('5'), pg_temp.job('5'), 'photos_deleted');
select pg_temp.expect_second('the job, then a Wiedervorlage', pg_temp.job('6'), pg_temp.follow_up('6'),
  'follow-up request source mismatch');
select pg_temp.expect_second('a Wiedervorlage, then the office deletes', pg_temp.follow_up('7'), pg_temp.office_deletion('7'),
  'photo_case_in_use');
select pg_temp.expect_second('the office deletes, then a Wiedervorlage', pg_temp.office_deletion('8'), pg_temp.follow_up('8'),
  'follow-up request source mismatch');
select pg_temp.expect_second('a restored document, then the job', pg_temp.restoring('9'), pg_temp.job('9'), 'photos_deleted');
select pg_temp.expect_second('the job, then a restored document', pg_temp.job('0'), pg_temp.restoring('0'), 'restored');

-- What each race left: the Anfrage, how many further requests, and whether the customer's photo is sent or still waits.
do $$
declare
  v_left text;
begin
  select value into v_left from dblink('retention_race_setup', $read$
    select string_agg(concat_ws(' ', right(photo_case.id::text, 1), request.status,
      (select count(*) from public.photo_case_rounds round where round.case_id = photo_case.id),
      (select case when file.document_id is null then 'offen' else 'gesendet' end
        from public.photo_case_files file where file.case_id = photo_case.id)), ' | ' order by photo_case.id)
    from public.photo_cases photo_case
    left join public.client_requests request on request.id = photo_case.request_id
    where photo_case.organization_id = '12850000-0000-4000-8000-000000000010'
  $read$) as answer(value text);
  if v_left is distinct from '1 offen 2 offen | 2 offen 2 | 3 umgewandelt 1 | 4 umgewandelt 1 | 5 geschlossen 1'
    || ' | 7 geschlossen 1 offen | 9 geschlossen 1 | a 0 | c offen 1'
    || ' | e geschlossen 1 gesendet | f geschlossen 1 gesendet' then
    raise exception 'the job deleted what somebody just worked on, or left what is over: %', v_left;
  end if;
end $$;

select dblink_exec('retention_race_setup', statement) from retention_race_cleanup;
select dblink_disconnect('retention_race_second');
select dblink_disconnect('retention_race_first');
select dblink_disconnect('retention_race_setup');
rollback;
