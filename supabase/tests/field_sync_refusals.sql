begin;

-- The refusal record of field sync v1 (werk-flow/werkflow-planning#720). Only
-- the server writes it, through one database function: a refused or
-- conflicted operation leaves one record per organization and operation id
-- however often it is resent, a retry leaves none, and a later accepted send
-- of the same operation by the same person settles it as the system. Only
-- Admin and Büro of the organization read it; an employee and another
-- organization read nothing. The office settles a record through a public
-- function that only the server runs. The daily retention deletes a record 90 days after it was
-- settled and keeps every unsettled one.
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('72000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'refusal-admin@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Admin","last_name":"Brunnhold"}'::jsonb, now(), now()),
('72000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'refusal-buero@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Büro","last_name":"Brunnhold"}'::jsonb, now(), now()),
('72000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'refusal-worker@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Monteur","last_name":"Brunnhold"}'::jsonb, now(), now()),
('72000000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'refusal-foreign@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Fremd","last_name":"Kesselweg"}'::jsonb, now(), now()),
('72000000-0000-4000-8000-000000000005', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'refusal-colleague@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Kollegin","last_name":"Brunnhold"}'::jsonb, now(), now()),
('72000000-0000-4000-8000-000000000006', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'refusal-suspended-worker@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Gesperrt","last_name":"Brunnhold"}'::jsonb, now(), now()),
('72000000-0000-4000-8000-000000000007', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'refusal-suspended-buero@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Gesperrt","last_name":"Büro"}'::jsonb, now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('72000000-0000-4000-8000-000000000010', 'Haustechnik Brunnhold GmbH',
 '72000000-0000-4000-8000-000000000001', 'REFUSE01'),
('72000000-0000-4000-8000-000000000011', 'Fremdfirma Kesselweg',
 '72000000-0000-4000-8000-000000000004', 'REFUSE02');

insert into public.organization_members (organization_id, user_id, role)
select member.organization_id, member.user_id, member.role::public.org_role
from (values
  ('72000000-0000-4000-8000-000000000010'::uuid, '72000000-0000-4000-8000-000000000001'::uuid, 'admin'),
  ('72000000-0000-4000-8000-000000000010'::uuid, '72000000-0000-4000-8000-000000000002'::uuid, 'buero'),
  ('72000000-0000-4000-8000-000000000010'::uuid, '72000000-0000-4000-8000-000000000003'::uuid, 'employee'),
  ('72000000-0000-4000-8000-000000000010'::uuid, '72000000-0000-4000-8000-000000000005'::uuid, 'employee'),
  ('72000000-0000-4000-8000-000000000010'::uuid, '72000000-0000-4000-8000-000000000006'::uuid, 'employee'),
  ('72000000-0000-4000-8000-000000000010'::uuid, '72000000-0000-4000-8000-000000000007'::uuid, 'buero'),
  ('72000000-0000-4000-8000-000000000011'::uuid, '72000000-0000-4000-8000-000000000004'::uuid, 'admin')
) as member(organization_id, user_id, role)
where not exists (
  select 1 from public.organization_members existing
  where existing.organization_id = member.organization_id and existing.user_id = member.user_id
);

-- An employee and a Büro member are suspended and keep their membership rows and roles.
insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at)
select record.organization_id, record.id, 'suspended', now()
from public.employee_records record
where record.organization_id = '72000000-0000-4000-8000-000000000010'
  and record.user_id in ('72000000-0000-4000-8000-000000000006', '72000000-0000-4000-8000-000000000007');

insert into public.inventory_items (id, organization_id, name, item_type, unit) values
('72000000-0000-4000-8000-000000000020', '72000000-0000-4000-8000-000000000010',
 'Pressfitting 15 mm', 'material', 'meter');

insert into public.jobs (id, organization_id, title, created_by) values
('72000000-0000-4000-8000-000000000050', '72000000-0000-4000-8000-000000000010',
 'Heizkörper tauschen', '72000000-0000-4000-8000-000000000001'),
('72000000-0000-4000-8000-000000000052', '72000000-0000-4000-8000-000000000011',
 'Fremder Auftrag', '72000000-0000-4000-8000-000000000004');

insert into public.job_material_lines (id, organization_id, job_id, item_id, planned_quantity) values
('72000000-0000-4000-8000-000000000060', '72000000-0000-4000-8000-000000000010',
 '72000000-0000-4000-8000-000000000050', '72000000-0000-4000-8000-000000000020', 1);

-- No client writes a record or runs a writer; the retention is no role's.
do $$
declare
  v_signature text;
begin
  if has_table_privilege('anon', 'public.field_sync_refusals', 'SELECT')
    or has_table_privilege('authenticated', 'public.field_sync_refusals', 'INSERT')
    or has_table_privilege('authenticated', 'public.field_sync_refusals', 'UPDATE')
    or has_table_privilege('authenticated', 'public.field_sync_refusals', 'DELETE')
    or has_table_privilege('service_role', 'public.field_sync_refusals', 'INSERT')
    or has_table_privilege('service_role', 'public.field_sync_refusals', 'UPDATE')
    or has_table_privilege('service_role', 'public.field_sync_refusals', 'DELETE')
  then
    raise exception 'only the record functions may write a refusal record, and anon reads none';
  end if;
  if has_function_privilege('anon', 'public.record_field_sync_verdicts(uuid, uuid, jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.record_field_sync_verdicts(uuid, uuid, jsonb)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.record_field_sync_verdicts(uuid, uuid, jsonb)', 'EXECUTE')
  then
    raise exception 'the record writer must be executable by service_role only';
  end if;
  if has_function_privilege('anon', 'public.settle_field_sync_refusal(uuid, uuid, uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.settle_field_sync_refusal(uuid, uuid, uuid)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.settle_field_sync_refusal(uuid, uuid, uuid)', 'EXECUTE')
  then
    raise exception 'the office''s settlement must be executable by service_role only';
  end if;
  -- The step behind the settlement and the retention are no role's.
  foreach v_signature in array array[
    'app_private.settle_field_sync_refusal(uuid, uuid, uuid)',
    'app_private.delete_settled_field_sync_refusals()'
  ] loop
    if has_function_privilege('anon', v_signature, 'EXECUTE')
      or has_function_privilege('authenticated', v_signature, 'EXECUTE')
      or has_function_privilege('service_role', v_signature, 'EXECUTE')
    then
      raise exception '% must be no role''s to run', v_signature;
    end if;
  end loop;
  if not exists (
    select 1 from cron.job
    where jobname = 'werkflow-field-sync-refusal-retention'
      and command = 'select app_private.delete_settled_field_sync_refusals()'
  ) then
    raise exception 'the retention must run on the daily schedule';
  end if;
  -- The office's open Aufgaben hear of a refusal and of its settlement.
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'field_sync_refusals'
  ) then
    raise exception 'the refusal record must be published to Realtime';
  end if;
end $$;

-- The writer runs with its owner's rights; the grants above limit who calls it.
-- One record per operation id: the first refusal is kept, a resend changes nothing.
do $$
declare
  v_org constant uuid := '72000000-0000-4000-8000-000000000010';
  v_worker constant uuid := '72000000-0000-4000-8000-000000000003';
  v_colleague constant uuid := '72000000-0000-4000-8000-000000000005';
  v_time_op constant uuid := '72000000-0000-4000-8000-000000000101';
  v_material_op constant uuid := '72000000-0000-4000-8000-000000000102';
  v_record public.field_sync_refusals%rowtype;
  v_received timestamptz;
begin
  perform public.record_field_sync_verdicts(v_org, v_worker, jsonb_build_array(
    jsonb_build_object('operationId', v_time_op, 'kind', 'time.transition', 'outcome', 'rejected',
      'code', 'closed_period', 'fingerprint', repeat('a', 64), 'capturedAt', '2037-11-09T07:00:00Z', 'sentAt', '2037-11-09T10:00:00Z',
      'jobId', '72000000-0000-4000-8000-000000000050', 'lineId', null),
    -- A booking naming another organization's job keeps no job id, and keeps its own line.
    jsonb_build_object('operationId', v_material_op, 'kind', 'material.booking', 'outcome', 'conflict',
      'code', 'office_changed', 'fingerprint', repeat('a', 64), 'capturedAt', '2037-11-09T08:00:00Z', 'sentAt', '2037-11-09T10:00:00Z',
      'jobId', '72000000-0000-4000-8000-000000000052', 'lineId', '72000000-0000-4000-8000-000000000060'),
    -- An accepted operation without a record settles nothing and records nothing.
    jsonb_build_object('operationId', '72000000-0000-4000-8000-000000000103', 'kind', 'time.transition',
      'outcome', 'accepted', 'code', 'accepted', 'fingerprint', repeat('a', 64), 'capturedAt', '2037-11-09T09:00:00Z',
      'sentAt', '2037-11-09T10:00:00Z', 'jobId', null, 'lineId', null)
  ));
  if (select count(*) from public.field_sync_refusals where organization_id = v_org) <> 2 then
    raise exception 'two refusals must leave two records and an accepted send none';
  end if;

  select * into v_record from public.field_sync_refusals where operation_id = v_time_op;
  if v_record.user_id is distinct from v_worker or v_record.kind is distinct from 'time.transition' or v_record.outcome is distinct from 'rejected'
    or v_record.code is distinct from 'closed_period' or v_record.captured_at is distinct from '2037-11-09T07:00:00Z'
    or v_record.sent_at is distinct from '2037-11-09T10:00:00Z'
    or v_record.job_id is distinct from '72000000-0000-4000-8000-000000000050'
    or v_record.material_line_id is not null or v_record.settled_at is not null
  then
    raise exception 'the refused time event must keep its person, kind, code, times and job: %', row_to_json(v_record);
  end if;
  v_received := v_record.received_at;

  select * into v_record from public.field_sync_refusals where operation_id = v_material_op;
  if v_record.job_id is not null
    or v_record.material_line_id is distinct from '72000000-0000-4000-8000-000000000060'
  then
    raise exception 'a record keeps only the job and line its organization holds: %', row_to_json(v_record);
  end if;

  -- A resend, refused with another code and other times, changes nothing.
  perform public.record_field_sync_verdicts(v_org, v_worker, jsonb_build_array(
    jsonb_build_object('operationId', v_time_op, 'kind', 'time.transition', 'outcome', 'conflict',
      'code', 'version_conflict', 'fingerprint', repeat('a', 64), 'capturedAt', '2037-11-09T07:00:00Z', 'sentAt', '2037-11-10T06:00:00Z',
      'jobId', null, 'lineId', null)
  ));
  select * into v_record from public.field_sync_refusals where operation_id = v_time_op;
  if (select count(*) from public.field_sync_refusals where operation_id = v_time_op) <> 1
    or v_record.code is distinct from 'closed_period' or v_record.sent_at is distinct from '2037-11-09T10:00:00Z'
    or v_record.received_at is distinct from v_received
  then
    raise exception 'a resend must leave the first record as it was: %', row_to_json(v_record);
  end if;

  -- A retry is never recorded.
  begin
    perform public.record_field_sync_verdicts(v_org, v_worker, jsonb_build_array(
      jsonb_build_object('operationId', '72000000-0000-4000-8000-000000000104', 'kind', 'time.transition',
        'outcome', 'retry', 'code', 'unavailable', 'fingerprint', repeat('a', 64), 'capturedAt', '2037-11-09T09:00:00Z',
        'sentAt', '2037-11-09T10:00:00Z', 'jobId', null, 'lineId', null)
    ));
    raise exception 'a retry must not be recorded';
  exception when raise_exception then
    if sqlerrm <> 'invalid_input' then raise; end if;
  end;

  -- Another person's accepted send of the same operation id settles nothing.
  perform public.record_field_sync_verdicts(v_org, v_colleague, jsonb_build_array(
    jsonb_build_object('operationId', v_time_op, 'kind', 'time.transition', 'outcome', 'accepted',
      'code', 'accepted', 'fingerprint', repeat('a', 64), 'capturedAt', '2037-11-09T07:00:00Z', 'sentAt', '2037-11-10T07:00:00Z',
      'jobId', null, 'lineId', null)
  ));
  if (select settled_at from public.field_sync_refusals where operation_id = v_time_op) is not null then
    raise exception 'another person''s accepted send must not settle the record';
  end if;

  -- The same person's accepted send of another kind or other content under the id settles nothing.
  perform public.record_field_sync_verdicts(v_org, v_worker, jsonb_build_array(
    jsonb_build_object('operationId', v_time_op, 'kind', 'document.register', 'outcome', 'replayed',
      'code', 'replayed', 'fingerprint', repeat('a', 64), 'capturedAt', '2037-11-09T07:00:00Z',
      'sentAt', '2037-11-10T07:00:00Z', 'jobId', null, 'lineId', null),
    jsonb_build_object('operationId', v_time_op, 'kind', 'time.transition', 'outcome', 'accepted',
      'code', 'accepted', 'fingerprint', repeat('b', 64), 'capturedAt', '2037-11-09T07:00:00Z',
      'sentAt', '2037-11-10T07:00:00Z', 'jobId', null, 'lineId', null)
  ));
  if (select settled_at from public.field_sync_refusals where operation_id = v_time_op) is not null then
    raise exception 'another kind or other content under the operation id must not settle the record';
  end if;

  -- The same person's later accepted send settles it as the system.
  perform public.record_field_sync_verdicts(v_org, v_worker, jsonb_build_array(
    jsonb_build_object('operationId', v_time_op, 'kind', 'time.transition', 'outcome', 'accepted',
      'code', 'accepted', 'fingerprint', repeat('a', 64), 'capturedAt', '2037-11-09T07:00:00Z', 'sentAt', '2037-11-10T07:00:00Z',
      'jobId', null, 'lineId', null)
  ));
  select * into v_record from public.field_sync_refusals where operation_id = v_time_op;
  if v_record.settled_at is null or v_record.settled_by_kind is distinct from 'system' or v_record.settled_by is not null
    or v_record.code is distinct from 'closed_period'
  then
    raise exception 'a later accepted send must settle the record as the system: %', row_to_json(v_record);
  end if;

  -- A person outside the organization records nothing.
  begin
    perform public.record_field_sync_verdicts(v_org, '72000000-0000-4000-8000-000000000004', jsonb_build_array(
      jsonb_build_object('operationId', '72000000-0000-4000-8000-000000000105', 'kind', 'time.transition',
        'outcome', 'rejected', 'code', 'forbidden', 'fingerprint', repeat('a', 64), 'capturedAt', '2037-11-09T09:00:00Z',
        'sentAt', '2037-11-09T10:00:00Z', 'jobId', null, 'lineId', null)
    ));
    raise exception 'a foreign person must not record a refusal';
  exception when raise_exception then
    if sqlerrm <> 'not_authorized' then raise; end if;
  end;
end $$;

reset role;

-- An employee reads no record, not even their own; a client writes none.
select set_config('request.jwt.claims',
  json_build_object('sub', '72000000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.field_sync_refusals) then
    raise exception 'an employee must read no refusal record';
  end if;
  begin
    insert into public.field_sync_refusals (organization_id, operation_id, user_id, kind, outcome, code,
      fingerprint, captured_at, sent_at)
    values ('72000000-0000-4000-8000-000000000010', gen_random_uuid(),
      '72000000-0000-4000-8000-000000000003', 'time.transition', 'rejected', 'forbidden', repeat('a', 64), now(), now());
    raise exception 'a client must not write a refusal record';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- Another organization's admin reads nothing.
select set_config('request.jwt.claims',
  json_build_object('sub', '72000000-0000-4000-8000-000000000004', 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.field_sync_refusals) then
    raise exception 'another organization must read no refusal record';
  end if;
end $$;
reset role;

-- Admin and Büro read their organization's records.
select set_config('request.jwt.claims',
  json_build_object('sub', '72000000-0000-4000-8000-000000000001', 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.field_sync_refusals) <> 2 then
    raise exception 'the admin must read the organization''s two records';
  end if;
end $$;
reset role;
select set_config('request.jwt.claims',
  json_build_object('sub', '72000000-0000-4000-8000-000000000002', 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.field_sync_refusals) <> 2 then
    raise exception 'Büro must read the organization''s two records';
  end if;
end $$;
reset role;

-- A suspended member is no effective member: their verdicts are not recorded, and a
-- suspended Büro member settles nothing.
do $$
begin
  if (select count(*) from public.personnel_access_lifecycles lifecycle
      where lifecycle.organization_id = '72000000-0000-4000-8000-000000000010'
        and lifecycle.state = 'suspended') <> 2
  then
    raise exception 'the fixture must suspend two members';
  end if;
  begin
    perform public.record_field_sync_verdicts('72000000-0000-4000-8000-000000000010',
      '72000000-0000-4000-8000-000000000006', jsonb_build_array(
        jsonb_build_object('operationId', '72000000-0000-4000-8000-000000000106', 'kind', 'time.transition',
          'outcome', 'rejected', 'code', 'forbidden', 'fingerprint', repeat('a', 64),
          'capturedAt', '2037-11-09T09:00:00Z', 'sentAt', '2037-11-09T10:00:00Z', 'jobId', null, 'lineId', null)
      ));
    raise exception 'a suspended member''s verdicts must not be recorded';
  exception when raise_exception then
    if sqlerrm <> 'not_authorized' then raise; end if;
  end;
  begin
    perform public.settle_field_sync_refusal('72000000-0000-4000-8000-000000000010',
      '72000000-0000-4000-8000-000000000007',
      (select id from public.field_sync_refusals where operation_id = '72000000-0000-4000-8000-000000000102'));
    raise exception 'a suspended Büro member must not settle a record';
  exception when raise_exception then
    if sqlerrm <> 'not_authorized' then raise; end if;
  end;
  if exists (select 1 from public.field_sync_refusals
      where operation_id = '72000000-0000-4000-8000-000000000106'
        or (operation_id = '72000000-0000-4000-8000-000000000102' and settled_at is not null))
  then
    raise exception 'a suspended member must leave the records as they were';
  end if;
end $$;

-- Two more open refusals: one for Admin's settlement, one that stays open.
select public.record_field_sync_verdicts('72000000-0000-4000-8000-000000000010',
  '72000000-0000-4000-8000-000000000003', jsonb_build_array(
    jsonb_build_object('operationId', '72000000-0000-4000-8000-000000000107', 'kind', 'time.transition',
      'outcome', 'conflict', 'code', 'correction_required', 'fingerprint', repeat('c', 64),
      'capturedAt', '2037-11-09T09:00:00Z', 'sentAt', '2037-11-11T10:00:00Z', 'jobId', null, 'lineId', null),
    jsonb_build_object('operationId', '72000000-0000-4000-8000-000000000108', 'kind', 'job.visit_outcome',
      'outcome', 'conflict', 'code', 'office_changed', 'fingerprint', repeat('d', 64),
      'capturedAt', '2037-11-09T09:30:00Z', 'sentAt', '2037-11-11T10:00:00Z', 'jobId', null, 'lineId', null)
  ));

-- The office settles a record as the server calls it: Admin and Büro of its organization only.
set local role service_role;
do $$
declare
  v_org constant uuid := '72000000-0000-4000-8000-000000000010';
  v_admin constant uuid := '72000000-0000-4000-8000-000000000001';
  v_buero constant uuid := '72000000-0000-4000-8000-000000000002';
  v_worker constant uuid := '72000000-0000-4000-8000-000000000003';
  v_refusal uuid;
  v_admins_refusal uuid;
  v_system_settled public.field_sync_refusals%rowtype;
  v_settled timestamptz;
  v_again timestamptz;
  v_record public.field_sync_refusals%rowtype;
begin
  select id into v_refusal from public.field_sync_refusals
  where operation_id = '72000000-0000-4000-8000-000000000102';
  select id into v_admins_refusal from public.field_sync_refusals
  where operation_id = '72000000-0000-4000-8000-000000000107';

  begin
    perform public.settle_field_sync_refusal(v_org, v_worker, v_refusal);
    raise exception 'an employee must not settle a record';
  exception when raise_exception then
    if sqlerrm <> 'not_authorized' then raise; end if;
  end;
  begin
    perform public.settle_field_sync_refusal(v_org, '72000000-0000-4000-8000-000000000004', v_refusal);
    raise exception 'another organization''s admin must not settle a record';
  exception when raise_exception then
    if sqlerrm <> 'not_authorized' then raise; end if;
  end;
  begin
    perform public.settle_field_sync_refusal('72000000-0000-4000-8000-000000000011',
      '72000000-0000-4000-8000-000000000004', v_refusal);
    raise exception 'a record of another organization must not be found';
  exception when raise_exception then
    if sqlerrm <> 'not_found' then raise; end if;
  end;
  if (select settled_at from public.field_sync_refusals where id = v_refusal) is not null then
    raise exception 'a refused settlement must leave the record unsettled';
  end if;

  v_settled := public.settle_field_sync_refusal(v_org, v_buero, v_refusal);
  select * into v_record from public.field_sync_refusals where id = v_refusal;
  if v_settled is null or v_record.settled_at is distinct from v_settled
    or v_record.settled_by_kind is distinct from 'office' or v_record.settled_by is distinct from v_buero
  then
    raise exception 'Büro''s settlement must be the office''s: %', row_to_json(v_record);
  end if;
  v_again := public.settle_field_sync_refusal(v_org, v_admin, v_refusal);
  select * into v_record from public.field_sync_refusals where id = v_refusal;
  if v_again is distinct from v_settled or v_record.settled_by is distinct from v_buero then
    raise exception 'a second settlement must change nothing: %', row_to_json(v_record);
  end if;

  v_settled := public.settle_field_sync_refusal(v_org, v_admin, v_admins_refusal);
  select * into v_record from public.field_sync_refusals where id = v_admins_refusal;
  if v_settled is null or v_record.settled_at is distinct from v_settled
    or v_record.settled_by_kind is distinct from 'office' or v_record.settled_by is distinct from v_admin
  then
    raise exception 'Admin''s settlement must be the office''s: %', row_to_json(v_record);
  end if;

  -- The operation got through before the office pressed: the record stays the system's.
  select * into v_system_settled from public.field_sync_refusals
  where operation_id = '72000000-0000-4000-8000-000000000101';
  perform public.settle_field_sync_refusal(v_org, v_buero, v_system_settled.id);
  select * into v_record from public.field_sync_refusals where id = v_system_settled.id;
  if v_record is distinct from v_system_settled then
    raise exception 'the office must not change a record the system settled: %', row_to_json(v_record);
  end if;

  if (select settled_at from public.field_sync_refusals
      where operation_id = '72000000-0000-4000-8000-000000000108') is not null
  then
    raise exception 'a settlement must leave the person''s other records open';
  end if;

  -- A resend of what the office settled, refused again or accepted, opens and changes nothing.
  select * into v_record from public.field_sync_refusals where id = v_refusal;
  perform public.record_field_sync_verdicts(v_org, v_worker, jsonb_build_array(
    jsonb_build_object('operationId', v_record.operation_id, 'kind', v_record.kind, 'outcome', 'conflict',
      'code', v_record.code, 'fingerprint', v_record.fingerprint, 'capturedAt', v_record.captured_at,
      'sentAt', '2037-11-12T10:00:00Z', 'jobId', null, 'lineId', null),
    jsonb_build_object('operationId', v_record.operation_id, 'kind', v_record.kind, 'outcome', 'accepted',
      'code', 'accepted', 'fingerprint', v_record.fingerprint, 'capturedAt', v_record.captured_at,
      'sentAt', '2037-11-12T10:00:00Z', 'jobId', null, 'lineId', null)
  ));
  if (select refusal from public.field_sync_refusals refusal where refusal.id = v_refusal)
    is distinct from v_record
  then
    raise exception 'a resend must leave a record the office settled as it was';
  end if;
end $$;
reset role;

-- The retention deletes only records settled more than 90 days ago.
insert into public.field_sync_refusals (organization_id, operation_id, user_id, kind, outcome, code,
  fingerprint, captured_at, sent_at, received_at, settled_at, settled_by_kind)
values
('72000000-0000-4000-8000-000000000010', '72000000-0000-4000-8000-000000000201',
 '72000000-0000-4000-8000-000000000003', 'time.transition', 'rejected', 'forbidden', repeat('a', 64),
 now() - interval '200 days', now() - interval '200 days', now() - interval '200 days',
 now() - interval '91 days', 'system'),
('72000000-0000-4000-8000-000000000010', '72000000-0000-4000-8000-000000000202',
 '72000000-0000-4000-8000-000000000003', 'time.transition', 'rejected', 'forbidden', repeat('a', 64),
 now() - interval '200 days', now() - interval '200 days', now() - interval '200 days',
 now() - interval '89 days', 'system'),
('72000000-0000-4000-8000-000000000010', '72000000-0000-4000-8000-000000000203',
 '72000000-0000-4000-8000-000000000003', 'time.transition', 'rejected', 'forbidden', repeat('a', 64),
 now() - interval '200 days', now() - interval '200 days', now() - interval '200 days', null, null);

select app_private.delete_settled_field_sync_refusals();

do $$
begin
  if exists (select 1 from public.field_sync_refusals where operation_id = '72000000-0000-4000-8000-000000000201') then
    raise exception 'a record settled 91 days ago must be deleted';
  end if;
  if not exists (select 1 from public.field_sync_refusals where operation_id = '72000000-0000-4000-8000-000000000202') then
    raise exception 'a record settled 89 days ago must stay';
  end if;
  if not exists (select 1 from public.field_sync_refusals where operation_id = '72000000-0000-4000-8000-000000000203') then
    raise exception 'an unsettled record must stay, however old';
  end if;
  if (select count(*) from public.field_sync_refusals
      where operation_id in ('72000000-0000-4000-8000-000000000101', '72000000-0000-4000-8000-000000000102')) <> 2
  then
    raise exception 'records settled today must stay';
  end if;
end $$;

rollback;
