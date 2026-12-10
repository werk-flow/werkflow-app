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
-- organization through dblink connections and deletes it at the end. Every
-- worktree shares the stack, so each run draws its own ids and removes only
-- its own rows; it also removes what a run that broke off left more than ten
-- minutes ago. Only the stack's superuser may open dblink without password
-- authentication; the main session only orchestrates and rolls back.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('photo_race_setup', 'dbname=postgres user=postgres');
select dblink_connect('photo_race_first', 'dbname=postgres user=postgres');
select dblink_connect('photo_race_second', 'dbname=postgres user=postgres');
select dblink_connect('photo_race_delete', 'dbname=postgres user=postgres');

-- This run's ids: an Admin, a field worker, their organization and job, and two photos.
create temporary table photo_race_ids on commit drop as
select gen_random_uuid() as admin_id, gen_random_uuid() as worker_id, gen_random_uuid() as organization_id,
  gen_random_uuid() as job_id, gen_random_uuid() as deleted_id, gen_random_uuid() as raced_id;
create function pg_temp.ids() returns photo_race_ids language sql as 'select * from photo_race_ids';

-- A run that broke off before its cleanup, at least ten minutes ago: never a run under way.
select dblink_exec('photo_race_setup', $sweep$
do $$
declare
  v_stale uuid[] := array(
    select stale.id from auth.users stale
    where stale.email like 'photo-race-%@example.test' and stale.created_at < now() - interval '10 minutes'
  );
begin
  delete from public.storage_purge_queue queued where queued.organization_id in (
    select organization.id from public.organizations organization where organization.admin_id = any(v_stale)
  );
  delete from public.organizations organization where organization.admin_id = any(v_stale);
  delete from auth.users stale where stale.id = any(v_stale);
end $$
$sweep$);

create temporary table photo_race_cleanup on commit drop as
select format('delete from public.storage_purge_queue where organization_id = %L', organization_id) as statement
from photo_race_ids
union all
select format('delete from public.organizations where id = %L', organization_id) from photo_race_ids
union all
select format('delete from auth.users where id in (%L, %L)', admin_id, worker_id) from photo_race_ids;

select dblink_exec('photo_race_setup', format($setup$
do $$
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  (%1$L, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'photo-race-admin-' || %1$L || '@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now()),
  (%2$L, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'photo-race-worker-' || %2$L || '@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Max","last_name":"Mustermann"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  (%3$L, 'Haustechnik Sonnenberg Fotos', %1$L, upper(left(md5(%3$L), 8)));
  insert into public.organization_members (organization_id, user_id, role) values
  (%3$L, %2$L, 'employee')
  on conflict do nothing;
  insert into public.jobs (id, organization_id, project_id, title, job_number, created_by) values
  (%4$L, %3$L, null, 'Heizungstausch', 'PHOTO-1', %1$L);
  insert into public.job_assignments (organization_id, job_id, user_id, assigned_by) values
  (%3$L, %4$L, %2$L, %1$L);
end $$
$setup$, admin_id, worker_id, organization_id, job_id)) from photo_race_ids;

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
    select (public.finalize_document_upload(%1$L, %2$L, %3$L, null, %4$L,
      'Heizraum.jpg', 'Heizraum.jpg', 'photo', 'image/jpeg', 9, 'job', %5$L)).id
  $register$, ids.worker_id, ids.organization_id, p_document_id,
    ids.organization_id || '/' || p_document_id || '/' || ids.worker_id || '/' || p_attempt || '-~foto',
    ids.job_id)
  from pg_temp.ids() ids;
$$;

-- An Admin's two steps: the photo goes to the trash, then is deleted for good.
create function pg_temp.trash(p_document_id uuid) returns text language sql as $$
  select format('select 1 from public.trash_document(%L, %L, %L)', ids.admin_id, ids.organization_id, p_document_id)
  from pg_temp.ids() ids;
$$;
create function pg_temp.permanent_deletion(p_document_id uuid) returns text language sql as $$
  select format('select 1 from public.permanently_delete_document(%L, %L, %L)',
    ids.admin_id, ids.organization_id, p_document_id)
  from pg_temp.ids() ids;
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
  select rows from pg_temp.ids() ids, dblink('photo_race_setup', format($read$
    select count(*)::integer from public.documents where organization_id = %L and id = %L
  $read$, ids.organization_id, p_document_id)) as registered(rows integer);
$$;

-- A registration after the permanent deletion is refused and writes nothing.
select * from dblink('photo_race_first', pg_temp.registration((pg_temp.ids()).deleted_id, '1')) as registered(id uuid);
select * from dblink('photo_race_first', pg_temp.trash((pg_temp.ids()).deleted_id)) as done(step integer);
select * from dblink('photo_race_first', pg_temp.permanent_deletion((pg_temp.ids()).deleted_id)) as done(step integer);
select dblink_send_query('photo_race_first', pg_temp.registration((pg_temp.ids()).deleted_id, '2'));
do $$
declare
  v_error text := pg_temp.registration_error('photo_race_first');
begin
  if v_error not like '%already_finalized%' then
    raise exception 'a registration after the permanent deletion answered: %', v_error;
  end if;
  if pg_temp.registered_rows((pg_temp.ids()).deleted_id) is distinct from 0 then
    raise exception 'a registration after the permanent deletion registered the deleted photo again';
  end if;
end $$;

-- Two resends of a registered photo race its permanent deletion: the deletion
-- has removed the row and written its event, and has not committed. Both
-- resends wait for it, and once it commits, both are refused.
select * from dblink('photo_race_first', pg_temp.registration((pg_temp.ids()).raced_id, '1')) as registered(id uuid);
select * from dblink('photo_race_first', pg_temp.trash((pg_temp.ids()).raced_id)) as done(step integer);
select dblink_exec('photo_race_delete', 'begin');
select * from dblink('photo_race_delete', pg_temp.permanent_deletion((pg_temp.ids()).raced_id)) as done(step integer);
select dblink_send_query('photo_race_first', pg_temp.registration((pg_temp.ids()).raced_id, '2'));
select dblink_send_query('photo_race_second', pg_temp.registration((pg_temp.ids()).raced_id, '3'));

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
  if pg_temp.registered_rows((pg_temp.ids()).raced_id) is distinct from 0 then
    raise exception 'a resend racing the permanent deletion registered the deleted photo again';
  end if;
end $$;

select dblink_exec('photo_race_setup', statement) from photo_race_cleanup;
-- The stack is every worktree's: this run's committed rows are gone again.
do $$
declare
  v_rows integer;
begin
  select rows into v_rows from pg_temp.ids() ids, dblink('photo_race_setup', format($read$
    select ((select count(*) from public.organizations where id = %1$L)
      + (select count(*) from public.document_audit_events where organization_id = %1$L)
      + (select count(*) from public.storage_purge_queue where organization_id = %1$L)
      + (select count(*) from auth.users where id in (%2$L, %3$L)))::integer
  $read$, ids.organization_id, ids.admin_id, ids.worker_id)) as remaining(rows integer);
  if v_rows is distinct from 0 then
    raise exception 'the race test left % committed rows on the shared stack', v_rows;
  end if;
end $$;
select dblink_disconnect('photo_race_delete');
select dblink_disconnect('photo_race_second');
select dblink_disconnect('photo_race_first');
select dblink_disconnect('photo_race_setup');
rollback;
