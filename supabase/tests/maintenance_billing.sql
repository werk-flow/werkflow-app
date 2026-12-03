-- Billing is append-only, office-only and scoped to completed visit jobs.
begin;

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('47400000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','service-report-admin@example.test','',now(),'{}','{"first_name":"Erika","last_name":"Musterfrau"}',now(),now()),
('47400000-0000-4000-8000-000000000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','service-report-employee@example.test','',now(),'{}','{"first_name":"Max","last_name":"Mustermann"}',now(),now()),
('47400000-0000-4000-8000-000000000003','00000000-0000-0000-0000-000000000000','authenticated','authenticated','service-report-outsider@example.test','',now(),'{}','{"first_name":"Fremd","last_name":"Admin"}',now(),now()),
('47400000-0000-4000-8000-000000000004','00000000-0000-0000-0000-000000000000','authenticated','authenticated','service-billing-former@example.test','',now(),'{}','{"first_name":"Erika","last_name":"Ehemalig"}',now(),now());
insert into public.organizations(id,name,admin_id,unique_code) values
('47400000-0000-4000-8000-000000000010','Haustechnik Sonnenberg GmbH','47400000-0000-4000-8000-000000000001','REPORTSA'),
('47400000-0000-4000-8000-000000000011','Fremde Haustechnik','47400000-0000-4000-8000-000000000003','REPORTSB');
insert into public.organization_members(organization_id,user_id,role) values
('47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000002','employee');
insert into public.clients(id,organization_id,name) values
('47400000-0000-4000-8000-000000000020','47400000-0000-4000-8000-000000000010','Hausverwaltung Lindenhof GmbH'),
('47400000-0000-4000-8000-000000000021','47400000-0000-4000-8000-000000000011','Fremdkunde');
insert into public.client_sites(id,organization_id,client_id,name,is_primary,created_by) values
('47400000-0000-4000-8000-000000000030','47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000020','Heizzentrale Lindenhof',true,'47400000-0000-4000-8000-000000000001'),
('47400000-0000-4000-8000-000000000031','47400000-0000-4000-8000-000000000011','47400000-0000-4000-8000-000000000021','Fremdort',true,'47400000-0000-4000-8000-000000000003');
insert into public.jobs(id,organization_id,created_by,client_id,site_id,job_number,title) values
('47400000-0000-4000-8000-000000000040','47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000001','47400000-0000-4000-8000-000000000020','47400000-0000-4000-8000-000000000030','AUF-REPORT-1','Wartungsbesuch'),
('47400000-0000-4000-8000-000000000049','47400000-0000-4000-8000-000000000011','47400000-0000-4000-8000-000000000003','47400000-0000-4000-8000-000000000021','47400000-0000-4000-8000-000000000031','AUF-REPORT-B','Fremdbesuch');

