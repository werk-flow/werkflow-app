-- Local, rollback-only security proof. Live receiver assertions belong to the
-- provider canary; a catalog assertion alone cannot prove transport isolation.
begin;

-- Tier 2: the invoice and offer constraint indexes also serve Realtime, so
-- each write maintains just one full (id, organization_id) index per table.
do $$
declare
  target regclass;
  index_count integer;
  valid_identity boolean;
begin
  foreach target in array array['public.invoices'::regclass, 'public.offers'::regclass] loop
    select count(*), bool_and(i.indisunique and i.indisreplident and i.indisvalid)
      into index_count, valid_identity
    from pg_index i
    where i.indrelid = target and i.indpred is null
      and array(
        select a.attname::text
        from unnest(i.indkey) with ordinality k(attnum, position)
        join pg_attribute a on a.attrelid = target and a.attnum = k.attnum
        order by k.position
      ) = array['id', 'organization_id'];
    if index_count is distinct from 1 or valid_identity is distinct from true then
      raise exception '% must have exactly one full (id, organization_id) index, unique and used as replica identity', target;
    end if;
  end loop;
end $$;

do $$
begin
  if not exists (select 1 from pg_publication where pubname='supabase_realtime'
    and pubinsert and pubupdate and not pubdelete and not pubtruncate) then
    raise exception 'raw_realtime_delete_or_truncate_enabled';
  end if;
  if exists (
    select 1 from pg_publication_tables p
    join pg_namespace n on n.nspname=p.schemaname
    join pg_class c on c.relnamespace=n.oid and c.relname=p.tablename
    -- The own-user tables of lib/realtime/tables.ts (OWN_USER_REALTIME_TABLES)
    -- carry no deletion notice; it would reach every member of the organization.
    where p.pubname='supabase_realtime'
      and not (p.schemaname='public' and p.tablename in ('realtime_deletions', 'problem_report_signals',
        'employment_target_signals', 'job_equipment_signals', 'ai_memories'))
      and not exists(select 1 from pg_trigger t where t.tgrelid=c.oid
        and t.tgname='emit_realtime_deletion' and t.tgenabled='O' and t.tgtype=9
        and t.tgfoid='app_private.emit_realtime_deletion()'::regprocedure)
  ) then raise exception 'published_table_missing_deletion_trigger'; end if;
  -- profiles is not published, yet its deletion must reach members who never got a profile signal.
  if not exists (select 1 from pg_trigger t where t.tgrelid='public.profiles'::regclass
    and t.tgname='emit_realtime_deletion' and t.tgenabled='O' and t.tgtype=9
    and t.tgfoid='app_private.emit_realtime_deletion()'::regprocedure)
  then raise exception 'profiles_missing_deletion_trigger'; end if;
  -- An organization's deletion removes thousands of rows in one statement;
  -- the WHEN clause skips the per-row call for them before it is made.
  if exists (select 1 from pg_trigger t
    where t.tgfoid='app_private.emit_realtime_deletion()'::regprocedure
      and t.tgrelid <> 'public.profiles'::regclass
      and pg_get_triggerdef(t.oid) not like '% WHEN (%app.deleting_organization_ids%) EXECUTE %')
  then raise exception 'deletion_trigger_runs_during_organization_deletion'; end if;
  if exists (select 1 from pg_trigger t
      where t.tgrelid in ('public.problem_report_signals'::regclass, 'public.employment_target_signals'::regclass, 'public.job_equipment_signals'::regclass)
      and t.tgfoid='app_private.emit_realtime_deletion()'::regprocedure)
  then raise exception 'own_user_table_notifies_its_organization'; end if;
  if not exists(select 1 from cron.job where jobname='werkflow-realtime-deletions-cleanup'
    and active and schedule='*/5 * * * *'
    and command='select app_private.prune_realtime_deletions()') then
    raise exception 'realtime_retention_schedule_missing';
  end if;
  if has_function_privilege('authenticated','app_private.prune_realtime_deletions()','execute')
    or has_function_privilege('anon','app_private.prune_realtime_deletions()','execute')
    or has_function_privilege('authenticated','app_private.emit_realtime_deletion()','execute')
    or has_function_privilege('anon','app_private.emit_realtime_deletion()','execute') then
    raise exception 'realtime_internal_function_exposed';
  end if;
