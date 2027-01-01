-- Two uploads of one name at once (werk-flow/werkflow-planning#1303). The
-- first session registers "image.jpg" without committing. The second one
-- finds the name free, waits at the unique index, and once the first
-- commits, looks again: both documents are saved, under two names.
--
-- Then the same upload of a personnel document twice at once, as the browser
-- repeats it after a lost answer (werk-flow/werkflow-planning#1213). The second
-- call waits for the document's lock and answers with the first one's document.
--
-- Finally a move into a child while its parent goes to the trash, a copy and
-- a new subfolder in a folder that goes there, two managers moving folders into
-- each other, and an office member who is suspended while they write
-- (werk-flow/werkflow-planning#1527).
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
  ('delete from auth.users where id in (''13031000-0000-4000-8000-000000000001'', ''13031000-0000-4000-8000-000000000002'')');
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
   '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now()),
  ('13031000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'name-race-office@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Max","last_name":"Mustermann"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('13031000-0000-4000-8000-000000000010', 'Document name race SQL',
   '13031000-0000-4000-8000-000000000001', 'DOCNAMER');
  insert into public.organization_members (organization_id, user_id, role) values
  ('13031000-0000-4000-8000-000000000010', '13031000-0000-4000-8000-000000000002', 'buero');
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
create function pg_temp.await_second_session(p_allow_completion boolean default false) returns void language plpgsql as $$
declare
  v_pid integer := (select pid from name_race_second_session);
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
begin
  while cardinality(pg_blocking_pids(v_pid)) = 0 loop
    if p_allow_completion and dblink_is_busy('name_race_second') = 0 then return; end if;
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

-- A move into a child has not committed when another manager trashes
-- its parent. The deletion must see and trash the arriving document.
do $$
declare
  v_admin constant uuid := '13031000-0000-4000-8000-000000000001';
  v_org constant uuid := '13031000-0000-4000-8000-000000000010';
  v_parent constant uuid := '13031000-0000-4000-8000-000000000060';
  v_child constant uuid := '13031000-0000-4000-8000-000000000061';
  v_document constant uuid := '13031000-0000-4000-8000-000000000041';
  v_deleted integer;
begin
  perform dblink_exec('name_race_setup', format($sql$
    insert into public.document_folders (id, organization_id, parent_folder_id, name, created_by)
    values (%1$L, %3$L, null, 'Pläne', %4$L), (%2$L, %3$L, %1$L, 'Fotos', %4$L)
  $sql$, v_parent, v_child, v_org, v_admin));
  perform dblink_exec('name_race_first', 'begin');
  perform * from dblink('name_race_first', format(
    'select (public.move_document(%L, %L, %L, %L, %L)).id', v_admin, v_org, v_document, v_child, 'image.jpg'
  )) as moved(id uuid);
  perform dblink_send_query('name_race_second', format(
    'select public.delete_document_folder(%L, %L, %L)', v_admin, v_org, v_parent
  ));
  -- A deletion that missed the move can finish without ever waiting.
  perform pg_temp.await_second_session(true);
  perform dblink_exec('name_race_first', 'commit');
  select n into v_deleted from dblink_get_result('name_race_second') as deletion(n integer);
  perform * from dblink_get_result('name_race_second') as deletion(n integer);
  if v_deleted is distinct from 1 or not exists (
    select 1 from public.documents d join public.document_folders f on f.id = d.folder_id
    where d.organization_id = v_org and d.id = v_document and f.id = v_child
      and d.deleted_at is not null and f.deleted_at is not null
  ) then raise exception 'folder deletion missed the document moved into its child'; end if;
end $$;

-- A copy and a new subfolder hold only their foreign key's lock on the folder.
-- Its deletion waits for them too: it trashes the copy, and it is refused
-- for a subfolder it could not lock.
do $$
declare
  v_admin constant uuid := '13031000-0000-4000-8000-000000000001';
  v_org constant uuid := '13031000-0000-4000-8000-000000000010';
  v_source constant uuid := '13031000-0000-4000-8000-000000000042';
  v_copy constant uuid := '13031000-0000-4000-8000-000000000044';
  v_copied_into constant uuid := '13031000-0000-4000-8000-000000000064';
  v_extended constant uuid := '13031000-0000-4000-8000-000000000065';
  v_deleted integer;
  v_error text;
begin
  perform dblink_exec('name_race_setup', format($sql$
    insert into public.document_folders (id, organization_id, name, created_by)
    values (%1$L, %3$L, 'Kopien', %4$L), (%2$L, %3$L, 'Aufmaß', %4$L)
  $sql$, v_copied_into, v_extended, v_org, v_admin));

  perform dblink_exec('name_race_first', 'begin');
  perform * from dblink('name_race_first', format(
    'select (public.copy_document(%L, %L, %L, %L, %L, %L, %L)).id', v_admin, v_org, v_source, v_copy,
    v_copied_into, v_org || '/' || v_copy || '/image.jpg', 'image.jpg'
  )) as copied(id uuid);
  perform dblink_send_query('name_race_second', format(
    'select public.delete_document_folder(%L, %L, %L)', v_admin, v_org, v_copied_into
  ));
  perform pg_temp.await_second_session(true);
  perform dblink_exec('name_race_first', 'commit');
  select n into v_deleted from dblink_get_result('name_race_second') as deletion(n integer);
  perform * from dblink_get_result('name_race_second') as deletion(n integer);
  if v_deleted is distinct from 1 or not exists (
    select 1 from public.documents where id = v_copy and deleted_at is not null
  ) then raise exception 'folder deletion missed the document copied into it'; end if;

  perform dblink_exec('name_race_first', 'begin');
  perform dblink_exec('name_race_first', format(
    'insert into public.document_folders (organization_id, parent_folder_id, name, created_by) values (%L, %L, %L, %L)',
    v_org, v_extended, 'Skizzen', v_admin
  ));
  perform dblink_send_query('name_race_second', format(
    'select public.delete_document_folder(%L, %L, %L)', v_admin, v_org, v_extended
  ));
  perform pg_temp.await_second_session(true);
  perform dblink_exec('name_race_first', 'commit');
  perform * from dblink_get_result('name_race_second', false) as deletion(n integer);
  v_error := split_part(dblink_error_message('name_race_second'), chr(10), 1);
  perform * from dblink_get_result('name_race_second', false) as deletion(n integer);
  if v_error is distinct from 'ERROR:  delete_failed' or not exists (
    select 1 from public.document_folders where id = v_extended and deleted_at is null
  ) then raise exception 'folder deletion missed the subfolder created in it: %', v_error; end if;
end $$;

-- Both destinations are roots before either move. The second move must
-- check ancestry again after the first commits.
do $$
declare
  v_admin constant uuid := '13031000-0000-4000-8000-000000000001';
  v_org constant uuid := '13031000-0000-4000-8000-000000000010';
  v_a constant uuid := '13031000-0000-4000-8000-000000000062';
  v_b constant uuid := '13031000-0000-4000-8000-000000000063';
  v_move constant text := 'select (public.move_document_folder(%L, %L, %L, %L)).id';
begin
  perform dblink_exec('name_race_setup', format($sql$
    insert into public.document_folders (id, organization_id, name, created_by)
    values (%1$L, %3$L, 'A', %4$L), (%2$L, %3$L, 'B', %4$L)
  $sql$, v_a, v_b, v_org, v_admin));
  perform dblink_exec('name_race_first', 'begin');
  perform * from dblink('name_race_first', format(v_move, v_admin, v_org, v_a, v_b)) as moved(id uuid);
  perform dblink_send_query('name_race_second', format(v_move, v_admin, v_org, v_b, v_a));
  perform pg_temp.await_second_session();
  perform dblink_exec('name_race_first', 'commit');
  perform * from dblink_get_result('name_race_second', false) as moved(id uuid);
  if split_part(dblink_error_message('name_race_second'), chr(10), 1) is distinct from 'ERROR:  invalid_target' then
    raise exception 'the opposite move did not refuse the new descendant: %', dblink_error_message('name_race_second');
  end if;
  perform * from dblink_get_result('name_race_second', false) as moved(id uuid);
  if (select parent_folder_id from public.document_folders where id = v_a) is distinct from v_b
    or not exists (select 1 from public.document_folders where id = v_b and parent_folder_id is null)
  then raise exception 'the two folder moves did not leave A below B and B at the root'; end if;
end $$;

-- The suspension has not committed when the office member writes. Each write
-- waits for it and is then refused.
do $$
declare
  v_admin constant uuid := '13031000-0000-4000-8000-000000000001';
  v_office constant uuid := '13031000-0000-4000-8000-000000000002';
  v_org constant uuid := '13031000-0000-4000-8000-000000000010';
  v_live constant uuid := '13031000-0000-4000-8000-000000000042';
  v_trashed constant uuid := '13031000-0000-4000-8000-000000000041';
  v_a constant uuid := '13031000-0000-4000-8000-000000000062';
  v_b constant uuid := '13031000-0000-4000-8000-000000000063';
  v_transition constant text := 'select public.set_personnel_access_transition(%1$L, %2$L,
    (select id from public.employee_records where organization_id = %2$L and user_id = %3$L),
    %4$s, %5$L, clock_timestamp(), %6$L, gen_random_uuid(), %7$L)';
  v_version integer := 0;
  v_write record;
  v_error text;
begin
  for v_write in select * from (values
    ('upload', format('select public.finalize_document_upload(%L, %L, gen_random_uuid(), %L, %L, %L, %L, %L, %L, 10, null, null)::text',
      v_office, v_org, v_b, v_org || '/gesperrt/image.jpg', 'image.jpg', 'image.jpg', 'photo', 'image/jpeg'), 'not_a_member'),
    ('move', format('select public.move_document(%L, %L, %L, %L, %L)::text', v_office, v_org, v_live, v_b, 'image.jpg'), 'not_authorized'),
    ('restore', format('select public.restore_document(%L, %L, %L, %L)::text', v_office, v_org, v_trashed, 'image.jpg'), 'not_authorized'),
    ('folder move', format('select public.move_document_folder(%L, %L, %L, null)::text', v_office, v_org, v_a), 'not_authorized'),
    ('folder deletion', format('select public.delete_document_folder(%L, %L, %L)::text', v_office, v_org, v_b), 'not_authorized')
  ) as writes(label, statement, refusal) loop
    perform dblink_exec('name_race_first', 'begin');
    perform * from dblink('name_race_first', format(
      v_transition, v_admin, v_org, v_office, v_version, 'suspend_now', 'Test', repeat('a', 64)
    )) as suspended(id uuid);
    perform dblink_send_query('name_race_second', v_write.statement);
    perform pg_temp.await_second_session();
    perform dblink_exec('name_race_first', 'commit');
    perform * from dblink_get_result('name_race_second', false) as written(done text);
    v_error := split_part(dblink_error_message('name_race_second'), chr(10), 1);
    perform * from dblink_get_result('name_race_second', false) as written(done text);
    if v_error is distinct from 'ERROR:  ' || v_write.refusal then
      raise exception '% by a member suspended meanwhile ended with: %', v_write.label, v_error;
    end if;
    perform * from dblink('name_race_setup', format(
      v_transition, v_admin, v_org, v_office, v_version + 1, 'reactivate', 'Test', repeat('b', 64)
    )) as reactivated(id uuid);
    v_version := v_version + 2;
  end loop;
end $$;

select dblink_exec('name_race_setup', statement) from name_race_cleanup;
select dblink_disconnect('name_race_second');
select dblink_disconnect('name_race_first');
select dblink_disconnect('name_race_setup');
rollback;