-- Maintenance rows are written only through their RPCs; the seed bypasses the
-- write guards and validation triggers, so every reference is set by hand.
set local session_replication_role = replica;
insert into public.installed_equipment(id,organization_id,client_id,site_id,equipment_number,name,category,state,created_by,updated_by) values
('47400000-0000-4000-8000-000000000035','47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000020','47400000-0000-4000-8000-000000000030','AN-REPORT-1','Gas-Brennwertkessel','heat_generation','active','47400000-0000-4000-8000-000000000001','47400000-0000-4000-8000-000000000001');
insert into public.work_templates(id,organization_id,target_type) values
('47400000-0000-4000-8000-000000000050','47400000-0000-4000-8000-000000000010','job'),
('47400000-0000-4000-8000-000000000051','47400000-0000-4000-8000-000000000011','job');
insert into public.work_template_versions(id,organization_id,template_id,version_number,name) values
('47400000-0000-4000-8000-000000000052','47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000050',1,'Heizungswartung'),
('47400000-0000-4000-8000-000000000053','47400000-0000-4000-8000-000000000011','47400000-0000-4000-8000-000000000051',1,'Fremdwartung');
insert into public.maintenance_plans(id,organization_id,plan_number,client_id,site_id,status,current_revision_id,created_by,updated_by) values
('47400000-0000-4000-8000-000000000060','47400000-0000-4000-8000-000000000010','WPL-REPORT','47400000-0000-4000-8000-000000000020','47400000-0000-4000-8000-000000000030','active','47400000-0000-4000-8000-000000000061','47400000-0000-4000-8000-000000000001','47400000-0000-4000-8000-000000000001'),
('47400000-0000-4000-8000-000000000062','47400000-0000-4000-8000-000000000011','WPL-FREMD','47400000-0000-4000-8000-000000000021','47400000-0000-4000-8000-000000000031','active','47400000-0000-4000-8000-000000000063','47400000-0000-4000-8000-000000000003','47400000-0000-4000-8000-000000000003');
insert into public.maintenance_plan_revisions(id,organization_id,maintenance_plan_id,revision_number,template_version_id,effective_from_date,first_due_date,interval_months,due_window_before_days,due_window_after_days,planned_duration_minutes,next_due_basis,reason,created_by) values
('47400000-0000-4000-8000-000000000061','47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000060',1,'47400000-0000-4000-8000-000000000052','2026-01-01','2026-01-10',12,10,10,120,'planned_due_date','Erstanlage','47400000-0000-4000-8000-000000000001'),
('47400000-0000-4000-8000-000000000063','47400000-0000-4000-8000-000000000011','47400000-0000-4000-8000-000000000062',1,'47400000-0000-4000-8000-000000000053','2026-01-01','2026-01-10',12,10,10,120,'planned_due_date','Erstanlage','47400000-0000-4000-8000-000000000003');
insert into public.maintenance_plan_revision_equipment(organization_id,maintenance_plan_revision_id,equipment_id,created_by) values
('47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000061','47400000-0000-4000-8000-000000000035','47400000-0000-4000-8000-000000000001');
-- D1 and D3 are completed on one visit job, D2 still waits for its visit, DB belongs to the other organization.
insert into public.maintenance_due_work(id,organization_id,maintenance_plan_id,maintenance_plan_revision_id,original_due_date,due_date,window_start_date,window_end_date,status,scope_outcome,completed_on,job_id,version,created_by,updated_by) values
('47400000-0000-4000-8000-000000000071','47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000060','47400000-0000-4000-8000-000000000061','2026-01-10','2026-01-10','2025-12-31','2026-01-20','completed','partial','2026-01-12','47400000-0000-4000-8000-000000000040',2,'47400000-0000-4000-8000-000000000001','47400000-0000-4000-8000-000000000001'),
('47400000-0000-4000-8000-000000000072','47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000060','47400000-0000-4000-8000-000000000061','2026-03-10','2026-03-10','2026-02-28','2026-03-20','visit_created',null,null,'47400000-0000-4000-8000-000000000040',1,'47400000-0000-4000-8000-000000000001','47400000-0000-4000-8000-000000000001'),
('47400000-0000-4000-8000-000000000073','47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000060','47400000-0000-4000-8000-000000000061','2026-02-10','2026-02-10','2026-01-31','2026-02-20','completed','complete','2026-01-12','47400000-0000-4000-8000-000000000040',2,'47400000-0000-4000-8000-000000000001','47400000-0000-4000-8000-000000000001'),
('47400000-0000-4000-8000-000000000079','47400000-0000-4000-8000-000000000011','47400000-0000-4000-8000-000000000062','47400000-0000-4000-8000-000000000063','2026-01-10','2026-01-10','2025-12-31','2026-01-20','completed','complete','2026-01-12','47400000-0000-4000-8000-000000000049',2,'47400000-0000-4000-8000-000000000003','47400000-0000-4000-8000-000000000003');
insert into public.job_assignments(organization_id,job_id,user_id,assigned_by) values ('47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000040','47400000-0000-4000-8000-000000000002','47400000-0000-4000-8000-000000000001');
set local session_replication_role = origin;

