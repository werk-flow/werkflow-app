-- A permanently deleted document never registers again
-- (20271210110000_refuse_registering_a_permanently_deleted_document.sql,
-- werk-flow/werkflow-planning#835). A phone resends a photo's registration
-- until it hears an answer, so a resend can reach finalize_document_upload
-- after the first send registered the photo and an Admin permanently deleted
-- it. The registration refuses such an id with `already_finalized`, and the
-- registration and the permanent deletion of one id take one lock: a resend
-- that starts while the deletion runs waits for it and is then refused.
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
select dblink_connect('photo_race_setup', 'dbname=postgres user=postgres');
select dblink_connect('photo_race_first', 'dbname=postgres user=postgres');
select dblink_connect('photo_race_second', 'dbname=postgres user=postgres');
select dblink_connect('photo_race_delete', 'dbname=postgres user=postgres');

create temporary table photo_race_cleanup (statement text) on commit drop;
insert into photo_race_cleanup values
  ('delete from public.storage_purge_queue where organization_id = ''83500000-0000-4000-8000-000000000010'''),
  ('delete from public.organizations where id = ''83500000-0000-4000-8000-000000000010'''),
  ('delete from auth.users where id in (''83500000-0000-4000-8000-000000000001'', ''83500000-0000-4000-8000-000000000002'')');
select dblink_exec('photo_race_setup', statement) from photo_race_cleanup;

select dblink_exec('photo_race_setup', $setup$
do $$
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  ('83500000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'photo-race-admin@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now()),
  ('83500000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'photo-race-worker@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Max","last_name":"Mustermann"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('83500000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Fotos',
   '83500000-0000-4000-8000-000000000001', 'PHOTRC');
  insert into public.organization_members (organization_id, user_id, role) values
  ('83500000-0000-4000-8000-000000000010', '83500000-0000-4000-8000-000000000002', 'employee')
  on conflict do nothing;
  insert into public.jobs (id, organization_id, project_id, title, job_number, created_by) values
  ('83500000-0000-4000-8000-000000000020', '83500000-0000-4000-8000-000000000010', null,
   'Heizungstausch', 'PHOTO-1', '83500000-0000-4000-8000-000000000001');
  insert into public.job_assignments (organization_id, job_id, user_id, assigned_by) values
  ('83500000-0000-4000-8000-000000000010', '83500000-0000-4000-8000-000000000020',
   '83500000-0000-4000-8000-000000000002', '83500000-0000-4000-8000-000000000001');
end $$
$setup$);
-- The server's calls run as the service role; the setup session stays the
-- owner, for the reads and the cleanup.
select dblink_exec(session, 'set role service_role')
from unnest(array['photo_race_first', 'photo_race_second', 'photo_race_delete']) session;
create temporary table photo_race_pids on commit drop as
select session, (select pid from dblink(session, 'select pg_backend_pid()') as backend(pid integer)) as pid
from unnest(array['photo_race_first', 'photo_race_second']) session;

-- The field worker's registration of a photo of the job, as the server sends
-- it, with a key of the attempt's own.
create function pg_temp.registration(p_document_id uuid, p_attempt text) returns text language sql as $$
  select format($register$
    select (public.finalize_document_upload('83500000-0000-4000-8000-000000000002',
      '83500000-0000-4000-8000-000000000010', %1$L, null,
      %2$L, 'Heizraum.jpg', 'Heizraum.jpg', 'photo', 'image/jpeg', 9,
      'job', '83500000-0000-4000-8000-000000000020')).id
  $register$, p_document_id,
    '83500000-0000-4000-8000-000000000010/' || p_document_id || '/83500000-0000-4000-8000-000000000002/'
      || p_attempt || '-~foto');
$$;

-- An Admin's two steps: the photo goes to the trash, then is deleted for good.
create function pg_temp.trash(p_document_id uuid) returns text language sql as $$
  select format($trash$
    select 1 from public.trash_document('83500000-0000-4000-8000-000000000001',
      '83500000-0000-4000-8000-000000000010', %L)
  $trash$, p_document_id);
$$;
create function pg_temp.permanent_deletion(p_document_id uuid) returns text language sql as $$
  select format($delete$
    select 1 from public.permanently_delete_document('83500000-0000-4000-8000-000000000001',
      '83500000-0000-4000-8000-000000000010', %L)
  $delete$, p_document_id);
$$;

-- The error a registration sent with dblink_send_query ended in, 'OK' for none.
create function pg_temp.registration_error(p_session text) returns text language plpgsql as $$
declare
  v_error text;
begin
  perform * from dblink_get_result(p_session, false) as result(id uuid);
  v_error := dblink_error_message(p_session);
  perform * from dblink_get_result(p_session, false) as result(id uuid);
  return v_error;
end;
$$;

-- The document rows the id holds, as every session sees them after the commits.
create function pg_temp.registered_rows(p_document_id uuid) returns integer language sql as $$
  select rows from dblink('photo_race_setup', format($read$
    select count(*)::integer from public.documents
    where organization_id = '83500000-0000-4000-8000-000000000010' and id = %L
  $read$, p_document_id)) as registered(rows integer);
$$;

-- A registration after the permanent deletion is refused and writes nothing.
select * from dblink('photo_race_first', pg_temp.registration('83500000-0000-4000-8000-000000000030', '1')) as registered(id uuid);
select * from dblink('photo_race_first', pg_temp.trash('83500000-0000-4000-8000-000000000030')) as done(step integer);
select * from dblink('photo_race_first', pg_temp.permanent_deletion('83500000-0000-4000-8000-000000000030')) as done(step integer);
select dblink_send_query('photo_race_first', pg_temp.registration('83500000-0000-4000-8000-000000000030', '2'));
do $$
declare
  v_error text := pg_temp.registration_error('photo_race_first');
begin
  if v_error not like '%already_finalized%' then
    raise exception 'a registration after the permanent deletion answered: %', v_error;
  end if;
  if pg_temp.registered_rows('83500000-0000-4000-8000-000000000030') is distinct from 0 then
    raise exception 'a registration after the permanent deletion registered the deleted photo again';
  end if;
end $$;

-- Two resends of a registered photo race its permanent deletion: the deletion
-- has removed the row and written its event, and has not committed. Both
-- resends wait for it, and once it commits, both are refused.
select * from dblink('photo_race_first', pg_temp.registration('83500000-0000-4000-8000-000000000031', '1')) as registered(id uuid);
select * from dblink('photo_race_first', pg_temp.trash('83500000-0000-4000-8000-000000000031')) as done(step integer);
select dblink_exec('photo_race_delete', 'begin');
select * from dblink('photo_race_delete', pg_temp.permanent_deletion('83500000-0000-4000-8000-000000000031')) as done(step integer);
select dblink_send_query('photo_race_first', pg_temp.registration('83500000-0000-4000-8000-000000000031', '2'));
select dblink_send_query('photo_race_second', pg_temp.registration('83500000-0000-4000-8000-000000000031', '3'));

do $$
declare
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
begin
  while exists (select 1 from photo_race_pids where cardinality(pg_blocking_pids(pid)) = 0) loop
    if clock_timestamp() > v_deadline then
      raise exception 'a resend never waited for the permanent deletion under way';
    end if;
  end loop;
end $$;

select dblink_exec('photo_race_delete', 'commit');

do $$
declare
  v_session text;
  v_error text;
begin
  foreach v_session in array array['photo_race_first', 'photo_race_second'] loop
    v_error := pg_temp.registration_error(v_session);
    if v_error not like '%already_finalized%' then
      raise exception 'a resend racing the permanent deletion answered: %', v_error;
    end if;
  end loop;
  if pg_temp.registered_rows('83500000-0000-4000-8000-000000000031') is distinct from 0 then
    raise exception 'a resend racing the permanent deletion registered the deleted photo again';
  end if;
end $$;

select dblink_exec('photo_race_setup', statement) from photo_race_cleanup;
-- The stack is every worktree's: the committed rows are gone again.
do $$
declare
  v_rows integer;
begin
  select rows into v_rows from dblink('photo_race_setup', $read$
    select ((select count(*) from public.organizations where id = '83500000-0000-4000-8000-000000000010')
      + (select count(*) from public.document_audit_events
        where organization_id = '83500000-0000-4000-8000-000000000010')
      + (select count(*) from public.storage_purge_queue
        where organization_id = '83500000-0000-4000-8000-000000000010')
      + (select count(*) from auth.users
        where id in ('83500000-0000-4000-8000-000000000001', '83500000-0000-4000-8000-000000000002')))::integer
  $read$) as remaining(rows integer);
  if v_rows is distinct from 0 then
    raise exception 'the race test left % committed rows on the shared stack', v_rows;
  end if;
end $$;
select dblink_disconnect('photo_race_delete');
select dblink_disconnect('photo_race_second');
select dblink_disconnect('photo_race_first');
select dblink_disconnect('photo_race_setup');
rollback;

