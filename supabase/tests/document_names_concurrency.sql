-- Two uploads of one name at once (werk-flow/werkflow-planning#1303). The
-- first session registers "image.jpg" without committing. The second one
-- finds the name free, waits at the unique index, and once the first
-- commits, looks again: both documents are saved, under two names.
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
insert into name_race_cleanup values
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
end $$;
$setup$);

create function pg_temp.upload_statement(p_id text) returns text language sql as $$
  select format('select (public.finalize_document_upload(%L, %L, %L, null, %L, %L, %L, %L, %L, 10, null, null)).display_name',
    '13031000-0000-4000-8000-000000000001', '13031000-0000-4000-8000-000000000010', p_id,
    '13031000-0000-4000-8000-000000000010/' || p_id || '/image.jpg', 'image.jpg', 'image.jpg', 'photo', 'image/jpeg');
$$;

select dblink_exec('name_race_first', 'begin');
select * from dblink('name_race_first', pg_temp.upload_statement('13031000-0000-4000-8000-000000000041'))
  as first_upload(display_name text);
create temporary table name_race_second_session on commit drop as
  select pid from dblink('name_race_second', 'select pg_backend_pid()') as session(pid integer);
select dblink_send_query('name_race_second', pg_temp.upload_statement('13031000-0000-4000-8000-000000000042'));

do $$
declare
  v_pid integer := (select pid from name_race_second_session);
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
begin
  while cardinality(pg_blocking_pids(v_pid)) = 0 loop
    if clock_timestamp() > v_deadline then
      raise exception 'the second upload never waited for the first one';
    end if;
  end loop;
end $$;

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

select dblink_exec('name_race_setup', statement) from name_race_cleanup;
select dblink_disconnect('name_race_second');
select dblink_disconnect('name_race_first');
select dblink_disconnect('name_race_setup');
rollback;