-- The search filters before the page: an older visit that matches no equipment term takes page 1
-- of an unfiltered read, but a filtered read's page 1 holds the matching visit. The probe's rows
-- roll back to the savepoint.
savepoint billing_search_probe;
set local session_replication_role = replica;
insert into public.jobs(id,organization_id,created_by,client_id,site_id,job_number,title) values
('47400000-0000-4000-8000-000000000041','47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000001','47400000-0000-4000-8000-000000000020','47400000-0000-4000-8000-000000000030','AUF-REPORT-0','Älterer Wartungsbesuch');
insert into public.maintenance_plan_revisions
select (jsonb_populate_record(null::public.maintenance_plan_revisions, to_jsonb(revision)
  || jsonb_build_object('id', '47400000-0000-4000-8000-000000000064', 'revision_number', 2))).*
from public.maintenance_plan_revisions revision where revision.id = '47400000-0000-4000-8000-000000000061';
insert into public.maintenance_due_work(id,organization_id,maintenance_plan_id,maintenance_plan_revision_id,original_due_date,due_date,window_start_date,window_end_date,status,scope_outcome,completed_on,job_id,version,created_by,updated_by) values
('47400000-0000-4000-8000-000000000074','47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000060','47400000-0000-4000-8000-000000000064','2025-12-01','2025-12-01','2025-11-21','2025-12-11','completed','complete','2025-12-01','47400000-0000-4000-8000-000000000041',2,'47400000-0000-4000-8000-000000000001','47400000-0000-4000-8000-000000000001');
set local session_replication_role = origin;
do $$ declare
  org constant uuid := '47400000-0000-4000-8000-000000000010';
  result jsonb;
begin
  result := public.read_maintenance_billing_page(org, '', false, 1, 1);
  if (result->>'total')::int is distinct from 2 or result->'rows'->0->>'job_id' is distinct from '47400000-0000-4000-8000-000000000041' then
    raise exception 'the probe needs the older visit first on an unfiltered page: %', result;
  end if;
  foreach result in array array[
    public.read_maintenance_billing_page(org, 'Gas', false, 1, 1),
    public.read_maintenance_billing_page(org, 'AN-REPORT', false, 1, 1)
  ] loop
    if (result->>'total')::int is distinct from 1 or jsonb_array_length(result->'rows') is distinct from 1
      or result->'rows'->0->>'job_id' is distinct from '47400000-0000-4000-8000-000000000040' then
      raise exception 'equipment search must apply before the page: %', result;
    end if;
  end loop;
end $$;
rollback to savepoint billing_search_probe;

create function pg_temp.refuse(statement text, expected text) returns void language plpgsql as $$
begin
  begin execute statement;
  exception when others then
    if strpos(sqlerrm, expected) > 0 then return; end if;
    raise;
  end;
  raise exception 'expected refusal: %', expected;
end $$;

do $$ declare
  org constant uuid := '47400000-0000-4000-8000-000000000010';
  actor constant uuid := '47400000-0000-4000-8000-000000000001';
  job constant uuid := '47400000-0000-4000-8000-000000000040';
  first_id uuid;
  reverse_id uuid;
  second_id uuid;
  result jsonb;
