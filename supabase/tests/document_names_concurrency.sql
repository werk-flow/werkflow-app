-- Two uploads of one name at once (werk-flow/werkflow-planning#1303). The
-- first session registers "image.jpg" without committing. The second one
-- finds the name free, waits at the unique index, and once the first
-- commits, looks again: both documents are saved, under two names.
--
-- Then the same upload of a personnel document twice at once, as the browser
-- repeats it after a lost answer (werk-flow/werkflow-planning#1213). The second
-- call waits for the document's lock and answers with the first one's document.
--
-- The sessions need committed rows, so this file writes one synthetic
-- organization through dblink connections and deletes it at the start (a run
-- that broke off) and at the end. Only the stack's superuser may open dblink
-- without password authentication; the main session only orchestrates and
-- rolls back.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('name_race_setup', 'dbname=postgres user=postgres');
select dblink_connect('name_race_first', 'dbname=postgres user=postgres');
select dblink_connect('name_race_second', 'dbname=postgres user=postgres');

create temporary table name_race_cleanup (statement text) on commit drop;
-- A personnel document holds on to its file's row, also when the organization goes, so it goes first.
insert into name_race_cleanup values
  ('delete from public.personnel_documents where organization_id = ''13031000-0000-4000-8000-000000000010'''),
  ('delete from public.organizations where id = ''13031000-0000-4000-8000-000000000010'''),
  ('delete from auth.users where id = ''13031000-0000-4000-8000-000000000001''');
select dblink_exec('name_race_setup', statement) from name_race_cleanup;

select dblink_exec('name_race_setup', $setup$
do $$
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  ('13031000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'name-race-admin@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('13031000-0000-4000-8000-000000000010', 'Document name race SQL',
   '13031000-0000-4000-8000-000000000001', 'DOCNAMER');
  insert into public.employee_records (id, organization_id) values
  ('13031000-0000-4000-8000-000000000020', '13031000-0000-4000-8000-000000000010');
end $$;
$setup$);

create function pg_temp.upload_statement(p_id text) returns text language sql as $$
  select format('select (public.finalize_document_upload(%L, %L, %L, null, %L, %L, %L, %L, %L, 10, null, null)).display_name',
    '13031000-0000-4000-8000-000000000001', '13031000-0000-4000-8000-000000000010', p_id,
    '13031000-0000-4000-8000-000000000010/' || p_id || '/image.jpg', 'image.jpg', 'image.jpg', 'photo', 'image/jpeg');
$$;

-- Waits until the second session waits for the first one, with a deadline.
create function pg_temp.await_second_session() returns void language plpgsql as $$
declare
  v_pid integer := (select pid from name_race_second_session);
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
begin
  while cardinality(pg_blocking_pids(v_pid)) = 0 loop
    if clock_timestamp() > v_deadline then
      raise exception 'the second call never waited for the first one';
    end if;
  end loop;
end;
$$;

select dblink_exec('name_race_first', 'begin');
select * from dblink('name_race_first', pg_temp.upload_statement('13031000-0000-4000-8000-000000000041'))
  as first_upload(display_name text);
create temporary table name_race_second_session on commit drop as
  select pid from dblink('name_race_second', 'select pg_backend_pid()') as session(pid integer);
select dblink_send_query('name_race_second', pg_temp.upload_statement('13031000-0000-4000-8000-000000000042'));

select pg_temp.await_second_session();
select dblink_exec('name_race_first', 'commit');

do $$
declare
  v_name text;
  v_names text[];
begin
  select display_name into v_name from dblink_get_result('name_race_second') as second_upload(display_name text);
  perform * from dblink_get_result('name_race_second') as second_upload(display_name text);
  if v_name is distinct from 'image (1).jpg' then
    raise exception 'the second upload stored the name %', v_name;
  end if;
  select names into v_names from dblink('name_race_setup', $read$
    select array_agg(display_name order by display_name) from public.documents
    where organization_id = '13031000-0000-4000-8000-000000000010'
  $read$) as stored(names text[]);
  if v_names is distinct from array['image (1).jpg', 'image.jpg'] then
    raise exception 'the two uploads left the names %', v_names;
  end if;
end $$;

-- Each finalize copied the file to a key of its own, so the paths differ.
create function pg_temp.personnel_statement(p_file text) returns text language sql as $$
  select format('select public.finalize_personnel_document_metadata(%L, %L, %L, %L, %L, %L, %L, %L, %L, %L, 10, %L, %L, %L, null, %L, %L)',
    '13031000-0000-4000-8000-000000000001', '13031000-0000-4000-8000-000000000010',
    '13031000-0000-4000-8000-000000000020', '13031000-0000-4000-8000-000000000043', 'organization-documents',
    '13031000-0000-4000-8000-000000000010/13031000-0000-4000-8000-000000000043/' || p_file,
    'Arbeitsvertrag.pdf', 'Arbeitsvertrag.pdf', 'other', 'application/pdf', 'Vertrag', 'personnel_standard', 'valid',
    '13031000-0000-4000-8000-000000000050', repeat('1', 64));
$$;

select dblink_exec('name_race_first', 'begin');
select * from dblink('name_race_first', pg_temp.personnel_statement('erste-kopie.pdf')) as first_call(document_id uuid);
select dblink_send_query('name_race_second', pg_temp.personnel_statement('zweite-kopie.pdf'));
select pg_temp.await_second_session();
select dblink_exec('name_race_first', 'commit');

do $$
declare
  v_document_id uuid;
  v_paths text[];
begin
  select document_id into v_document_id from dblink_get_result('name_race_second') as second_call(document_id uuid);
  perform * from dblink_get_result('name_race_second') as second_call(document_id uuid);
  if v_document_id is distinct from '13031000-0000-4000-8000-000000000043'::uuid then
    raise exception 'the repeated personnel upload answered with the document %', v_document_id;
  end if;
  select paths into v_paths from dblink('name_race_setup', $read$
    select array_agg(document.storage_path) from public.documents document
    join public.personnel_documents protected on protected.document_id = document.id
    where document.organization_id = '13031000-0000-4000-8000-000000000010'
  $read$) as stored(paths text[]);
  if v_paths is distinct from array[
    '13031000-0000-4000-8000-000000000010/13031000-0000-4000-8000-000000000043/erste-kopie.pdf'
  ] then
    raise exception 'the repeated personnel upload left the files %', v_paths;
  end if;
end $$;

select dblink_exec('name_race_setup', statement) from name_race_cleanup;
select dblink_disconnect('name_race_second');
select dblink_disconnect('name_race_first');
select dblink_disconnect('name_race_setup');
rollback;