end $$;

set local role anon;
do $$ begin
  begin
    perform 1 from public.realtime_deletions;
    raise exception 'anonymous_deletion_read_allowed';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,
  raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('57000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','realtime-admin@example.test','',now(),'{}','{"first_name":"Synthetic","last_name":"Admin"}',now(),now()),
('57000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','realtime-member@example.test','',now(),'{}','{"first_name":"Synthetic","last_name":"Member"}',now(),now()),
('57000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000000','authenticated','authenticated','realtime-outsider@example.test','',now(),'{}','{"first_name":"Synthetic","last_name":"Outsider"}',now(),now());

-- Only a profile write can create a signal, even for the service role.
do $$ begin
  if has_any_column_privilege('anon', 'public.profile_signals', 'SELECT')
    or has_column_privilege('authenticated', 'public.profile_signals', 'member_id', 'SELECT')
    or has_table_privilege('authenticated', 'public.profile_signals', 'INSERT,UPDATE,DELETE,TRUNCATE')
    or has_table_privilege('service_role', 'public.profile_signals', 'INSERT,UPDATE,DELETE,TRUNCATE')
    or has_function_privilege('authenticated', 'app_private.signal_profile_change()', 'EXECUTE')
    or has_function_privilege('service_role', 'app_private.signal_profile_change()', 'EXECUTE')
  then raise exception 'profile_signal_grants_allow_direct_access'; end if;

  update public.profiles set first_name = 'Before joining' where id = '57000000-0000-0000-0000-000000000002';
  if exists (select 1 from public.profile_signals where id = '57000000-0000-0000-0000-000000000002')
  then raise exception 'profile_change_without_membership_sent_signal'; end if;
end $$;

set local role service_role;
insert into public.organizations(id,name,admin_id,unique_code) values
('57000000-0000-0000-0000-000000000010','Realtime synthetic','57000000-0000-0000-0000-000000000001','RTSQLA'),
('57000000-0000-0000-0000-000000000011','Realtime outsider','57000000-0000-0000-0000-000000000003','RTSQLB');
insert into public.organization_members(organization_id,user_id,role) values
('57000000-0000-0000-0000-000000000010','57000000-0000-0000-0000-000000000002','employee');
insert into public.clients(id,organization_id,name) values
('57000000-0000-0000-0000-000000000020','57000000-0000-0000-0000-000000000010','Synthetic deleted client');
delete from public.clients where id='57000000-0000-0000-0000-000000000020';
insert into public.organization_settings(organization_id) values('57000000-0000-0000-0000-000000000010')
  on conflict(organization_id) do nothing;
delete from public.organization_settings where organization_id='57000000-0000-0000-0000-000000000010';

do $$ begin
  if not exists(select 1 from public.realtime_deletions where organization_id='57000000-0000-0000-0000-000000000010'
    and table_name='clients' and row_id='57000000-0000-0000-0000-000000000020') then raise exception 'client_delete_invalidation_missing'; end if;
  if not exists(select 1 from public.realtime_deletions where organization_id='57000000-0000-0000-0000-000000000010'
    and table_name='organization_settings' and row_id='57000000-0000-0000-0000-000000000010') then raise exception 'organization_pk_invalidation_missing'; end if;
end $$;

reset role;
-- Exercise Realtime's filter validation and receiver selection with the same
-- subscriptions before and after revocation. No test subscription commits.
savepoint live_receivers;
do $$
declare
  org constant uuid := '57000000-0000-0000-0000-000000000010';
  manager constant uuid := '57000000-0000-0000-0000-000000000001';
  member constant uuid := '57000000-0000-0000-0000-000000000002';
  outsider constant uuid := '57000000-0000-0000-0000-000000000003';
