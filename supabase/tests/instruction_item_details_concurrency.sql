-- Two people save one step's details at the same time, both over the values both saw
-- (migration 20271222120154_save_the_shown_step_details.sql, werk-flow/werkflow-planning#1538).
-- The second save waits for the first one's row lock, then meets a requirement nobody showed
-- it: it is refused, and the requirement stays.
--
-- The sessions need committed rows, so this file writes one synthetic organization through
-- dblink connections and deletes it at the start (a run that broke off) and at the end. Only
-- the stack's superuser may open dblink without password authentication; the main session
-- only orchestrates and rolls back.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('step_race_setup', 'dbname=postgres user=postgres');
select dblink_connect('step_race_first', 'dbname=postgres user=postgres');
select dblink_connect('step_race_second', 'dbname=postgres user=postgres');

create temporary table step_race_cleanup (statement text) on commit drop;
insert into step_race_cleanup values
  ('delete from public.organizations where id = ''15380000-0000-4000-8000-000000000110'''),
  ('delete from auth.users where id = ''15380000-0000-4000-8000-000000000101''');
select dblink_exec('step_race_setup', statement) from step_race_cleanup;

select dblink_exec('step_race_setup', $setup$
do $$
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  ('15380000-0000-4000-8000-000000000101', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'step-race-admin@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('15380000-0000-4000-8000-000000000110', 'Haustechnik Sonnenberg Schritte',
   '15380000-0000-4000-8000-000000000101', 'STEPRACE');
  insert into public.jobs (id, organization_id, job_number, title, created_by) values
  ('15380000-0000-4000-8000-000000000120', '15380000-0000-4000-8000-000000000110',
   'RACE-1', 'Wartung', '15380000-0000-4000-8000-000000000101');
  insert into public.job_instruction_items (id, organization_id, job_id, content, sort_order, created_by) values
  ('15380000-0000-4000-8000-000000000130', '15380000-0000-4000-8000-000000000110',
   '15380000-0000-4000-8000-000000000120', 'Ventil prüfen', 0, '15380000-0000-4000-8000-000000000101');
end $$
$setup$);
select dblink_exec('step_race_first', 'set role service_role');
select dblink_exec('step_race_second', 'set role service_role');

create temporary table step_race_second_pid on commit drop as
select pid from dblink('step_race_second', 'select pg_backend_pid()') as second(pid integer);

create function pg_temp.save_step(p_notes text, p_evidence text) returns text language sql as $$
  select format($save$
    select public.update_shown_instruction_item_details('15380000-0000-4000-8000-000000000110',
      '15380000-0000-4000-8000-000000000130', '15380000-0000-4000-8000-000000000101',
      '{"item_kind": "checklist", "requirement_state": "required", "group_label": null, "notes": null,
        "evidence": [], "predecessor_item_ids": []}',
      'checklist', 'required', null, %L, %L, '{}')::text
  $save$, p_notes, p_evidence)
$$;

do $$
declare
  v_pid integer := (select pid from step_race_second_pid);
  v_error text;
  v_state text;
begin
  -- One person adds a requirement and has not committed; the other changes only the note.
  perform dblink_exec('step_race_first', 'begin');
  perform * from dblink('step_race_first', pg_temp.save_step(null,
    '[{"id": "15380000-0000-4000-8000-0000000000aa", "description": "Foto erforderlich", "document_category": "photo", "sort_order": 0}]'
  )) as answer(done text);
  perform dblink_send_query('step_race_second', pg_temp.save_step('Notiz', '[]'));
  -- The runner bounds the file, so no deadline of its own.
  while cardinality(pg_blocking_pids(v_pid)) = 0 and dblink_is_busy('step_race_second') = 1 loop
  end loop;
  if cardinality(pg_blocking_pids(v_pid)) = 0 then
    raise exception 'the second save never waited for the first one';
  end if;
  perform dblink_exec('step_race_first', 'commit');
  perform * from dblink_get_result('step_race_second', false) as answer(done text);
  v_error := dblink_error_message('step_race_second');
  perform * from dblink_get_result('step_race_second', false) as answer(done text);
  if v_error not like '%instruction_item_details_stale%' then
    raise exception 'a save beside another one answered: %', v_error;
  end if;
  select state into v_state from dblink('step_race_setup', $read$
    select concat_ws(' ', coalesce(item.notes, '-'), (
      select string_agg(requirement.description, ',')
      from public.job_instruction_item_evidence_requirements requirement
      where requirement.instruction_item_id = item.id))
    from public.job_instruction_items item where item.id = '15380000-0000-4000-8000-000000000130'
  $read$) as answer(state text);
  if v_state is distinct from '- Foto erforderlich' then raise exception 'two saves at once left: %', v_state; end if;
end $$;

select dblink_exec('step_race_setup', statement) from step_race_cleanup;
select dblink_disconnect('step_race_second');
select dblink_disconnect('step_race_first');
select dblink_disconnect('step_race_setup');
rollback;