begin
  result := public.read_maintenance_billing_page(org, '', false, 1, 50);
  if (result->>'total')::int is distinct from 1 or jsonb_array_length(result->'rows') is distinct from 1 then
    raise exception 'multiple completed items must produce one billing visit';
  end if;
  if (result->'rows'->0->>'visit_day') is distinct from '2026-01-12' then raise exception 'visit day must come from completion'; end if;
  if (public.read_maintenance_billing_page(org, 'Gas', false, 1, 1)->>'total')::int is distinct from 1
    or (public.read_maintenance_billing_page(org, 'AN-REPORT', false, 1, 1)->>'total')::int is distinct from 1 then
    raise exception 'equipment search must apply before count and page';
  end if;
  result := public.read_maintenance_billing_page(org, '', false, 1, 50, false);
  if (result->>'openCount')::int is distinct from 1 or jsonb_array_length(result->'rows') is distinct from 0 then
    raise exception 'inactive billing tab must read the open count without visit details';
  end if;
  first_id := public.record_maintenance_billing_decision(org, actor, job, '47400000-0000-4000-8000-000000000080', 'in_sykasoft_abgerechnet', 'RE-SYN-42', '2026-02-28');
  if first_id is distinct from public.record_maintenance_billing_decision(org, actor, job, '47400000-0000-4000-8000-000000000080', 'in_sykasoft_abgerechnet', 'RE-SYN-42', '2026-02-28') then raise exception 'retry must return the first decision'; end if;
  perform pg_temp.refuse(format('select public.reverse_maintenance_billing_decision(%L,%L,%L,%L,%L,%L)', org, actor, job, '47400000-0000-4000-8000-000000000080', first_id, 'Andere Operation'), 'maintenance_billing_idempotency_conflict');
  perform pg_temp.refuse(format('select public.record_maintenance_billing_decision(%L,%L,%L,%L,%L,%L,%L)', org, actor, job, '47400000-0000-4000-8000-000000000080', 'in_sykasoft_abgerechnet', 'ANDERE-NUMMER', '2026-02-28'), 'maintenance_billing_idempotency_conflict');
  update public.profiles set first_name='Erika Neu' where id=actor;
  if public.read_maintenance_billing_page(org, '', true, 1, 50)->'rows'->0->>'actor_name' is distinct from 'Erika Neu Musterfrau' then raise exception 'current member name must resolve on read'; end if;
  if (public.read_maintenance_billing_page(org, '', false, 1, 50)->>'total')::int is distinct from 0 then raise exception 'settled job remains open'; end if;
  if (public.read_maintenance_billing_page(org, '', true, 1, 50)->>'total')::int is distinct from 1 then raise exception 'settled job is missing'; end if;
  perform pg_temp.refuse(format('select public.record_maintenance_billing_decision(%L,%L,%L,gen_random_uuid(),%L,null,null,%L)', org, actor, job, 'nicht_abzurechnen', 'Im Vertrag enthalten'), 'maintenance_billing_stale');
  reverse_id := public.reverse_maintenance_billing_decision(org, actor, job, '47400000-0000-4000-8000-000000000081', first_id, 'Falscher Besuch');
  if reverse_id is distinct from public.reverse_maintenance_billing_decision(org, actor, job, '47400000-0000-4000-8000-000000000081', first_id, 'Falscher Besuch') then raise exception 'reversal must be idempotent'; end if;
  second_id := public.record_maintenance_billing_decision(org, actor, job, '47400000-0000-4000-8000-000000000082', 'nicht_abzurechnen', null, null, 'Im Vertrag enthalten');
  perform pg_temp.refuse(format('select public.reverse_maintenance_billing_decision(%L,%L,%L,gen_random_uuid(),%L,%L)', org, actor, job, first_id, 'Falscher Besuch'), 'maintenance_billing_stale');
  perform public.reverse_maintenance_billing_decision(org, actor, job, '47400000-0000-4000-8000-000000000083', second_id, 'Doch abzurechnen');
  if (select count(*) from public.maintenance_billing_decisions where organization_id = org) is distinct from 4 then raise exception 'each decision and reversal must append one row'; end if;
  perform pg_temp.refuse(format('select public.record_maintenance_billing_decision(%L,%L,%L,gen_random_uuid(),%L,null,null,%L)', org, '47400000-0000-4000-8000-000000000002', job, 'nicht_abzurechnen', 'Im Vertrag enthalten'), 'maintenance_not_authorized');
  perform pg_temp.refuse(format('select public.record_maintenance_billing_decision(%L,%L,%L,gen_random_uuid(),%L,null,null,%L)', org, '47400000-0000-4000-8000-000000000003', job, 'nicht_abzurechnen', 'Im Vertrag enthalten'), 'maintenance_not_authorized');
  perform pg_temp.refuse(format('select public.record_maintenance_billing_decision(%L,%L,%L,gen_random_uuid(),%L,null,null,%L)', org, actor, '47400000-0000-4000-8000-000000000049', 'nicht_abzurechnen', 'Im Vertrag enthalten'), 'maintenance_billing_visit_not_found');
  if has_function_privilege('anon', 'public.record_maintenance_billing_decision(uuid,uuid,uuid,uuid,text,text,date,text,uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.reverse_maintenance_billing_decision(uuid,uuid,uuid,uuid,uuid,text)', 'execute')
    or has_table_privilege('service_role', 'public.maintenance_billing_decisions', 'insert')
    or has_table_privilege('authenticated', 'public.maintenance_billing_decisions', 'select') then raise exception 'billing writes must pass the office function'; end if;