begin
  -- All three request the same organization, including the other organization's Admin.
  insert into realtime.subscription (subscription_id, entity, claims, filters)
    select receiver, format('%I.%I', schemaname, tablename)::regclass,
      jsonb_build_object('role', 'authenticated', 'sub', receiver),
      array[row('organization_id', 'eq', org::text, false)::realtime.user_defined_filter]
    from pg_publication_tables cross join unnest(array[manager, member, outsider]) receiver
    where pubname = 'supabase_realtime' and schemaname = 'public';
  update public.profiles set first_name = 'Neu' where id = manager;
end $$;

-- Minimal wal2json input, with each table's real key. apply_rls checks the stored row.
create function pg_temp.live_receivers(source text, row_id uuid) returns uuid[]
language sql as $$
  select array(
    select receiver from realtime.apply_rls(jsonb_build_object(
      'schema', 'public', 'table', source, 'action', 'I', 'timestamp', clock_timestamp(),
      'pk', case when source = 'profile_signals' then '[{"name":"id"},{"name":"organization_id"}]'::jsonb
                 else '[{"name":"id"}]'::jsonb end,
      'columns', jsonb_build_array(
        jsonb_build_object('name', 'id', 'type', 'uuid', 'value', row_id),
        jsonb_build_object('name', 'organization_id', 'type', 'uuid', 'value',
          '57000000-0000-0000-0000-000000000010'))
    )) delivery cross join lateral unnest(delivery.subscription_ids) receiver
    where delivery.errors = '{}' and receiver between '57000000-0000-0000-0000-000000000001'
      and '57000000-0000-0000-0000-000000000003' order by receiver
  );
$$;

-- The employee stays subscribed while the office assigns and removes them.
-- Only assignment changes between the three deliveries.
savepoint field_job;
do $$
declare
  org constant uuid := '57000000-0000-0000-0000-000000000010';
  manager constant uuid := '57000000-0000-0000-0000-000000000001';
  member constant uuid := '57000000-0000-0000-0000-000000000002';
  job uuid := gen_random_uuid();
  step uuid := gen_random_uuid();
  requirement uuid := gen_random_uuid();
  fulfillment uuid := gen_random_uuid();
  package uuid := gen_random_uuid();
  expected uuid[];
begin
  -- Isolate row visibility from the workflow that files a document and prepares a draft.
  set local session_replication_role = replica;
  insert into public.jobs (id, organization_id, job_number, title, created_by)
    values (job, org, 'RT-1', 'Heizung prüfen', manager);
  insert into public.job_instruction_items (id, organization_id, job_id, content, created_by)
    values (step, org, job, 'Foto', manager);
  insert into public.job_instruction_item_evidence_requirements
    (id, organization_id, instruction_item_id, description, document_category, sort_order)
    values (requirement, org, step, 'Anlage', 'photo', 0);
  insert into public.job_instruction_item_evidence_fulfillments
    (id, organization_id, evidence_requirement_id, document_id, created_by)
    values (fulfillment, org, requirement, gen_random_uuid(), manager);
  insert into public.work_handover_packages (id, organization_id, job_id, created_by, updated_by)
    values (package, org, job, manager, manager);
  set local session_replication_role = origin;
  for phase in 1..3 loop
    if phase = 2 then
      insert into public.job_assignments (organization_id, job_id, user_id, assigned_by)
        values (org, job, member, manager);
    elsif phase = 3 then
      delete from public.job_assignments where organization_id = org and job_id = job and user_id = member;
    end if;
    expected := case when phase = 2 then array[manager, member] else array[manager] end;
    if pg_temp.live_receivers('work_handover_packages', package) is distinct from expected
    then raise exception 'handover draft must reach only office and assigned employee (phase %)', phase; end if;
    if pg_temp.live_receivers('job_instruction_item_evidence_fulfillments', fulfillment) is distinct from expected
    then raise exception 'step evidence must reach only office and assigned employee (phase %)', phase; end if;
  end loop;
