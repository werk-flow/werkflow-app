-- The ledger trigger of the shared local stack (lib/testing/local-stack/stack-sync.ts, GUARD_SQL;
-- docs/technical/environments.md, "The migration rule"): outside the sync's session no INSERT,
-- UPDATE, DELETE or TRUNCATE reaches supabase_migrations.schema_migrations, so a branch's
-- `supabase migration up` rolls back; in the sync's session every one of them passes. The trigger
-- below is GUARD_SQL's, which lib/testing/local-stack/stack-sync.test.ts keeps equal. Its event
-- triggers record each schema change committed outside the sync's session, a drop included, with
-- its object, session and time; one that rolls back or touches only temporary objects leaves no row.
-- Runs inside one transaction against the local stack and rolls back.
begin;

create or replace function supabase_migrations.werkflow_main_only() returns trigger
language plpgsql as $guard$
begin
  if current_setting('werkflow.stack_sync', true) = 'main' then
    return coalesce(new, old);
  end if;
  raise exception 'Refused: this local stack is shared by every worktree and takes only main''s migrations, through bun run stack:sync. A branch migration never runs here: bun run types:generate -- --local writes its types and bun run test:verify tests it, and neither changes this database (docs/technical/environments.md, The migration rule).';
end
$guard$;
create or replace trigger werkflow_main_only before insert or update or delete on supabase_migrations.schema_migrations
  for each row execute function supabase_migrations.werkflow_main_only();
create or replace trigger werkflow_main_only_truncate before truncate on supabase_migrations.schema_migrations
  for each statement execute function supabase_migrations.werkflow_main_only();
create table if not exists supabase_migrations.werkflow_schema_changes (
  id bigint generated always as identity primary key,
  command_tag text not null,
  object_type text,
  object_identity text,
  application_name text not null,
  session_role text not null,
  statement text,
  recorded_at timestamptz not null default clock_timestamp()
);
create or replace function supabase_migrations.werkflow_record_ddl() returns event_trigger
language plpgsql security definer set search_path = '' as $record$
begin
  if current_setting('werkflow.stack_sync', true) = 'main' then
    return;
  end if;
  if tg_event = 'sql_drop' then
    insert into supabase_migrations.werkflow_schema_changes (command_tag, object_type, object_identity, application_name, session_role, statement)
    select tg_tag, dropped.object_type, dropped.object_identity, current_setting('application_name'), session_user, left(current_query(), 500)
    from pg_event_trigger_dropped_objects() dropped
    where dropped.original and not dropped.is_temporary
      and coalesce(dropped.object_identity, '') not like '% on pg_temp.%';
  else
    insert into supabase_migrations.werkflow_schema_changes (command_tag, object_type, object_identity, application_name, session_role, statement)
    select command.command_tag, command.object_type, command.object_identity, current_setting('application_name'), session_user, left(current_query(), 500)
    from pg_event_trigger_ddl_commands() command
    where command.schema_name is distinct from 'pg_temp'
      and coalesce(command.object_identity, '') not like '% on pg_temp.%';
  end if;
end
$record$;
drop event trigger if exists werkflow_record_ddl;
create event trigger werkflow_record_ddl on ddl_command_end execute function supabase_migrations.werkflow_record_ddl();
alter event trigger werkflow_record_ddl enable always;
drop event trigger if exists werkflow_record_drop;
create event trigger werkflow_record_drop on sql_drop execute function supabase_migrations.werkflow_record_ddl();
alter event trigger werkflow_record_drop enable always;