end $$;

-- A filed report is available only while its document is filed and outside the trash.
set local session_replication_role = replica;
insert into public.documents(id,organization_id,storage_path,original_file_name,display_name,size_bytes,uploaded_by,filed_at,filed_by,metadata)
values ('47400000-0000-4000-8000-000000000100','47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000010/billing/report.pdf','report.pdf','Servicebericht',1,'47400000-0000-4000-8000-000000000001',now(),'47400000-0000-4000-8000-000000000001',jsonb_build_object('contentHash',repeat('a',64)));
insert into public.maintenance_service_reports(id,organization_id,maintenance_due_work_id,document_id,report_number,created_by)
values ('47400000-0000-4000-8000-000000000101','47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000071','47400000-0000-4000-8000-000000000100',1,'47400000-0000-4000-8000-000000000001');
do $$ begin
  if public.read_maintenance_billing_page('47400000-0000-4000-8000-000000000010','',false,1,50)->'rows'->0->>'has_report' is distinct from 'true' then raise exception 'filed Servicebericht must be available for billing'; end if;
end $$;
update public.documents set deleted_at=now() where organization_id='47400000-0000-4000-8000-000000000010' and id='47400000-0000-4000-8000-000000000100';
set local session_replication_role = origin;
do $$ begin
  if public.read_maintenance_billing_page('47400000-0000-4000-8000-000000000010','',false,1,50)->'rows'->0->>'has_report' is distinct from 'false' then raise exception 'trashed Servicebericht must be unavailable for billing'; end if;
end $$;

-- Role alone is insufficient after personnel access is suspended.
update public.organization_members set role='buero' where organization_id='47400000-0000-4000-8000-000000000010' and user_id='47400000-0000-4000-8000-000000000002';
do $$ declare record_id uuid; begin
  select id into record_id from public.employee_records where organization_id='47400000-0000-4000-8000-000000000010' and user_id='47400000-0000-4000-8000-000000000002';
  perform public.set_personnel_access_transition('47400000-0000-4000-8000-000000000001','47400000-0000-4000-8000-000000000010',record_id,0,'suspend_now',clock_timestamp(),'Gesperrt',gen_random_uuid(),repeat('c',64));
  begin
    perform public.record_maintenance_billing_decision('47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000002','47400000-0000-4000-8000-000000000040',gen_random_uuid(),'nicht_abzurechnen',null,null,'Im Vertrag enthalten');
    raise exception 'suspended office actor must not record a billing decision';
  exception when others then if sqlerrm <> 'maintenance_not_authorized' then raise; end if;
  end;
end $$;
update public.organization_members set role='employee' where organization_id='47400000-0000-4000-8000-000000000010' and user_id='47400000-0000-4000-8000-000000000002';