end $$;
rollback to savepoint field_job;

savepoint active_member;
-- profiles itself is not published: each change of a person must reach their colleague as a signal.
do $$
declare
  org constant uuid := '57000000-0000-0000-0000-000000000010';
  manager constant uuid := '57000000-0000-0000-0000-000000000001';
  member constant uuid := '57000000-0000-0000-0000-000000000002';
  change text;
  receivers uuid[] := array[manager, member];
  previous tid;
  signal tid;
begin
  foreach change in array array['name', 'picture', 'deleted login'] loop
    -- Only a person whose access ended can lose their login.
    if change = 'deleted login' then
      perform public.set_personnel_access_transition(manager, org,
        (select id from public.employee_records where organization_id = org and user_id = member),
        0, 'end_access', clock_timestamp(), 'Ausgetreten', gen_random_uuid(), repeat('a', 64));
      receivers := array[manager];
    end if;
    select ctid into previous from public.profile_signals where id = member and organization_id = org;
    if change = 'name' then
      update public.profiles set last_name = 'Neu' where id = member;
    elsif change = 'picture' then
      update public.profiles set avatar_path = 'example.png' where id = member;
    else
      -- What Auth's soft deletion writes; its trigger empties the profile.
      update auth.users set email = 'hash-of-' || member, encrypted_password = null, deleted_at = now()
      where id = member;
    end if;
    select ctid into signal from public.profile_signals where id = member and organization_id = org;
    if signal is null or signal is not distinct from previous
      or pg_temp.live_receivers('profile_signals', member) is distinct from receivers
    then raise exception 'profile_change_missed_a_colleague_or_reached_an_outsider: %', change; end if;
  end loop;
end $$;
rollback to savepoint active_member;
do $$
declare
  org constant uuid := '57000000-0000-0000-0000-000000000010';
  manager constant uuid := '57000000-0000-0000-0000-000000000001';
  member constant uuid := '57000000-0000-0000-0000-000000000002';
  notice uuid;
  target uuid;
  employee uuid;
begin
  select id into strict notice from public.realtime_deletions where organization_id = org
    and table_name = 'clients' and row_id = '57000000-0000-0000-0000-000000000020';
  select id into strict target from public.employment_target_signals where organization_id = org and user_id = member;
  select id into strict employee from public.employee_records where organization_id = org and user_id = member;
  if pg_temp.live_receivers('profile_signals', manager) is distinct from array[manager, member]
    or pg_temp.live_receivers('realtime_deletions', notice) is distinct from array[manager, member]
  then raise exception 'live_profile_and_deletion_must_reach_only_current_members'; end if;
  if pg_temp.live_receivers('employment_target_signals', target) is distinct from array[member]
  then raise exception 'live_employment_target_must_reach_only_its_person'; end if;

  perform public.set_personnel_access_transition(manager, org, employee, 0, 'suspend_now',
    clock_timestamp(), 'Gesperrt', gen_random_uuid(), repeat('a', 64));
  if pg_temp.live_receivers('profile_signals', manager) is distinct from array[manager]
    or pg_temp.live_receivers('realtime_deletions', notice) is distinct from array[manager]
    or pg_temp.live_receivers('employment_target_signals', target) is distinct from '{}'::uuid[]
  then raise exception 'suspended_member_received_live_change'; end if;
end $$;
rollback to savepoint active_member;
delete from public.organization_members where organization_id = '57000000-0000-0000-0000-000000000010'
  and user_id = '57000000-0000-0000-0000-000000000002';
do $$
declare manager constant uuid := '57000000-0000-0000-0000-000000000001';
begin
  if pg_temp.live_receivers('profile_signals', manager) is distinct from array[manager]
  then raise exception 'removed_member_received_live_change'; end if;