-- A branch's session, with no setting and with any other value: every kind of write is refused.
create function pg_temp.expect_refused(statement text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when raise_exception then
    if sqlerrm like 'Refused: this local stack is shared by every worktree%' then
      return;
    end if;
    raise;
  end;
  raise exception 'the ledger took a branch write: %', statement;
end;
$$;

do $$
declare
  ledger_rows bigint := (select count(*) from supabase_migrations.schema_migrations);
  oldest text := (select min(version) from supabase_migrations.schema_migrations);
  setting text;
begin
  if ledger_rows = 0 then
    raise exception 'the ledger is empty, so UPDATE and DELETE would prove nothing';
  end if;
  foreach setting in array array['', 'branch'] loop
    perform set_config('werkflow.stack_sync', setting, true);
    perform pg_temp.expect_refused(
      $sql$insert into supabase_migrations.schema_migrations (version, name, statements)
           values ('20991231000000', 'branch_probe', array['select 1'])$sql$);
    perform pg_temp.expect_refused(
      format('update supabase_migrations.schema_migrations set name = name where version = %L', oldest));
    perform pg_temp.expect_refused(
      format('delete from supabase_migrations.schema_migrations where version = %L', oldest));
    perform pg_temp.expect_refused('truncate supabase_migrations.schema_migrations');
  end loop;
  if (select count(*) from supabase_migrations.schema_migrations) is distinct from ledger_rows
    or exists (select 1 from supabase_migrations.schema_migrations where version = '20991231000000') then
    raise exception 'a refused write changed the ledger';
  end if;
end;
$$;

-- A branch's session: each committed schema change is recorded with its object, session and time,
-- under session_replication_role = replica too, and a drop and a grant as well. One that rolls back
-- and a temporary object, or one bound to it, leave no row, so a test that creates objects in its
-- own transaction records nothing.
set local werkflow.stack_sync = 'main';
create schema stack_ddl_probe;
create function stack_ddl_probe.main_probe() returns integer language sql as 'select 0';
create table stack_ddl_probe.main_table (id integer);
set local werkflow.stack_sync = 'branch';
drop function stack_ddl_probe.main_probe();
grant select on stack_ddl_probe.main_table to service_role;
create or replace function stack_ddl_probe.branch_probe() returns integer language sql as 'select 1';
savepoint before_rolled_back_probe;
create or replace function stack_ddl_probe.rolled_back_probe() returns integer language sql as 'select 2';
rollback to savepoint before_rolled_back_probe;
create temporary table stack_ddl_temporary_probe (id integer);
-- Policy DDL locks Supabase's own tables until it rolls back (lib/conventions/sql-test-stack-locks.test.ts).
savepoint temporary_policy_probe;
create policy stack_ddl_temporary_policy on stack_ddl_temporary_probe using (true);
do $$
begin
  if exists (
    select 1 from supabase_migrations.werkflow_schema_changes where object_identity like '%stack_ddl_temporary_policy%'
  ) then
    raise exception 'a policy on a temporary table left a record';
  end if;
end;
$$;
rollback to savepoint temporary_policy_probe;
drop table stack_ddl_temporary_probe;
set local session_replication_role = replica;
create or replace function stack_ddl_probe.replica_probe() returns integer language sql as 'select 3';
set local session_replication_role = origin;
do $$
begin
  if not exists (
    select 1 from supabase_migrations.werkflow_schema_changes
    where command_tag = 'CREATE FUNCTION' and object_type = 'function'
      and object_identity = 'stack_ddl_probe.branch_probe()'
      and application_name = current_setting('application_name') and session_role = session_user
      and recorded_at between now() and clock_timestamp()
  ) then
    raise exception 'a schema change outside the sync left no record of its object, session and time';
  end if;
  if not exists (
    select 1 from supabase_migrations.werkflow_schema_changes where object_identity = 'stack_ddl_probe.replica_probe()'
  ) then
    raise exception 'a schema change under session_replication_role = replica left no record';
  end if;
  if not exists (
    select 1 from supabase_migrations.werkflow_schema_changes
    where command_tag = 'DROP FUNCTION' and object_identity = 'stack_ddl_probe.main_probe()'
  ) then
    raise exception 'a drop outside the sync left no record';
  end if;
  if not exists (
    select 1 from supabase_migrations.werkflow_schema_changes
    where command_tag = 'GRANT' and statement like 'grant select on stack_ddl_probe.main_table to service_role%'
  ) then
    raise exception 'a grant outside the sync left no record of its statement';
  end if;
  if exists (
    select 1 from supabase_migrations.werkflow_schema_changes where object_identity = 'stack_ddl_probe.rolled_back_probe()'
  ) then
    raise exception 'a rolled-back schema change left a record';
  end if;
  if exists (
    select 1 from supabase_migrations.werkflow_schema_changes
    where object_identity like '%stack_ddl_temporary_%' or statement like '%stack_ddl_temporary_%'
  ) then
    raise exception 'a temporary object left a record';
  end if;
end;
$$;

-- The sync's session: every kind of write passes, and its schema changes are not recorded.
set local werkflow.stack_sync = 'main';
create or replace function stack_ddl_probe.sync_probe() returns integer language sql as 'select 4';
drop function stack_ddl_probe.sync_probe();
do $$
begin
  if exists (select 1 from supabase_migrations.werkflow_schema_changes where object_identity = 'stack_ddl_probe.sync_probe()') then
    raise exception 'the sync''s schema change or drop left a record';
  end if;
end;
$$;
insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20991231000000', 'main_probe', array['select 1']);
do $$
begin
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20991231000000' and name = 'main_probe') then
    raise exception 'the sync''s insert did not reach the ledger';
  end if;
end;
$$;
update supabase_migrations.schema_migrations set name = 'main_probe_renamed' where version = '20991231000000';
do $$
begin
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20991231000000' and name = 'main_probe_renamed') then
    raise exception 'the sync''s update did not reach the ledger';
  end if;
end;
$$;
delete from supabase_migrations.schema_migrations where version = '20991231000000';
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20991231000000') then
    raise exception 'the sync''s delete did not reach the ledger';
  end if;
end;
$$;
truncate supabase_migrations.schema_migrations;
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations) then
    raise exception 'the sync''s truncate did not reach the ledger';
  end if;
end;
$$;

rollback;