-- The invoice projection reads E2c's authoritative kind and status.
set local session_replication_role = replica;
insert into public.invoices(id,organization_id,status,kind,invoice_number,job_id,client_id,recipient_client_id,created_by,updated_by,issue_date,issued_at,issue_snapshot)
select seed.id,'47400000-0000-4000-8000-000000000010','ausgestellt',seed.kind,seed.number,'47400000-0000-4000-8000-000000000040','47400000-0000-4000-8000-000000000020','47400000-0000-4000-8000-000000000020','47400000-0000-4000-8000-000000000001','47400000-0000-4000-8000-000000000001','2026-02-28',now(),'{}'
from (values ('47400000-0000-4000-8000-000000000096'::uuid,'anzahlungsrechnung','RE-SYN-96'),
  ('47400000-0000-4000-8000-000000000097'::uuid,'abschlagsrechnung','RE-SYN-97')) seed(id,kind,number);
do $$ declare decision uuid; begin
  if (public.read_maintenance_billing_page('47400000-0000-4000-8000-000000000010','',false,1,50)->>'total')::int is distinct from 1 then raise exception 'issued deposit and progress invoices must leave the visit open'; end if;
  decision := public.record_maintenance_billing_decision('47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000001','47400000-0000-4000-8000-000000000040',gen_random_uuid(),'nicht_abzurechnen',null,null,'Im Vertrag enthalten');
  perform public.reverse_maintenance_billing_decision('47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000001','47400000-0000-4000-8000-000000000040',gen_random_uuid(),decision,'Doch abzurechnen');
end $$;
insert into public.invoices(id,organization_id,status,invoice_number,job_id,client_id,recipient_client_id,created_by,updated_by,issue_date,issued_at,issue_snapshot)
values ('47400000-0000-4000-8000-000000000090','47400000-0000-4000-8000-000000000010','ausgestellt','RE-SYN-90','47400000-0000-4000-8000-000000000040','47400000-0000-4000-8000-000000000020','47400000-0000-4000-8000-000000000020','47400000-0000-4000-8000-000000000001','47400000-0000-4000-8000-000000000001','2026-02-28',now(),'{}');
do $$ begin
  if (public.read_maintenance_billing_page('47400000-0000-4000-8000-000000000010','',false,1,50)->>'total')::int is distinct from 0 then raise exception 'issued invoice must settle a job'; end if;
end $$;
update public.invoices set status='storniert' where id='47400000-0000-4000-8000-000000000090';
insert into public.invoices(id,organization_id,status,invoice_number,job_id,client_id,recipient_client_id,created_by,updated_by,issue_date,issued_at,issue_snapshot,cancels_invoice_id,cancellation_reason)
select '47400000-0000-4000-8000-000000000094',organization_id,'ausgestellt','RE-SYN-94',job_id,client_id,recipient_client_id,created_by,updated_by,issue_date,issued_at,issue_snapshot,id,'Falscher Besuch'
from public.invoices where organization_id='47400000-0000-4000-8000-000000000010' and id='47400000-0000-4000-8000-000000000090';
do $$ begin
  if (public.read_maintenance_billing_page('47400000-0000-4000-8000-000000000010','',false,1,50)->>'total')::int is distinct from 1 then raise exception 'an issued Stornorechnung must leave the visit open'; end if;
end $$;
insert into public.invoices(id,organization_id,status,invoice_number,job_id,client_id,recipient_client_id,created_by,updated_by,issue_date,issued_at,issue_snapshot,corrects_invoice_id)
select '47400000-0000-4000-8000-000000000095',organization_id,'ausgestellt','RE-SYN-95',job_id,client_id,recipient_client_id,created_by,updated_by,issue_date,issued_at,issue_snapshot,id
from public.invoices where organization_id='47400000-0000-4000-8000-000000000010' and id='47400000-0000-4000-8000-000000000090';
do $$ begin
  if public.read_maintenance_billing_page('47400000-0000-4000-8000-000000000010','',true,1,50)->'rows'->0->>'werkflow_invoice_number' is distinct from 'RE-SYN-95' then raise exception 'an issued correction must settle under its own invoice number'; end if;