end $$;
rollback to savepoint live_receivers;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"57000000-0000-0000-0000-000000000002","role":"authenticated"}',true);
do $$ begin
  if not exists(select 1 from public.realtime_deletions where row_id='57000000-0000-0000-0000-000000000020') then raise exception 'current_member_cannot_read_deletion'; end if;
  begin
    insert into public.realtime_deletions(organization_id,table_name,row_id) values
      ('57000000-0000-0000-0000-000000000010','clients','57000000-0000-0000-0000-000000000020');
    raise exception 'client_forged_deletion';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.realtime_deletions where row_id='57000000-0000-0000-0000-000000000020';
    raise exception 'client_deleted_invalidation';
  exception when insufficient_privilege then null; end;
end $$;

-- The employee can change their own name. Only a member of that organization sees the signal.
update public.profiles set first_name = 'Changed' where id = '57000000-0000-0000-0000-000000000002';
select set_config('request.jwt.claims','{"sub":"57000000-0000-0000-0000-000000000003","role":"authenticated"}',true);
do $$ begin
  if exists (select 1 from public.profile_signals where id = '57000000-0000-0000-0000-000000000002')
  then raise exception 'foreign_member_reads_profile_signal'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"57000000-0000-0000-0000-000000000001","role":"authenticated"}',true);
do $$ begin
  if not exists (select 1 from public.profile_signals where id = '57000000-0000-0000-0000-000000000002'
    and organization_id = '57000000-0000-0000-0000-000000000010')
  then raise exception 'member_missed_profile_name_change'; end if;
end $$;

reset role;
insert into public.organization_members(organization_id,user_id,role) values
('57000000-0000-0000-0000-000000000011','57000000-0000-0000-0000-000000000002','employee');
do $$
declare
  person constant uuid := '57000000-0000-0000-0000-000000000002';
  previous tid[];
  field text;
begin
  update public.profiles set last_name = 'Both' where id = person;
  if (select count(*) from public.profile_signals where id = person) is distinct from 2
  then raise exception 'profile_change_did_not_reach_both_organizations'; end if;

  -- now() is constant within this test transaction. Each actual update moves the row.
  select array_agg(ctid) into previous from public.profile_signals where id = person;
  update public.profiles set updated_at = clock_timestamp(), first_name = first_name where id = person;
  if exists (select 1 from public.profile_signals where id = person and not (ctid = any(previous)))
  then raise exception 'unchanged_profile_sent_signal'; end if;

  foreach field in array array['avatar_path', 'email', 'avatar_removed', 'login_deleted_at'] loop
    if field = 'avatar_path' then
      update public.profiles set avatar_path = 'example.png' where id = person;
    elsif field = 'email' then
      update public.profiles set email = null where id = person;
    elsif field = 'avatar_removed' then
      update public.profiles set avatar_path = null where id = person;
    else
      update public.profiles set login_deleted_at = now() where id = person;
    end if;
    if (select count(*) from public.profile_signals where id = person and not (ctid = any(previous))) is distinct from 2
    then raise exception 'profile_change_missed_organization: %', field; end if;
    select array_agg(ctid) into previous from public.profile_signals where id = person;
  end loop;
end $$;

select set_config('request.jwt.claims','{"sub":"57000000-0000-0000-0000-000000000002","role":"authenticated"}',true);
set local role service_role;
delete from public.organization_members where organization_id='57000000-0000-0000-0000-000000000010'
  and user_id='57000000-0000-0000-0000-000000000002';
do $$ begin
  if not exists(select 1 from public.realtime_deletions where organization_id='57000000-0000-0000-0000-000000000010'
    and table_name='profiles' and row_id='57000000-0000-0000-0000-000000000002') then raise exception 'removed_member_profile_invalidation_missing'; end if;
end $$;
set local role authenticated;
do $$ begin
  if exists(select 1 from public.realtime_deletions where organization_id='57000000-0000-0000-0000-000000000010') then raise exception 'revoked_member_reads_deletions'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"57000000-0000-0000-0000-000000000003","role":"authenticated"}',true);
do $$ begin
  if exists(select 1 from public.realtime_deletions where organization_id='57000000-0000-0000-0000-000000000010') then raise exception 'foreign_member_reads_deletions'; end if;
