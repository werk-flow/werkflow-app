-- The office converts, deletes, replaces or takes back while the customer answers what it asked for, and two people of
-- the office ask at once (werk-flow/werkflow-planning#1279). All lock the case and then its Anfrage, so the second one waits and
-- then meets what the first one did: an answer arrives or its customer learns why not, and none is deleted unread.
--
-- The sessions need committed rows, so this file writes one synthetic organization through dblink connections and
-- deletes it at the start (a run that broke off) and at the end. The main session only orchestrates and rolls back.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('round_race_setup', 'dbname=postgres user=postgres');
select dblink_connect('round_race_first', 'dbname=postgres user=postgres');
select dblink_connect('round_race_second', 'dbname=postgres user=postgres');

create temporary table round_race_cleanup (statement text) on commit drop;
insert into round_race_cleanup values
  ('delete from public.organizations where id = ''12830000-0000-4000-8000-000000000010'''),
  -- After the organization, whose photos queue their own purge.
  ('delete from public.storage_purge_queue where organization_id = ''12830000-0000-4000-8000-000000000010'''),
  ('delete from auth.users where id in (''12830000-0000-4000-8000-000000000001'', ''12830000-0000-4000-8000-000000000002'')');
select dblink_exec('round_race_setup', statement) from round_race_cleanup;

-- One case per race, each with its open request, one uploaded photo and a link whose hash repeats the race's number.
select dblink_exec('round_race_setup', $setup$
do $$
declare
  v_race text;
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  ('12830000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'round-race-admin@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now()),
  ('12830000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'round-race-office@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Max","last_name":"Mustermann"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('12830000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Nachreichrennen',
   '12830000-0000-4000-8000-000000000001', 'RNDRAC');
  insert into public.organization_members (organization_id, user_id, role) values
  ('12830000-0000-4000-8000-000000000010', '12830000-0000-4000-8000-000000000002', 'buero')
  on conflict do nothing;
  insert into public.automation_releases (organization_id) values ('12830000-0000-4000-8000-000000000010');
  insert into public.clients (id, organization_id, name) values
  ('12830000-0000-4000-8000-000000000020', '12830000-0000-4000-8000-000000000010', 'Rita Sommer');
  foreach v_race in array array['1', '2', '3', '4', '5', '6', '7', '8', '9'] loop
    insert into public.client_requests (id, organization_id, request_number, summary, client_id) values
    (('12830000-0000-4000-8000-00000000004' || v_race)::uuid, '12830000-0000-4000-8000-000000000010',
     'ANF-RENNEN-' || v_race, 'Heizung bleibt kalt', '12830000-0000-4000-8000-000000000020');
    insert into public.photo_cases (id, organization_id, customer_name, attempt_key, received_at, request_id) values
    (('12830000-0000-4000-8000-00000000005' || v_race)::uuid, '12830000-0000-4000-8000-000000000010', 'Rita Sommer',
     gen_random_uuid(), now(), ('12830000-0000-4000-8000-00000000004' || v_race)::uuid);
    insert into public.photo_case_rounds (id, organization_id, case_id, attempt_key, wanted) values
    (('12830000-0000-4000-8000-00000000006' || v_race)::uuid, '12830000-0000-4000-8000-000000000010',
     ('12830000-0000-4000-8000-00000000005' || v_race)::uuid, gen_random_uuid(), 'Typenschild');
    insert into public.photo_case_tokens (organization_id, case_id, round_id, kind, token_hash, expires_at) values
    ('12830000-0000-4000-8000-000000000010', ('12830000-0000-4000-8000-00000000005' || v_race)::uuid,
     ('12830000-0000-4000-8000-00000000006' || v_race)::uuid, 'link', '1283' || repeat(v_race, 60), now() + interval '1 day');
    insert into public.photo_case_files (id, organization_id, case_id, topic, slot, title, storage_path, size_bytes) values
    (('12830000-0000-4000-8000-00000000007' || v_race)::uuid, '12830000-0000-4000-8000-000000000010',
     ('12830000-0000-4000-8000-00000000005' || v_race)::uuid, 'nachgereicht', 'eins', 'Nachgereicht',
     '12830000-0000-4000-8000-000000000010/fotos/12830000-0000-4000-8000-00000000005' || v_race
       || '/12830000-0000-4000-8000-00000000007' || v_race || '.jpg', 1000);
  end loop;
end $$
$setup$);
select dblink_exec(session, 'set role service_role') from unnest(array['round_race_first', 'round_race_second']) session;
create temporary table round_race_second_pid on commit drop as
select pid from dblink('round_race_second', 'select pg_backend_pid()') as second(pid integer);

-- Each call as the server sends it. All answer with one text, so one reader fits all.
create function pg_temp.answer(p_race text) returns text language sql as $$
  select format($call$select public.send_photo_case_round('12830000-0000-4000-8000-000000000010', '1283' || repeat(%1$L, 60),
    '12830000-0000-4000-8000-00000000006%1$s', 'Es klebt unten.', array['12830000-0000-4000-8000-00000000007%1$s'::uuid])::text$call$,
    p_race);
$$;
create function pg_temp.conversion(p_race text) returns text language sql as $$
  select format($call$select (public.convert_client_request_to_job('12830000-0000-4000-8000-000000000010',
    '12830000-0000-4000-8000-000000000001', '12830000-0000-4000-8000-00000000004%1$s',
    '{"title": "Heizung", "job_number": "RENNEN-%1$s", "client_id": "12830000-0000-4000-8000-000000000020"}',
    '{}', current_date, '{}', '[]', '{}', 'fingerprint', null, null, false, null, false)).id::text$call$, p_race);
$$;
create function pg_temp.deletion(p_race text) returns text language sql as $$
  select format($call$select public.delete_photo_case('12830000-0000-4000-8000-000000000002',
    '12830000-0000-4000-8000-000000000010', '12830000-0000-4000-8000-00000000005%s', true, 0)::text$call$, p_race);
$$;
create function pg_temp.withdrawal(p_race text) returns text language sql as $$
  select format($call$select public.withdraw_photo_case_round('12830000-0000-4000-8000-000000000002',
    '12830000-0000-4000-8000-000000000010', '12830000-0000-4000-8000-00000000005%1$s',
    '12830000-0000-4000-8000-00000000006%1$s')::text$call$, p_race);
$$;
create function pg_temp.replacement(p_race text, p_wanted text) returns text language sql as $$
  select format($call$select public.ask_photo_case_customer('12830000-0000-4000-8000-000000000002',
    '12830000-0000-4000-8000-000000000010', '12830000-0000-4000-8000-00000000005%1$s', gen_random_uuid(), %2$L,
    '12830000-0000-4000-8000-00000000006%1$s', encode(extensions.digest(%2$L || %1$L, 'sha256'), 'hex'),
    encode(extensions.digest(%2$L || %1$L || '-code', 'sha256'), 'hex'))::text$call$, p_race, p_wanted);
$$;

-- Runs `p_first` and keeps it open until `p_second` waits for it; then `p_second` answers, or is refused with `p_refusal`.
create function pg_temp.expect_second(p_label text, p_first text, p_second text, p_refusal text) returns void
language plpgsql as $$
declare
  v_second_pid integer := (select pid from round_race_second_pid);
  v_error text;
begin
  perform dblink_exec('round_race_first', 'begin');
  perform * from dblink('round_race_first', p_first) as answer(value text);
  perform dblink_send_query('round_race_second', p_second);
  -- The second call waits, or ends without waiting; the runner bounds the file.
  while cardinality(pg_blocking_pids(v_second_pid)) = 0 and dblink_is_busy('round_race_second') = 1 loop
  end loop;
  if cardinality(pg_blocking_pids(v_second_pid)) = 0 then
    raise exception '%: the second call never waited', p_label;
  end if;
  perform dblink_exec('round_race_first', 'commit');
  perform * from dblink_get_result('round_race_second', false) as answer(value text);
  v_error := dblink_error_message('round_race_second');
  perform * from dblink_get_result('round_race_second', false) as answer(value text);
  if (p_refusal is null and v_error is distinct from 'OK')
    or (p_refusal is not null and coalesce(position(p_refusal in v_error), 0) = 0) then
    raise exception '%: the second call answered %', p_label, v_error;
  end if;
end;
$$;
select pg_temp.expect_second('the Auftrag, then the answer', pg_temp.conversion('1'), pg_temp.answer('1'), null);
select pg_temp.expect_second('the answer, then the Auftrag', pg_temp.answer('2'), pg_temp.conversion('2'), null);
select pg_temp.expect_second('the deletion, then the answer', pg_temp.deletion('3'), pg_temp.answer('3'), 'photo_link_invalid');
select pg_temp.expect_second('the answer, then the deletion', pg_temp.answer('4'), pg_temp.deletion('4'), 'photo_case_has_request');
select pg_temp.expect_second('the new request, then the answer to the old one', pg_temp.replacement('5', 'Heizkörper'),
  pg_temp.answer('5'), null);
select pg_temp.expect_second('the answer, then a new request', pg_temp.answer('6'), pg_temp.replacement('6', 'Heizkörper'),
  'photo_case_changed');
select pg_temp.expect_second('two people ask', pg_temp.replacement('7', 'Heizkörper'), pg_temp.replacement('7', 'Zählerstand'),
  'photo_case_changed');
select pg_temp.expect_second('taking back, then the answer', pg_temp.withdrawal('8'), pg_temp.answer('8'), 'photo_case_withdrawn');
select pg_temp.expect_second('the answer, then taking back', pg_temp.answer('9'), pg_temp.withdrawal('9'), 'photo_case_received');

-- What each race left: the requests with their answers, and where the photo belongs.
do $$
declare
  v_left text;
begin
  select value into v_left from dblink('round_race_setup', $read$
    select string_agg(concat_ws(' ', right(photo_case.id::text, 1),
      (select string_agg(round.wanted || case when round.answered_at is not null then '=da'
          when round.ended_at is not null then '=beendet' else '=offen' end, ',' order by round.asked_at)
        from public.photo_case_rounds round where round.case_id = photo_case.id),
      (select string_agg(case when link.job_id is not null then 'Auftrag' else 'Anfrage' end, '+' order by link.job_id nulls first)
        from public.photo_case_files file
        join public.document_links link on link.document_id = file.document_id
        where file.case_id = photo_case.id)), ' | ' order by photo_case.id)
    from public.photo_cases photo_case where photo_case.organization_id = '12830000-0000-4000-8000-000000000010'
  $read$) as answer(value text);
  if v_left is distinct from '1 Typenschild=da Anfrage+Auftrag | 2 Typenschild=da Anfrage+Auftrag | 4 Typenschild=da Anfrage'
    || ' | 5 Typenschild=da,Heizkörper=offen Anfrage | 6 Typenschild=da Anfrage | 7 Typenschild=beendet,Heizkörper=offen'
    || ' | 8 Typenschild=beendet | 9 Typenschild=da Anfrage' then
    raise exception 'an answer or a request is lost: %', v_left;
  end if;
end $$;

select dblink_exec('round_race_setup', statement) from round_race_cleanup;
select dblink_disconnect('round_race_second');
select dblink_disconnect('round_race_first');
select dblink_disconnect('round_race_setup');
rollback;