end $$;
update public.invoices set status='storniert' where organization_id='47400000-0000-4000-8000-000000000010' and id='47400000-0000-4000-8000-000000000095';
set local session_replication_role = origin;
do $$ begin
  if (public.read_maintenance_billing_page('47400000-0000-4000-8000-000000000010','',false,1,50)->>'total')::int is distinct from 1 then raise exception 'cancelled invoice must return a job to open'; end if;
end $$;
insert into public.jobs(id,organization_id,created_by,job_number,title) values
('47400000-0000-4000-8000-000000000091','47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000001','AUF-SYN-91','Ohne Wartungsabschluss');
select pg_temp.refuse($q$select public.record_maintenance_billing_decision('47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000001','47400000-0000-4000-8000-000000000091',gen_random_uuid(),'nicht_abzurechnen',null,null,'Ohne Besuch')$q$, 'maintenance_billing_visit_not_found');
-- A former actor's profile belongs to their remaining organization, not this billing history.
insert into public.organization_members(organization_id,user_id,role) values ('47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000003','buero');
select public.record_maintenance_billing_decision('47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000003','47400000-0000-4000-8000-000000000040','47400000-0000-4000-8000-000000000093','nicht_abzurechnen',null,null,'Im Vertrag enthalten');
delete from public.organization_members where organization_id='47400000-0000-4000-8000-000000000010' and user_id='47400000-0000-4000-8000-000000000003';
update public.profiles set first_name='Erika im anderen Team' where id='47400000-0000-4000-8000-000000000003';
do $$ begin
  if public.read_maintenance_billing_page('47400000-0000-4000-8000-000000000010','',true,1,50)->'rows'->0->>'actor_name' is distinct from 'Ehemaliges Teammitglied' then raise exception 'departed actor must have a fixed name fallback'; end if;
end $$;
-- A member with only billing history may delete their eligible account.
insert into public.organization_members(organization_id,user_id,role) values ('47400000-0000-4000-8000-000000000010','47400000-0000-4000-8000-000000000004','buero');
do $$ declare
  org constant uuid := '47400000-0000-4000-8000-000000000010';
  job constant uuid := '47400000-0000-4000-8000-000000000040';
  standing uuid;
begin
  select id into standing from public.maintenance_billing_decisions d where d.organization_id=org and d.kind <> 'reversal'
    and not exists(select 1 from public.maintenance_billing_decisions r where r.reverses_id=d.id);
  perform public.reverse_maintenance_billing_decision(org,'47400000-0000-4000-8000-000000000001',job,gen_random_uuid(),standing,'Neue Entscheidung');
  standing := public.record_maintenance_billing_decision(org,'47400000-0000-4000-8000-000000000004',job,gen_random_uuid(),'nicht_abzurechnen',null,null,'Im Vertrag enthalten');
  perform pg_temp.refuse(format('update public.maintenance_billing_decisions set actor_id=null where id=%L',standing),'event_ledger_history_immutable');
  delete from public.organization_members where organization_id=org and user_id='47400000-0000-4000-8000-000000000004';
  delete from auth.users where id='47400000-0000-4000-8000-000000000004';
  if not exists(select 1 from public.maintenance_billing_decisions where id=standing and actor_id is null)
    or public.read_maintenance_billing_page(org,'',true,1,50)->'rows'->0->>'actor_name' is distinct from 'Ehemaliges Teammitglied'
  then raise exception 'eligible actor deletion must preserve billing history with the former-member fallback'; end if;
end $$;
select set_config('request.jwt.claim.sub','47400000-0000-4000-8000-000000000002',true);
set local role authenticated;
do $$ begin
  begin
    perform 1 from public.maintenance_billing_decisions;
  exception when insufficient_privilege then return;
  end;
  raise exception 'authenticated must have no direct ledger read';
end $$;
reset role;
-- Organization teardown may remove its own ledger, while direct deletion above was refused.
delete from public.organizations where id='47400000-0000-4000-8000-000000000010';
set constraints all immediate;
rollback;
