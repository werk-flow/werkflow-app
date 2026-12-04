-- A parent project lock held by offer conversion also blocks a job basis save.
-- Only these committed synthetic rows cross sessions; cleanup runs at both ends.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('basis_setup', 'dbname=postgres user=postgres');
select dblink_connect('basis_parent', 'dbname=postgres user=postgres');
select dblink_connect('basis_save', 'dbname=postgres user=postgres');
create temporary table basis_cleanup (statement text) on commit drop;
insert into basis_cleanup values
  ($cleanup$do $$ begin
    perform set_config('app.deleting_organization_ids', '38940000-0000-4000-8000-000000000010', true);
    delete from public.organizations where id = '38940000-0000-4000-8000-000000000010';
  end $$;$cleanup$),
  ('delete from auth.users where id = ''38940000-0000-4000-8000-000000000001''');
select dblink_exec('basis_setup', statement) from basis_cleanup;
select dblink_exec('basis_setup', $setup$
do $$ begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('38940000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'basis-lock@example.test', '', now(), '{}',
   '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('38940000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Lock',
   '38940000-0000-4000-8000-000000000001', 'BASISLOCK');
  insert into public.projects (id, organization_id, name, created_by) values
  ('38940000-0000-4000-8000-000000000060', '38940000-0000-4000-8000-000000000010',
   'Bad Musterstraße', '38940000-0000-4000-8000-000000000001');
  insert into public.jobs (id, organization_id, title, project_id, created_by) values
  ('38940000-0000-4000-8000-000000000050', '38940000-0000-4000-8000-000000000010',
   'Montage', '38940000-0000-4000-8000-000000000060', '38940000-0000-4000-8000-000000000001');
end $$;
$setup$);
select dblink_exec('basis_parent', 'begin');
select * from dblink('basis_parent', $lock$
  select id from public.projects where id = '38940000-0000-4000-8000-000000000060' for update
$lock$) as locked(id uuid);
select dblink_exec('basis_save', 'set role service_role');
-- This bounds a PostgreSQL lock wait, not the test runner's timeout.
select dblink_exec('basis_save', 'set lock_timeout = ''100ms''');
do $$
declare
  v_refused boolean := false;
begin
  begin
    perform * from dblink('basis_save', $save$
      select public.record_work_charging_basis('38940000-0000-4000-8000-000000000001',
        '38940000-0000-4000-8000-000000000010', 'job', '38940000-0000-4000-8000-000000000050',
        0, '38940000-0000-4000-8000-0000000000a1', 'festpreis', 'Erika Musterfrau',
        '2026-07-15', 'telefon', '', 48000, 'Montage')::text
    $save$) as saved(answer text);
  exception when lock_not_available then
    v_refused := true;
  end;
  if v_refused is distinct from true then
    raise exception 'a job basis save must wait for its parent project lock';
  end if;
end $$;
select dblink_exec('basis_parent', 'rollback');
select dblink_exec('basis_setup', statement) from basis_cleanup;
select dblink_disconnect('basis_save');
select dblink_disconnect('basis_parent');
select dblink_disconnect('basis_setup');
rollback;