end $$;

set local role service_role;
insert into public.realtime_deletions(id,organization_id,table_name,row_id,created_at) values
('57000000-0000-0000-0000-000000000030','57000000-0000-0000-0000-000000000010','clients','57000000-0000-0000-0000-000000000020',now()-interval '2 hours');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"57000000-0000-0000-0000-000000000001","role":"authenticated"}',true);
do $$ begin
  if exists(select 1 from public.realtime_deletions where id='57000000-0000-0000-0000-000000000030') then raise exception 'expired_invalidation_visible'; end if;
end $$;
set local role service_role;
do $$ declare removed integer; begin
  removed := app_private.prune_realtime_deletions();
  if removed < 1 or removed > 10000 then raise exception 'invalid_retention_batch'; end if;
  if exists(select 1 from public.realtime_deletions where id='57000000-0000-0000-0000-000000000030') then raise exception 'expired_invalidation_not_pruned'; end if;
  if not exists(select 1 from public.realtime_deletions where table_name='clients' and row_id='57000000-0000-0000-0000-000000000020') then raise exception 'fresh_invalidation_pruned'; end if;
end $$;

reset role;
-- An employee of the former organization sees the on-call change, but
-- only its office may read the former member's profile signal.
insert into public.organization_members(organization_id,user_id,role) values
('57000000-0000-0000-0000-000000000010','57000000-0000-0000-0000-000000000003','employee');
do $$
declare
  person constant uuid := '57000000-0000-0000-0000-000000000002';
  former_org constant uuid := '57000000-0000-0000-0000-000000000010';
  previous tid;
  shift_id uuid;
  shift_before tid;
begin
  if exists (select 1 from public.profile_signals where id = person and organization_id = former_org)
  then raise exception 'removed_membership_retained_profile_signal'; end if;
  select ctid into strict previous from public.employee_records
    where user_id = person and organization_id = former_org;
  insert into public.on_call_shifts (organization_id, starts_at, ends_at)
    values (former_org, now(), now() + interval '1 hour') returning id, ctid into shift_id, shift_before;
  insert into public.on_call_shift_members (shift_id, organization_id, employee_record_id)
    select shift_id, former_org, id from public.employee_records
    where user_id = person and organization_id = former_org;
  update public.profiles set first_name = 'Later' where id = person;
  if (select ctid from public.employee_records where user_id = person and organization_id = former_org)
    is distinct from previous
  then raise exception 'profile_edit_changed_retained_record_timestamp'; end if;
  set local role authenticated;
  if not exists (select 1 from public.profile_signals where id = person and organization_id = former_org)
  then raise exception 'manager_missed_retained_profile_change'; end if;
  perform set_config('request.jwt.claims','{"sub":"57000000-0000-0000-0000-000000000003","role":"authenticated"}',true);
  if exists (select 1 from public.profile_signals where id = person and organization_id = former_org)
  then raise exception 'employee_reads_retained_profile_signal'; end if;
  reset role;
  if (select ctid from public.on_call_shifts where id = shift_id and organization_id = former_org)
    is not distinct from shift_before
  then raise exception 'retained_on_call_shift_missed_profile_name_change'; end if;
  delete from public.profiles where id = person;
  if exists (select 1 from public.profile_signals where id = person and organization_id = '57000000-0000-0000-0000-000000000011')
    or not exists (select 1 from public.realtime_deletions where table_name = 'profile_signals'
      and organization_id = '57000000-0000-0000-0000-000000000011' and row_id = person)
  then raise exception 'deleted_profile_signal_not_invalidated'; end if;
end $$;
delete from public.organizations where id in ('57000000-0000-0000-0000-000000000010','57000000-0000-0000-0000-000000000011');
do $$ begin
  if exists(select 1 from public.realtime_deletions where organization_id in ('57000000-0000-0000-0000-000000000010','57000000-0000-0000-0000-000000000011')) then raise exception 'organization_cascade_retained_invalidations'; end if;
end $$;
rollback;
