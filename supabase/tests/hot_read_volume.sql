-- Hot reads touch rows in proportion to the work they show, never to the organization's history
-- (docs/technical/performance.md, "Database work of a hot read").
--
-- Two organizations hold the same current work: active jobs, open projects, one week of visits and
-- time, pending approvals. The large one also holds a year of closed history and ten times the
-- customers. Each hot read runs in its app call shape as service_role, the role of the admin client
-- the readers use, for the small organization and right after for the large one. The transaction's
-- own statistics counters (pg_stat_get_xact_*) give the rows a read touched per table: heap rows
-- sequential scans read plus index entries index scans returned.
-- - The history may add touched rows only to a read that history_reads below names.
-- - A read of recorded time or by one key needs statistics that know both companies, so it has its own block
--   below. There the plans may differ, and a read may touch twice the small company's rows plus ten.
-- - enable_seqscan is off: a sequential scan means that no index serves the predicate. The Aufträge
--   list, the handover candidates, the Dokumente list and the clock's job picker turn it off themselves,
--   so they run with it on.
-- The comparison needs one plan for both organizations. Neither organization id is in the statistics, so
-- both get the same estimates, and the measured tables stay locked, so neither their statistics nor
-- their sizes, which the planner reads too, change between the two runs. The plan itself must not depend
-- on what earlier runs left in the statistics, so this file writes those of the tables whose reads
-- would follow them, and fails when a read searches a table with a history that it did not prepare.
-- Merge joins are off: one walks an index in key order and stops at a point among other organizations'
-- keys, so it touched a random number of rows. Every run takes fresh ids, so no dead index entry of an
-- earlier rolled-back run shares a measured key range, and each read runs once before its measured run.
begin;
-- Until the rollback, no other session writes these tables, no autovacuum or ANALYZE runs on them,
-- and a concurrent run of this file waits. Another worktree's writes to them wait about a second.
-- inventory_pagination.sql writes items before projects and jobs, so items come first here too: no deadlock.
lock table public.inventory_items, public.inventory_movements, public.job_material_use_events, public.job_material_lines, public.inventory_reservations,
  public.clients, public.client_contacts, public.client_sites, public.client_requests,
  public.projects, public.jobs, public.job_assignments, public.documents, public.document_links,
  public.personnel_documents, public.time_entries, public.planning_occurrences, public.account_deletion_requests,
  public.planning_occurrence_assignments, public.client_sites, public.installed_equipment,
  public.maintenance_plans, public.maintenance_plan_revision_equipment, public.maintenance_due_work,
  public.time_correction_request_sources, public.time_correction_applications, public.time_correction_application_spans, public.time_correction_requests,
  public.ai_organization_settings, public.ai_thread_items, public.ai_approvals, public.vacation_requests,
  public.sickness_reports, public.work_artifacts, public.work_artifact_defect_details,
  public.field_sync_refusals, public.job_visit_reports, public.order_extras, public.work_artifact_revisions,
  app_private.open_defects, app_private.open_visit_reviews, public.time_sessions, public.time_segments in share row exclusive mode;
create temp table hot_ids as select gen_random_uuid() run, gen_random_uuid() owner,
  gen_random_uuid() large_org, gen_random_uuid() small_org, gen_random_uuid() large_worker, gen_random_uuid() small_worker;
grant select on hot_ids to service_role;
-- Organization 1 is the large one, organization 2 the small one; each has its own worker.
create function pg_temp.org(p_organization integer) returns uuid language sql stable as $$
  select case p_organization when 1 then large_org else small_org end from hot_ids $$;
create function pg_temp.worker(p_organization integer) returns uuid language sql stable as $$
  select case p_organization when 1 then large_worker else small_worker end from hot_ids $$;
-- A deterministic id per kind and number within this run.
create function pg_temp.id(p_kind text, p_organization integer, p_number integer) returns uuid language sql stable as $$
  select md5(run::text||p_kind||p_organization||'-'||p_number)::uuid from hot_ids $$;
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select id,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','hot-read-'||id||'@example.test','',now(),'{}',
  '{"first_name":"Hot","last_name":"Read"}',now(),now()
from hot_ids, unnest(array[owner, large_worker, small_worker]) id;
grant execute on all functions in schema pg_temp to service_role;
set local role service_role;
insert into public.organizations(id,name,admin_id,unique_code)
select pg_temp.org(o),'Hot read '||o,owner,upper(substr(md5(run::text||o),1,8)) from hot_ids, generate_series(1,2) o;
insert into public.organization_members(organization_id,user_id,role)
select pg_temp.org(o),pg_temp.worker(o),'employee' from generate_series(1,2) o;
reset role;

-- The current work exists in both organizations; the closed history (o=1 only) in the large one.
create function pg_temp.seed() returns void language sql as $$
  insert into public.clients(id,organization_id,name,customer_number,phone,email,address)
  select pg_temp.id('client',o,c),pg_temp.org(o),'Kunde '||c,'HK'||c,'030 '||(100000+c),
    'kunde'||c||'@example.test','Weg '||c||', 12345 Musterstadt'
  from generate_series(1,2) o, generate_series(1,1000) c where (o=1 or c<=100);
  -- Projects 1 and 2 are open; the history's projects were handed over.
  insert into public.projects(id,organization_id,name,project_number,created_by,execution_state_override)
  select pg_temp.id('project',o,p),pg_temp.org(o),'Projekt '||p,'HP'||o||'-'||p,owner,
    case when p>2 then 'handed_over'::public.work_execution_state end
  from hot_ids, generate_series(1,2) o, generate_series(1,100) p where (o=1 or p<=2);
  -- Jobs 1 to 200 belong to the first 20 projects, ten each; jobs above 1900 are active, the others finished.
  insert into public.jobs(id,organization_id,title,job_number,created_by,client_id,project_id,status,execution_state,execution_version,created_at)
  select pg_temp.id('job',o,j),pg_temp.org(o),'Auftrag '||j,'HJ'||o||'-'||j,owner,pg_temp.id('client',o,j%100+1),
    case when j<=200 then pg_temp.id('project',o,(j-1)/10+1) end,
    case when j>1900 then 'nicht_bearbeitet'::public.job_status else 'fertig' end,
    case when j>1900 then 'not_started'::public.work_execution_state when j=1 then 'execution_complete' else 'handed_over' end,2,
    '2025-11-01T08:00:00Z'::timestamptz+j*interval '4 hours'
  from hot_ids, generate_series(1,2) o, generate_series(1,2000) j where (o=1 or j<=20 or j>1900);
  insert into public.job_assignments(organization_id,job_id,user_id,assigned_by)
  select pg_temp.org(o),pg_temp.id('job',o,j),pg_temp.worker(o),owner
  from hot_ids, generate_series(1,2) o, generate_series(10,2000,10) j where (o=1 or j<=20 or j>1900);
  -- A handed-over project with one job of the owner; the large organization's history adds 100 jobs of nobody.
  insert into public.projects(id,organization_id,name,project_number,created_by,execution_state_override)
  select pg_temp.id('own-project',o,1),pg_temp.org(o),'Altbau','HO'||o,owner,'handed_over' from hot_ids, generate_series(1,2) o;
  insert into public.jobs(id,organization_id,title,job_number,created_by,project_id,status,execution_state)
  select pg_temp.id('own-project-job',o,j),pg_temp.org(o),'Altbau '||j,'HA'||o||'-'||j,owner,pg_temp.id('own-project',o,1),'fertig','handed_over'
  from hot_ids, generate_series(1,2) o, generate_series(0,100) j where (o=1 or j=0);
  insert into public.job_assignments(organization_id,job_id,user_id,assigned_by)
  select pg_temp.org(o),pg_temp.id('own-project-job',o,0),owner,owner from hot_ids, generate_series(1,2) o;
  insert into public.documents(organization_id,storage_path,original_file_name,display_name,size_bytes,uploaded_by)
  select pg_temp.org(o),pg_temp.org(o)||'/hot-read/'||d,'datei.pdf','Datei '||lpad(d::text,4,'0'),1,owner
  from hot_ids, generate_series(1,2) o, generate_series(1,1000) d where (o=1 or d<=50);
  -- One folder with 20 documents of a customer in both; the library around it, linked as well, is the history.
  insert into public.document_folders(id,organization_id,name,created_by)
  select pg_temp.id('folder',o,1),pg_temp.org(o),'Ordner',owner from hot_ids, generate_series(1,2) o;
  insert into public.documents(organization_id,folder_id,storage_path,original_file_name,display_name,size_bytes,uploaded_by)
  select pg_temp.org(o),pg_temp.id('folder',o,1),pg_temp.org(o)||'/hot-read/folder/'||d,'datei.pdf','Datei '||lpad(d::text,4,'0'),1,owner
  from hot_ids, generate_series(1,2) o, generate_series(1,20) d;
  -- Five documents in the trash of both.
  insert into public.documents(organization_id,storage_path,original_file_name,display_name,size_bytes,uploaded_by,deleted_at)
  select pg_temp.org(o),pg_temp.org(o)||'/hot-read/trash/'||d,'datei.pdf','Datei '||d,1,owner,now()
  from hot_ids, generate_series(1,2) o, generate_series(1,5) d;
  -- 100 documents of the large library are protected personnel documents.
  insert into public.personnel_documents(organization_id,employee_record_id,document_id,document_type,access_class)
  select document.organization_id,record.id,document.id,'contract','personnel_standard'
  from public.documents document join public.employee_records record on record.organization_id=document.organization_id and record.user_id=pg_temp.worker(1)
  where document.organization_id=pg_temp.org(1) and document.folder_id is null and document.deleted_at is null and document.display_name>'Datei 0900';
  insert into public.document_links(organization_id,document_id,client_id,created_by)
  select document.organization_id,document.id,pg_temp.id('client',o,1),owner
  from hot_ids, generate_series(1,2) o, public.ordinary_documents document
  where document.organization_id=pg_temp.org(o) and document.deleted_at is null;
  -- A year of the worker's approved days from 2025-11-02 (days 337 to 343 are the measured week,
  -- 2026-10-05 to 2026-10-11), and four entries waiting for approval.
  insert into public.time_entries(id,organization_id,user_id,entry_type,timestamp,status,is_manual)
  select case when kind='clock_in' then pg_temp.id('correction',o,d) else gen_random_uuid() end,pg_temp.org(o),pg_temp.worker(o),kind,
    '2025-11-02T07:00:00Z'::timestamptz+d*interval '1 day'+case kind when 'clock_in' then interval '0' else interval '8 hours' end,'approved',true
  from generate_series(1,2) o, generate_series(0,364) d, unnest(array['clock_in','clock_out']) kind
  where extract(isodow from '2025-11-02'::date+d)<6 and (o=1 or d between 337 and 343);
  insert into public.time_entries(organization_id,user_id,entry_type,timestamp,status,is_manual)
  select pg_temp.org(o),pg_temp.worker(o),kind,
    '2026-11-01T07:00:00Z'::timestamptz+d*interval '1 day'+case kind when 'clock_in' then interval '0' else interval '4 hours' end,'pending',true
  from generate_series(1,2) o, generate_series(0,1) d, unnest(array['clock_in','clock_out']) kind;
  -- Four visits a day over the same year, the first of each day for the worker.
  insert into public.planning_occurrences(id,organization_id,entry_kind,time_kind,internal_type,title,start_at,end_at)
  select pg_temp.id('visit',o,d*4+s),pg_temp.org(o),'internal','timed','other','Einsatz',
    '2025-11-02T06:00:00Z'::timestamptz+d*interval '1 day'+s*interval '2 hours',
    '2025-11-02T06:00:00Z'::timestamptz+d*interval '1 day'+(s+1)*interval '2 hours'
  from generate_series(1,2) o, generate_series(0,364) d, generate_series(0,3) s where (o=1 or d between 337 and 343);
  insert into public.planning_occurrence_assignments(organization_id,occurrence_id,employee_record_id)
  select record.organization_id,pg_temp.id('visit',o,d*4),record.id
  from generate_series(1,2) o join public.employee_records record on record.organization_id=pg_temp.org(o) and record.user_id=pg_temp.worker(o),
    generate_series(0,364) d where (o=1 or d between 337 and 343);
$$;

-- One maintenance plan per organization with the same open due work: ten items from five days
-- ago and twenty beyond the Aufgaben window. The large one also holds three years of completed
-- visits. Maintenance rows are written only through their functions; the seed bypasses their
-- write guards, so it runs as the owner in replica mode and sets every reference itself.
create function pg_temp.seed_maintenance() returns void language sql as $$
  insert into public.clients(id,organization_id,name)
  select pg_temp.id('maintenance-client',o,1),pg_temp.org(o),'Wartungskunde' from generate_series(1,2) o;
  insert into public.client_sites(id,organization_id,client_id,name,is_primary,created_by)
  select pg_temp.id('site',o,1),pg_temp.org(o),pg_temp.id('maintenance-client',o,1),'Heizzentrale',true,owner
  from hot_ids, generate_series(1,2) o;
  insert into public.installed_equipment(id,organization_id,client_id,site_id,equipment_number,name,category,state,created_by,updated_by)
  select pg_temp.id('equipment',o,1),pg_temp.org(o),pg_temp.id('maintenance-client',o,1),pg_temp.id('site',o,1),
    'HE'||o,'Gasbrennwertkessel','heat_generation','active',owner,owner
  from hot_ids, generate_series(1,2) o;
  insert into public.work_templates(id,organization_id,target_type)
  select pg_temp.id('template',o,1),pg_temp.org(o),'job' from generate_series(1,2) o;
  insert into public.work_template_versions(id,organization_id,template_id,version_number,name)
  select pg_temp.id('template-version',o,1),pg_temp.org(o),pg_temp.id('template',o,1),1,'Wartung' from generate_series(1,2) o;
  insert into public.maintenance_plans(id,organization_id,plan_number,client_id,site_id,status,current_revision_id,created_by,updated_by)
  select pg_temp.id('plan',o,1),pg_temp.org(o),'HW'||o,pg_temp.id('maintenance-client',o,1),pg_temp.id('site',o,1),'active',
    pg_temp.id('revision',o,1),owner,owner
  from hot_ids, generate_series(1,2) o;
  insert into public.maintenance_plan_revisions(id,organization_id,maintenance_plan_id,revision_number,template_version_id,
    effective_from_date,first_due_date,interval_months,planned_duration_minutes,next_due_basis,reason,created_by)
  select pg_temp.id('revision',o,1),pg_temp.org(o),pg_temp.id('plan',o,1),1,pg_temp.id('template-version',o,1),
    '2023-01-01','2023-01-01',1,60,'planned_due_date','Erstanlage',owner
  from hot_ids, generate_series(1,2) o;
  insert into public.maintenance_plan_revision_equipment(organization_id,maintenance_plan_revision_id,equipment_id,created_by)
  select pg_temp.org(o),pg_temp.id('revision',o,1),pg_temp.id('equipment',o,1),owner from hot_ids, generate_series(1,2) o;
  insert into public.maintenance_due_work(id,organization_id,maintenance_plan_id,maintenance_plan_revision_id,original_due_date,
    due_date,window_start_date,window_end_date,status,scope_outcome,completed_on,created_by,updated_by)
  select pg_temp.id('due',o,d),pg_temp.org(o),pg_temp.id('plan',o,1),pg_temp.id('revision',o,1),day,day,day-7,day+7,
    case when d<0 then 'completed' else 'open' end::public.maintenance_due_status,
    case when d<0 then 'complete'::public.maintenance_scope_outcome end, case when d<0 then day end, owner, owner
  from hot_ids, generate_series(1,2) o, generate_series(-1095,29) d,
    lateral (select (now() at time zone 'Europe/Berlin')::date + case when d<0 then d-6 when d<10 then d-5 else d+20 end as day) due_day
  where (o=1 or d>=0);
$$;
-- Approved corrections, each moving one of the worker's days by half an hour: the measured week's
-- in both organizations, and one for every working day of the year before in the large one. They
-- bypass the approval's guards as the maintenance rows do, so the seed writes each application's
-- spans as its insert trigger would (app_private.time_correction_snapshot_spans).
create function pg_temp.seed_corrections() returns void language plpgsql as $$ begin
  create temp table hot_corrections on commit drop as
  select pg_temp.id('correction',o,d) id, pg_temp.org(o) organization_id, record.id record_id, pg_temp.worker(o) worker,
    md5(pg_temp.id('correction',o,d)::text)||md5(pg_temp.org(o)::text) fingerprint,
    jsonb_build_object('schemaVersion',1,'facts',jsonb_build_array(
      jsonb_build_object('factId','in','employeeRecordId',record.id,'userId',pg_temp.worker(o),'entryType','clock_in',
        'timestamp','2025-11-02T07:00:00Z'::timestamptz+d*interval '1 day'+shift,'jobId',case when d=339 then pg_temp.id('job',o,2000) end,'activityKind','work','isManual',true),
      jsonb_build_object('factId','out','employeeRecordId',record.id,'userId',pg_temp.worker(o),'entryType','clock_out',
        'timestamp','2025-11-02T15:00:00Z'::timestamptz+d*interval '1 day','jobId',case when d=339 then pg_temp.id('job',o,2000) end,'activityKind','work','isManual',true))) snapshot,
    shift
  from generate_series(1,2) o, generate_series(0,364) d, (values (interval '0'), (interval '30 minutes')) shifts(shift),
    lateral (select id from public.employee_records where organization_id=pg_temp.org(o) and user_id=pg_temp.worker(o)) record
  where extract(isodow from '2025-11-02'::date+d)<6 and (o=1 or d between 337 and 343);
  insert into public.time_correction_requests(id,organization_id,subject_employee_record_id,subject_user_id,requested_by,kind,
    status,source_scope_key,reviewed_by,reviewed_at)
  select id,organization_id,record_id,worker,worker,'edit','approved',fingerprint,owner,now()
  from hot_ids, hot_corrections where shift = interval '0';
  insert into public.time_correction_request_revisions(request_id,organization_id,revision,reason,source_fingerprint,
    before_snapshot,proposed_snapshot,created_by)
  select before.id,before.organization_id,1,'Arbeitsbeginn',before.fingerprint,before.snapshot,after.snapshot,before.worker
  from hot_corrections before join hot_corrections after on after.id=before.id and after.shift > before.shift
  where before.shift = interval '0';
  insert into public.time_correction_request_sources(organization_id,request_id,revision,ordinal,source_kind,time_entry_id,source_version)
  select organization_id,id,1,0,'legacy_entry',id,'1' from hot_corrections where shift = interval '0';
  insert into public.time_correction_applications(organization_id,request_id,revision,applied_by,operation_id,source_fingerprint,
    before_snapshot,applied_snapshot,responsibility_snapshot)
  select before.organization_id,before.id,1,owner,gen_random_uuid(),before.fingerprint,before.snapshot,after.snapshot,'{}'
  from hot_ids, hot_corrections before join hot_corrections after on after.id=before.id and after.shift > before.shift
  where before.shift = interval '0';
  insert into public.time_correction_application_spans(application_id,organization_id,snapshot,user_id,span)
  select application.id,application.organization_id,spans.snapshot,spans.user_id,spans.span
  from public.time_correction_applications application
  cross join lateral app_private.time_correction_snapshot_spans(application.before_snapshot,application.applied_snapshot) spans
  where application.organization_id in (select large_org from hot_ids union all select small_org from hot_ids);
end $$;
-- WerkFlow KI is on in both; each worker has one card that waits. The history's cards expired
-- unanswered or were decided. The entry that waits is stored last: a walk through its thread stops there,
-- and would look like one row if it came first.
create function pg_temp.seed_ki() returns void language sql as $$
  insert into public.ai_organization_settings(organization_id,enabled) select pg_temp.org(o),true from generate_series(1,2) o;
  insert into public.ai_threads(id,organization_id,user_id) select pg_temp.id('thread',o,1),pg_temp.org(o),pg_temp.worker(o)
  from generate_series(1,2) o;
  insert into public.ai_thread_items(organization_id,thread_id,sequence,kind,status,idempotency_key,body)
  select pg_temp.org(o),pg_temp.id('thread',o,1),c,'tool_call','complete','hot:tool:'||c,'{"approval":{"title":"Neue Anfrage"}}'
  from generate_series(1,2) o, generate_series(1,1000) c where (o=1 or c=1) order by c desc;
  insert into public.ai_approvals(organization_id,thread_id,user_id,item_key,tool_call_id,tool_name,arguments,arguments_hash,
    status,created_at,expires_at,decided_at)
  select pg_temp.org(o),pg_temp.id('thread',o,1),pg_temp.worker(o),'hot:tool:'||c,'call-'||c,'anfrage_anlegen','{}',
    md5(c::text)||md5(c::text),case when c%2=0 then 'executed' else 'pending' end::public.ai_approval_status,
    now()-(c-1)*interval '1 day',now()-(c-1)*interval '1 day'+interval '1 day',case when c%2=0 then now() end
  from generate_series(1,2) o, generate_series(1,1000) c where (o=1 or c=1);
$$;
-- What waits in Aufgaben for the worker and the office: a vacation decision and a sickness report of last week,
-- an Arbeitsnachweis to review and a defect that is due (number 0), the worker's account deletion request, and a
-- clocked time the server refused, which looks for the correction the worker filed since. The history's were settled.
-- The history's vacations were taken or rejected, and the rest was reported, approved and resolved long ago. The
-- worker's own dispatches have none: their read grows with that person's past, which attention_pending_sets.sql
-- pins to the row.
create function pg_temp.seed_attention() returns void language sql as $$
  insert into public.vacation_requests(organization_id,employee_record_id,requested_by,start_date,end_date,status,decided_by,decided_at)
  select record.organization_id,record.id,record.user_id,current_date-200-n,current_date-200-n,
    case when n%2=0 then 'rejected' else 'approved' end,owner,
    now()-case when n=0 then interval '2 days' else interval '200 days' end
  from hot_ids, generate_series(1,2) o join public.employee_records record on record.organization_id=pg_temp.org(o) and record.user_id=pg_temp.worker(o),
    generate_series(0,300) n where (o=1 or n=0);
  insert into public.sickness_reports(organization_id,employee_record_id,start_date,end_date,status,reported_by,updated_at)
  select record.organization_id,record.id,current_date-600-n,current_date-600-n,'reported',record.user_id,
    now()-case when n=0 then interval '1 day' else interval '200 days' end
  from generate_series(1,2) o join public.employee_records record on record.organization_id=pg_temp.org(o) and record.user_id=pg_temp.worker(o),
    generate_series(0,300) n where (o=1 or n=0);
  insert into public.work_artifacts(id,organization_id,job_id,kind,status,current_revision_id,created_by)
  select pg_temp.id('artifact',o,n),pg_temp.org(o),pg_temp.id('job',o,2000),'defect',
    case when n=0 then 'submitted' else 'approved' end::public.work_artifact_status,pg_temp.id('evidence',o,n),pg_temp.worker(o)
  from generate_series(1,2) o, generate_series(0,300) n where (o=1 or n=0);
  insert into public.work_artifact_defect_details(revision_id,organization_id,description,severity,location,due_date,state,resolution_summary)
  select pg_temp.id('evidence',o,n),pg_temp.org(o),'Tropft','high','Bad',current_date-1-n,
    case when n=0 then 'open' else 'resolved' end::public.work_artifact_defect_state,case when n>0 then 'Abgedichtet' end
  from generate_series(1,2) o, generate_series(0,300) n where (o=1 or n=0);
  insert into public.account_deletion_requests(organization_id,user_id) select pg_temp.org(o),pg_temp.worker(o) from generate_series(1,2) o;
  insert into public.field_sync_refusals(organization_id,operation_id,user_id,kind,outcome,code,fingerprint,captured_at,sent_at,received_at,settled_at,settled_by_kind)
  select pg_temp.org(o),pg_temp.id('operation',o,n),pg_temp.worker(o),'time.transition','conflict','correction_required',repeat('a',64),
    now()-n*interval '1 hour',now(),now()-n*interval '1 hour',case when n>0 then now() end,case when n>0 then 'office' end
  from generate_series(1,2) o, generate_series(0,300) n where (o=1 or n=0);
$$;
-- One of each still waits, alongside five years of superseded defects,
-- priced changes and visit reports settled by a later execution version.
-- As for the other history, seed without the domain write guards.
create function pg_temp.seed_reviews() returns void language sql security definer
  set search_path = '' as $$
  set local session_replication_role = replica;
  insert into public.work_artifact_revisions(id,organization_id,artifact_id,revision_number,kind,visibility,captured_at,title,created_by)
  select pg_temp.id('former',1,n),pg_temp.org(1),pg_temp.id('artifact',1,0),1801-n,'defect','internal_only',
    now()-n*interval '1 day','Tropft',pg_temp.worker(1)
  from generate_series(1,1800) n;
  insert into public.work_artifact_defect_details(revision_id,organization_id,description,severity,location,due_date,state)
  select pg_temp.id('former',1,n),pg_temp.org(1),'Tropft','high','Bad',current_date-n,'open'
  from generate_series(1,1800) n;
  insert into public.job_visit_reports(organization_id,job_id,operation_id,outcome,not_possible_reason,
    reported_by,captured_at,created_at,execution_version,maintenance_visit)
  select pg_temp.org(o),job.id,pg_temp.id('review',o,n),'not_possible','no_access',
    pg_temp.worker(o),now()-n*interval '1 day',now()-n*interval '1 day',
    job.execution_version-case when n=0 then 0 else 1 end,false
  from generate_series(1,2) o, generate_series(0,1800) n, public.jobs job
  where (o=1 or n=0) and job.id=pg_temp.id('job',o,case when n=0 then 2000 else n+20 end);
  insert into public.work_artifact_revisions(id,organization_id,artifact_id,revision_number,kind,visibility,captured_at,title,created_by)
  select pg_temp.id('change',o,n),pg_temp.org(o),pg_temp.id('extra',o,n),1,'change_work','internal_only',
    now()-n*interval '1 day','Heizung',pg_temp.worker(o)
  from generate_series(1,2) o, generate_series(0,1800) n where o=1 or n=0;
  insert into public.order_extras(organization_id,work_artifact_id,job_id,evidence_revision_id,price_status,amount_cents)
  select pg_temp.org(o),pg_temp.id('extra',o,n),pg_temp.id('job',o,2000),pg_temp.id('change',o,n),
    case when n=0 then 'unpriced' else 'priced' end::public.order_extra_price_status,case when n>0 then 100 end
  from generate_series(1,2) o, generate_series(0,1800) n where o=1 or n=0;
  set local session_replication_role = origin;
$$;

-- The worker's visits of jobs. Every open job has one that is over and one still to come, in both; the
-- history's finished jobs had one each. None lies in the measured week.
create function pg_temp.seed_job_visits() returns void language sql as $$
  insert into public.planning_occurrences(id,organization_id,job_id,entry_kind,time_kind,start_at,end_at)
  select pg_temp.id('job-visit',o,j*2+later),pg_temp.org(o),pg_temp.id('job',o,j),'job_visit','timed',day,day+interval '2 hours'
  from generate_series(1,2) o, generate_series(21,2000) j, generate_series(0,1) later,
    lateral (select case when later=1 then '2037-12-07T06:00:00Z' else '2024-01-01T06:00:00Z' end::timestamptz+j*interval '1 hour' as day) visit
  where j>1900 or (o=1 and later=0);
  insert into public.planning_occurrence_assignments(organization_id,occurrence_id,employee_record_id)
  select record.organization_id,pg_temp.id('job-visit',o,j*2+later),record.id
  from generate_series(1,2) o join public.employee_records record on record.organization_id=pg_temp.org(o) and record.user_id=pg_temp.worker(o),
    generate_series(21,2000) j, generate_series(0,1) later where j>1900 or (o=1 and later=0);
$$;
set local session_replication_role = replica;
-- Statistics from a young company, before the seed arrives: one project, ten jobs with three workers
-- each and one customer. A worker looks as selective as a job, and the organization as selective as a
-- customer, so a planner that is offered both indexes walks a worker's past or every customer, once per
-- job. Every job looks like the project's, so it scans the whole table for each project.
insert into public.job_assignments(organization_id,job_id,user_id,assigned_by)
select run,pg_temp.id('young-job',3,j),pg_temp.id('young-worker',j,k),owner from hot_ids, generate_series(1,10) j, generate_series(1,3) k;
insert into public.clients(organization_id,name) select run,'Kunde' from hot_ids;
insert into public.projects(id,organization_id,name,project_number,created_by) select pg_temp.id('young-project',3,1),run,'Projekt','HP3',owner from hot_ids;
insert into public.jobs(id,organization_id,title,job_number,created_by,project_id,status,execution_state)
select pg_temp.id('young-job',3,j),run,'Auftrag','HJ3-'||j,owner,pg_temp.id('young-project',3,1),'fertig','handed_over' from hot_ids, generate_series(1,10) j;
-- One document with one link: the organization looks as selective as the document, so a planner that is
-- offered both indexes may walk every link of the organization once per document.
insert into public.documents(id,organization_id,storage_path,original_file_name,display_name,size_bytes,uploaded_by)
select pg_temp.id('young-document',3,1),run,run||'/hot-read','datei.pdf','Datei',1,owner from hot_ids;
insert into public.document_links(organization_id,document_id,job_id,created_by)
select run,pg_temp.id('young-document',3,1),pg_temp.id('young-job',3,1),owner from hot_ids;
-- Its trash holds 300 more, so a read that walks every organization's trash shows.
insert into public.documents(organization_id,storage_path,original_file_name,display_name,size_bytes,uploaded_by,deleted_at)
select run,run||'/hot-read/trash/'||d,'datei.pdf','Datei '||d,1,owner,now() from hot_ids, generate_series(1,300) d;
-- Time entries take their statistics from 500 companies. Statistics that know one company, as an
-- earlier test world leaves them on a shared database, expect no row of any other, and every index that
-- leads with the organization looks cheap: the planner may walk a company's whole past to find a week
-- or the pending entries. ANALYZE lists up to 100 companies by name and estimates one it did not list,
-- as both measured ones, from the average of the companies left over. So there must be well over 100,
-- enough to outweigh companies with a single entry that the database may already hold.
insert into public.time_entries(organization_id,user_id,entry_type,timestamp,status,is_manual)
select pg_temp.id('young-company',c,0),pg_temp.id('young-clerk',c,0),'clock_in','2025-11-02T07:00:00Z'::timestamptz+(n*36+c%36)*interval '1 day',
  case when n<=2 then 'pending' else 'approved' end::public.time_entry_status,true from generate_series(1,500) c, generate_series(1,10) n;
-- Every other measured table as well, one row that waits and nine of the past per thread, plan, job and person.
-- Statistics that know one row of each make those as selective as the waiting row itself, and the planner may
-- walk the whole past of a thread or a plan to find it (werk-flow/werkflow-planning#1273).
create temp table young on commit drop as
select pg_temp.id('young-company',c,0) company, pg_temp.id('young-clerk',c,0) person, pg_temp.id('young-thread',c,0) thread,
  pg_temp.id('young-plan',c,0) plan, pg_temp.id('young-row',c,n) id, n, n=1 waits, current_date-n*30 as day, now()-n*interval '30 days' as at
from generate_series(1,500) c, generate_series(1,10) n;
insert into public.ai_thread_items(organization_id,thread_id,sequence,kind,status,idempotency_key,body)
select company,thread,n,'tool_call','complete','hot:tool:'||n,'{}' from young;
insert into public.ai_approvals(organization_id,thread_id,user_id,item_key,tool_call_id,tool_name,arguments,arguments_hash,
  status,created_at,expires_at,decided_at)
select company,thread,person,'hot:tool:'||n,'call-'||n,'anfrage_anlegen','{}',md5(n::text)||md5(n::text),
  case when waits then 'pending' else 'executed' end::public.ai_approval_status,at,at+interval '1 day',case when not waits then at end from young;
-- Each young company has one plan. With statistics for an empty table the office read can
-- walk both measured plans for every due visit, stopping at whichever id comes first.
-- With many distinct postal codes the generic plan expects few sites per code.
insert into public.client_sites(id,organization_id,client_id,name,postal_code,is_primary,created_by)
select id,company,company,'Heizzentrale',(20000+row_number() over ())::text,true,person from young where waits;
insert into public.installed_equipment(id,organization_id,client_id,site_id,equipment_number,name,category,state,created_by,updated_by)
select id,company,company,id,'HE1','Gasbrennwertkessel','heat_generation','active',person,person from young where waits;
insert into public.maintenance_plans(id,organization_id,plan_number,client_id,site_id,status,current_revision_id,created_by,updated_by)
select plan,company,'HW1',company,id,'active',plan,person,person from young where waits;
insert into public.maintenance_plan_revision_equipment(organization_id,maintenance_plan_revision_id,equipment_id,created_by)
select company,plan,id,person from young where waits;
insert into public.maintenance_due_work(id,organization_id,maintenance_plan_id,maintenance_plan_revision_id,original_due_date,
  due_date,window_start_date,window_end_date,status,scope_outcome,completed_on,created_by,updated_by)
select id,company,plan,plan,day,day,day-7,day+7,case when waits then 'open' else 'completed' end::public.maintenance_due_status,
  case when not waits then 'complete'::public.maintenance_scope_outcome end,case when not waits then day end,person,person from young;
insert into public.vacation_requests(organization_id,employee_record_id,start_date,end_date,status,decided_at)
select company,person,day,day,case when waits then 'pending' else 'approved' end,case when not waits then at end from young;
insert into public.sickness_reports(organization_id,employee_record_id,start_date,end_date,updated_at) select company,person,day,day,at from young;
insert into public.work_artifacts(id,organization_id,job_id,kind,status,current_revision_id,created_by)
select id,company,plan,'defect',case when waits then 'submitted' else 'approved' end::public.work_artifact_status,id,person from young;
insert into public.work_artifact_defect_details(revision_id,organization_id,description,severity,location,due_date,state,resolution_summary)
select id,company,'Tropft','high','Bad',day,case when waits then 'open' else 'resolved' end::public.work_artifact_defect_state,
  case when not waits then 'Abgedichtet' end from young;
insert into public.order_extras(organization_id,work_artifact_id,job_id,evidence_revision_id,price_status,amount_cents)
select company,id,plan,id,case when waits then 'unpriced' else 'priced' end::public.order_extra_price_status,
  case when not waits then 100 end from young;
insert into public.work_artifact_revisions(id,organization_id,artifact_id,revision_number,kind,visibility,captured_at,title,created_by)
select id,company,id,1,'change_work','internal_only',at,'Heizung',person from young;
insert into public.job_visit_reports(id,organization_id,job_id,operation_id,outcome,not_possible_reason,reported_by,captured_at,created_at,
  execution_version,maintenance_visit)
select id,company,plan,id,case when waits then 'not_possible' else 'done' end,case when waits then 'no_access' end,person,at,at,0,false from young;
insert into public.time_correction_requests(id,organization_id,subject_employee_record_id,subject_user_id,requested_by,kind,status,source_scope_key,
  reviewed_by,reviewed_at,created_at)
select id,company,person,person,person,'edit',case when waits then 'submitted' else 'approved' end::public.time_correction_status,
  md5(id::text)||md5(id::text),case when not waits then person end,case when not waits then at end,at from young;
insert into public.time_correction_request_sources(organization_id,request_id,revision,ordinal,source_kind,time_entry_id,source_version)
select company,id,1,0,'legacy_entry',id,'1' from young;
insert into public.time_correction_applications(id,organization_id,request_id,revision,applied_by,operation_id,source_fingerprint,
  before_snapshot,applied_snapshot,responsibility_snapshot)
select id,company,id,1,person,id,md5(n::text)||md5(n::text),'{}','{}','{}' from young;
insert into public.time_correction_application_spans(application_id,organization_id,snapshot,user_id,span)
select id,company,'after',person,tstzrange(at,at+interval '8 hours') from young;
insert into public.personnel_documents(organization_id,employee_record_id,document_id,document_type,access_class)
select company,person,id,'contract','personnel_standard' from young;
insert into public.field_sync_refusals(organization_id,operation_id,user_id,kind,outcome,code,fingerprint,captured_at,sent_at,received_at,settled_at,settled_by_kind)
select company,id,person,'time.transition','conflict','correction_required',repeat('a',64),at,at,at,case when not waits then at end,
  case when not waits then 'office' end from young;
-- An account deletion request has no past: it goes when it is settled.
insert into public.account_deletion_requests(organization_id,user_id) select company,person from young where waits;
-- One visit of one person: a company and a person look as selective as a week, so a planner that is
-- offered an index of either walks its whole past.
create function pg_temp.seed_young_visits(p_from integer, p_to integer, p_start timestamptz) returns void language sql as $$
  insert into public.planning_occurrences(id,organization_id,entry_kind,time_kind,internal_type,title,start_at,end_at)
  select pg_temp.id('young-visit',3,v),run,'internal','timed','other','Einsatz',p_start+v*interval '20 minutes',
    p_start+v*interval '20 minutes'+interval '2 hours' from hot_ids, generate_series(p_from,p_to) v;
  insert into public.planning_occurrence_assignments(organization_id,occurrence_id,employee_record_id)
  select run,pg_temp.id('young-visit',3,v),pg_temp.id('young-worker',1,1) from hot_ids, generate_series(p_from,p_to) v;
$$;
select pg_temp.seed_young_visits(1,1,'2020-01-01T06:00:00Z');
-- Both ledgers have a batch at the same instant, so even the tie-break has to stop at the page.
insert into public.inventory_items(id,organization_id,name,item_type,unit)
select pg_temp.id('item',o,i),pg_temp.org(o),'Artikel '||i,'material','piece' from generate_series(1,2) o, generate_series(1,200) i;
-- Give each run its own key range, with fixed even stock ids and odd use ids inside it.
-- One owner books for both companies. In descending company order the heap follows the actor
-- index more closely than the company indexes, tempting a scan across both companies.
insert into public.inventory_movements(id,organization_id,item_id,location_id,movement_type,quantity_delta,quantity_before,quantity_after,actor_id)
select overlay(pg_temp.org(o)::text placing lpad((2*n)::text,4,'0') from 33)::uuid,
  pg_temp.org(o),pg_temp.id('item',o,1+n%200),pg_temp.id('location',o,1),'stock_in',1,n-1,n,owner
from hot_ids, generate_series(1,2) o, generate_series(1,600) n where o=1 or n<=60 order by pg_temp.org(o) desc;
insert into public.job_material_use_events(id,organization_id,job_id,job_material_line_id,item_id,unit,quantity,actor_id)
select overlay(pg_temp.org(o)::text placing lpad((2*n+1)::text,4,'0') from 33)::uuid,
  pg_temp.org(o),pg_temp.id('job',o,1),pg_temp.id('line',o,n),pg_temp.id('item',o,1+n%200),'piece',1,owner
from hot_ids, generate_series(1,2) o, generate_series(1,600) n where o=1 or n<=60 order by pg_temp.org(o) desc;
analyze public.inventory_items;
analyze public.inventory_movements;
analyze public.job_material_use_events;
set constraints public.refresh_visit_reviews immediate;
analyze public.time_entries;
analyze public.planning_occurrences;
analyze public.planning_occurrence_assignments;
analyze public.projects;
analyze public.jobs;
analyze public.job_assignments;
analyze public.clients;
analyze public.documents;
analyze public.document_links;
analyze public.ai_thread_items;
analyze public.ai_approvals;
analyze public.client_sites;
analyze public.installed_equipment;
analyze public.maintenance_plans;
analyze public.maintenance_plan_revision_equipment;
analyze public.maintenance_due_work;
analyze public.vacation_requests;
analyze public.sickness_reports;
analyze public.work_artifacts;
analyze public.work_artifact_defect_details;
analyze public.job_visit_reports;
analyze public.order_extras;
analyze public.work_artifact_revisions;
analyze app_private.open_defects;
analyze app_private.open_visit_reviews;
analyze public.time_correction_request_sources;
analyze public.time_correction_requests;
analyze public.time_correction_applications;
analyze public.time_correction_application_spans;
analyze public.personnel_documents;
analyze public.account_deletion_requests;
analyze public.field_sync_refusals;
-- 40 more in the measured week after the statistics, so a read that forgets the organization shows.
select pg_temp.seed_young_visits(2,41,'2026-10-05T06:00:00Z');
select pg_temp.seed_ki();
select pg_temp.seed_maintenance();
select pg_temp.seed_corrections();
select pg_temp.seed_attention();
select pg_temp.seed_job_visits();
set local session_replication_role = origin;

-- Per measured table: sequential scans, scans of its indexes, and rows touched so far in this transaction.
create function pg_temp.table_reads() returns table(relid oid, rel text, seq_scans bigint, index_scans bigint, touched bigint) language sql as $$
  select c.oid, c.relname::text, pg_stat_get_xact_numscans(c.oid),
    coalesce((select sum(pg_stat_get_xact_numscans(i.indexrelid)) from pg_index i where i.indrelid = c.oid), 0)::bigint,
    pg_stat_get_xact_tuples_returned(c.oid)
      + coalesce((select sum(pg_stat_get_xact_tuples_returned(i.indexrelid)) from pg_index i where i.indrelid = c.oid), 0)::bigint
  from pg_class c where c.relkind = 'r' and (c.relnamespace = 'public'::regnamespace
    or c.oid in ('app_private.open_defects'::regclass, 'app_private.open_visit_reviews'::regclass))
$$;
-- Runs one read twice and returns, per table, the sequential scans and rows the second run cost.
create function pg_temp.measure(p_read text) returns jsonb language plpgsql as $$
declare
  before jsonb;
  cost jsonb;
begin
  execute p_read;
  select jsonb_object_agg(rel, jsonb_build_array(seq_scans, touched)) into before from pg_temp.table_reads();
  execute p_read;
  select jsonb_build_object(
    'seqScans', coalesce(jsonb_object_agg(rel, seq_scans - (before->rel->>0)::bigint) filter (where seq_scans > (before->rel->>0)::bigint), '{}'),
    'touched', coalesce(jsonb_object_agg(rel, touched - (before->rel->>1)::bigint) filter (where touched > (before->rel->>1)::bigint), '{}'))
  into cost from pg_temp.table_reads();
  return cost;
end $$;
-- An entry of history_reads lets a read grow with the history, so it names a read below and says why.
create function pg_temp.history_read_problems(p_history jsonb, p_reads jsonb) returns setof text language sql as $$
  select key || case when p_reads ? key then ' has no reason of 30 or more characters' else ' is no read here: remove it' end
  from jsonb_each(p_history)
  where not p_reads ? key or jsonb_typeof(value) is distinct from 'string'
    or coalesce(length(regexp_replace(value #>> '{}', '^\s+|\s+$', '', 'g')), 0) < 30
  order by key
$$;
do $$ declare
  problems text[] := array(select pg_temp.history_read_problems(
    jsonb_build_object('explained', 'The exact total needs one index entry per document.', 'null', null, 'number', 7,
      'short', 'by design', 'tabs', repeat(E'\t', 30), 'removed', 'The exact total needs one index entry per document.'),
    '{"explained":[],"null":[],"number":[],"short":[],"tabs":[]}'));
begin
  if problems is distinct from array['null has no reason of 30 or more characters', 'number has no reason of 30 or more characters',
      'removed is no read here: remove it', 'short has no reason of 30 or more characters', 'tabs has no reason of 30 or more characters'] then
    raise exception 'the history_reads check misses a planted entry: %', problems;
  end if;
end $$;
grant execute on all functions in schema pg_temp to service_role;

set local role service_role;
set local enable_seqscan = off;
set local enable_mergejoin = off;
do $$ declare
  -- Reads whose touched rows grow with the closed history, and why (werk-flow/werkflow-planning#340).
  -- A read that stops growing fails until its entry goes; pg_temp.history_read_problems judges each entry.
  history_reads constant jsonb not null := jsonb_build_object(
    'movements', 'The exact total and the people list share one pass over stock movements and material use events.',
    'dokumente', 'The exact total: one index entry per document of the library, and its protected documents. The page itself reads what it shows.');
  -- The planner's index-end probes (get_actual_variable_range) read a few entries that change with
  -- the statistics; every history in the seed is at least ten times larger.
  probe_noise constant integer := 10;
  job_query constant jsonb := '{"page":1,"pageSize":50,"search":"","status":"alle","entryType":"alle","clientIds":[],"employeeIds":[],"dateFrom":"","dateTo":"","sort":"datum","direction":"desc","enabled":true}';
  -- The first read of Aufgaben for the worker, %s: whether they do office work.
  first_sets constant text := $q$select public.read_attention_first_sets(%%1$L,%%3$L,%s,(now() at time zone 'Europe/Berlin')::date,
    now()-interval '60 days',now()+interval '90 days',10000)$q$;
  -- Each read: the tables it bounds by organization, and its statement, where %1$L is the
  -- organization, %2$L its owner and %3$L its worker.
  reads constant jsonb := jsonb_build_object(
    'movements', jsonb_build_array('{inventory_movements,job_material_use_events,inventory_items}',
      $q$select public.list_inventory_movement_page(%1$L,'{"tab":"movements","page":1,"kind":"all","location":"all","person":"all","search":"","from":"","to":""}')$q$),
    -- Plantafel: the manager's week (lib/planning/calendar-entries.ts, loadPlanningCalendarEntries).
    'plantafel-week', jsonb_build_array('{planning_occurrences}', $q$select id from public.list_planning_occurrences_in_period(
      %1$L,'{[2026-10-05,2026-10-11]}',null) where status in ('scheduled','skipped','cancelled') order by start_at, id limit 1000$q$),
    -- The worker's own week: the same reader for an employee, and the visits of one person elsewhere.
    'plantafel-week-person', jsonb_build_array('{planning_occurrences,planning_occurrence_assignments}', $q$select id from public.list_planning_occurrences_in_period(
      %1$L,'{[2026-10-05,2026-10-11]}',array(select id from public.employee_records where organization_id=%1$L and user_id=%3$L))
      where status in ('scheduled','skipped','cancelled') order by start_at, id limit 1000$q$),
    -- Zeiterfassung: the worker's week (lib/time-tracking/entry-read-actions.ts, getTimeEntries).
    'zeiterfassung-week', jsonb_build_array('{time_entries}', $q$select id from public.time_entries where organization_id=%1$L
      and timestamp>='2026-10-04T22:00:00Z' and timestamp<='2026-10-11T21:59:59Z' and user_id=%3$L
      order by timestamp, created_at, id limit 1000$q$),
    -- Aufgaben: the time approvals (lib/time-tracking/approval-queue.ts, readPendingSessionQueue).
    'aufgaben-time-approvals', jsonb_build_array('{time_entries}', $q$select id from public.time_entries where organization_id=%1$L
      and status='pending' order by created_at desc, id limit 1000$q$),
    -- Aufgaben: the handover candidates (lib/attention/handover-tasks.ts).
    'aufgaben-handover-candidates', jsonb_build_array('{jobs,projects}', 'select * from public.list_handover_candidate_projects(%1$L)'),
    -- Aufgaben: what waits for the office, the work to hand over, the due maintenance and the caller's own
    -- WerkFlow KI changes among it (lib/attention/first-sets.ts, readAttentionFirstSets).
    'aufgaben-office-sets', jsonb_build_array(
      '{jobs,projects,planning_occurrences,maintenance_due_work,ai_approvals,time_entries,vacation_requests,sickness_reports,work_artifacts,time_correction_requests,account_deletion_requests,field_sync_refusals}',
      format(first_sets, 'true')),
    -- Aufgaben: the same read for a field worker whom nobody named as an approver.
    'aufgaben-worker-sets', jsonb_build_array('{sickness_reports,work_artifacts}', format(first_sets, 'false')),
    -- Aufträge: the first page of active and of parked work for a manager and an employee
    -- (lib/jobs/list-server.ts). The page also counts the archive, which grows with it by design.
    'auftraege-manager', jsonb_build_array('{jobs,projects}',
      format('select public.list_job_entries_page(%%1$L,%%2$L,true,jsonb_build_object(''active'',%1$L::jsonb,''parked'',%1$L::jsonb))', job_query)),
    'auftraege-search', jsonb_build_array('{jobs,projects,clients}',
      format('select public.list_job_entries_page(%%1$L,%%2$L,true,jsonb_build_object(''active'',%L::jsonb))', job_query||'{"search":"Kunde"}')),
    'auftraege-employee', jsonb_build_array('{jobs,projects}',
      format('select public.list_job_entries_page(%%1$L,%%3$L,false,jsonb_build_object(''active'',%1$L::jsonb,''parked'',%1$L::jsonb))', job_query)),
    -- Aufträge: an employee's archive grows with their own past only. Here the owner is the employee with one closed job.
    'auftraege-employee-archive', jsonb_build_array('{jobs,projects}',
      format('select public.list_job_entries_page(%%1$L,%%2$L,false,jsonb_build_object(''archived'',%L::jsonb))', job_query)),
    -- Zeiterfassung and the Mitarbeiter detail: the approved corrections of the worker's week, read from
    -- a day before it to the midnight that closes it (lib/time-tracking/entry-window-projections.ts, readWindowProjections).
    'zeiterfassung-week-corrections', jsonb_build_array('{time_correction_applications,time_correction_application_spans}',
      $q$select id from public.read_time_correction_applications(%1$L,array[%3$L]::uuid[],'2026-10-03T22:00:00Z','2026-10-11T22:00:00Z')$q$),
    -- The clock: the approved corrections of the worker's day and the day before (lib/time-tracking/current-clock-state.ts, readTodaysCorrections).
    'clock-day-corrections', jsonb_build_array('{time_correction_applications,time_correction_application_spans}',
      $q$select id from public.read_time_correction_applications(%1$L,array[%3$L]::uuid[],'2026-10-05T22:00:00Z','2026-10-07T21:59:59.999Z')$q$),
    -- Job time, including the neighbours of a corrected day, for the office and the assigned worker.
    'job-time-office', jsonb_build_array('{time_correction_applications,time_correction_application_spans,time_correction_request_sources,time_entries,time_segments}',
      $q$select id from public.read_job_time_correction_applications(%1$L,
        array[pg_temp.id('job',case %1$L when pg_temp.org(1)::text then 1 else 2 end,2000)],null,'epoch','2026-10-31')$q$),
    'job-time-worker', jsonb_build_array('{time_correction_applications,time_correction_application_spans,time_correction_request_sources,time_entries,time_segments}',
      $q$select id from public.read_job_time_correction_applications(%1$L,
        array[pg_temp.id('job',case %1$L when pg_temp.org(1)::text then 1 else 2 end,2000)],array[%3$L]::uuid[],'epoch','2026-10-31')$q$),
    -- Kalender: the approved corrections of the whole organization's week (getTimeEntries without a person).
    'kalender-week-corrections', jsonb_build_array('{time_correction_applications,time_correction_application_spans}',
      $q$select id from public.read_time_correction_applications(%1$L,null,'2026-10-03T22:00:00Z','2026-10-11T22:00:00Z')$q$),
    -- Dokumente: the first page of the library (lib/documents/library-actions.ts).
    'dokumente', jsonb_build_array('{documents}', $q$select public.list_document_page(%1$L,'{"view":"all","sort":"name","page":1,"pageSize":50}')$q$),
    -- Dokumente: the trash, which is not full, so the page tells the total.
    'dokumente-trash', jsonb_build_array('{documents}', $q$select public.list_document_page(%1$L,'{"view":"trash","sort":"name"}')$q$),
    -- Dokumente: one folder, its documents of a customer. The page and its total read the folder, not the library.
    'dokumente-folder', jsonb_build_array('{documents,document_links,personnel_documents}', $q$select public.list_document_page(%1$L,
      jsonb_build_object('view','folders','sort','name','linkFilter','clients','folderId',pg_temp.id('folder',case %1$L when pg_temp.org(1)::text then 1 else 2 end,1)))$q$),
    -- The clock: the job picker of a manager, of a manager who searches a customer, and of an employee
    -- (lib/time-tracking/picker-actions.ts, getJobsForPicker). Finished jobs and their visits stay unread.
    'clock-jobs-manager', jsonb_build_array('{jobs,planning_occurrences,job_assignments}', $q$select public.search_clock_job_options(
      %1$L,%3$L,true,'2037-12-01','2037-11-30T23:00:00Z','2037-12-01T23:00:00Z','',50,null)$q$),
    'clock-jobs-search', jsonb_build_array('{jobs,planning_occurrences,clients}', $q$select public.search_clock_job_options(
      %1$L,%3$L,true,'2037-12-01','2037-11-30T23:00:00Z','2037-12-01T23:00:00Z','Kunde 7',50,null)$q$),
    'clock-jobs-employee', jsonb_build_array('{jobs,planning_occurrences,job_assignments}', $q$select public.search_clock_job_options(
      %1$L,%3$L,false,'2037-12-01','2037-11-30T23:00:00Z','2037-12-01T23:00:00Z','',50,null)$q$));
  bitmapscan constant text := current_setting('enable_bitmapscan');
  ids hot_ids;
  label text;
  read jsonb;
  template text;
  costs jsonb := '{}';
  seeded_scans jsonb;
  large jsonb;
  small jsonb;
  table_name text;
  grown bigint;
begin
  select * into ids from hot_ids;
  -- A connection keeps the list's first plan, so it is made here, while the tables are still small.
  perform set_config('enable_seqscan', 'on', true);
  execute format(reads->'auftraege-employee'->>1, ids.small_org, ids.owner, ids.small_worker);
  perform pg_temp.seed();
  perform pg_temp.seed_reviews();
  read := public.read_attention_first_sets(ids.large_org,ids.owner,true,current_date,now(),now(),10000);
  foreach label in array array['due_defects','order_extras','visit_reports','handover_jobs'] loop
    if jsonb_array_length((read || (read->'approvals'))->label) is distinct from 1 then
      raise exception 'expected one open row in % in the large company', label;
    end if;
  end loop;
  select string_agg(problem, '; ') into label from pg_temp.history_read_problems(history_reads, reads) problem;
  if label is not null then
    raise exception 'history_reads: %', label;
  end if;
  select jsonb_object_agg(rel, seq_scans + index_scans) into seeded_scans from pg_temp.table_reads();
  for label, read in select key, value from jsonb_each(reads) loop
    template := read->>1;
    perform set_config('enable_seqscan', case when label ~ '^auftraege|^dokumente|^clock-jobs|handover-candidates$' then 'on' else 'off' end, true);
    -- Exercise the choice between ordered index scans even on a fresh heap where a bitmap wins.
    if label = 'movements' then perform set_config('enable_bitmapscan', 'off', true); end if;
    small := pg_temp.measure(format(template, ids.small_org, ids.owner, ids.small_worker));
    large := pg_temp.measure(format(template, ids.large_org, ids.owner, ids.large_worker));
    if label = 'movements' then perform set_config('enable_bitmapscan', bitmapscan, true); end if;
    costs := costs || jsonb_build_object(label, jsonb_build_object('large', large->'touched', 'small', small->'touched'));
    if large->'seqScans' is distinct from '{}' or small->'seqScans' is distinct from '{}' then
      raise exception 'hot read % scans a table sequentially: no index serves its predicate (%)', label, large->'seqScans';
    end if;
    grown := 0;
    for table_name in select jsonb_object_keys(large->'touched') union select jsonb_object_keys(small->'touched') loop
      if abs(coalesce((large->'touched'->>table_name)::bigint, 0) - coalesce((small->'touched'->>table_name)::bigint, 0)) > probe_noise then
        if not history_reads ? label then
          raise exception 'hot read % touches % rows of % in the organization with a closed history, % without',
            label, large->'touched'->>table_name, table_name, coalesce(small->'touched'->>table_name, '0');
        end if;
        grown := grown + 1;
      end if;
    end loop;
    if history_reads ? label and grown = 0 then
      raise exception 'hot read % no longer reads the closed history: remove its HISTORY_READS entry', label;
    end if;
  end loop;
  -- Count each ledger once. The page starts with a use event and ends with stock after 25 pairs.
  -- The merge reads one more use event. Only the 25 stock ids hit the transfer lookup.
  for label, grown in values ('large',600), ('small',60) loop
    read := costs->'movements'->label;
    if abs(coalesce((read->>'inventory_movements')::bigint, 0) - (grown + 50)) > probe_noise
      or abs(coalesce((read->>'job_material_use_events')::bigint, 0) - (grown + 26)) > probe_noise
      or not (read ? 'inventory_items')
      or (read->>'inventory_items')::bigint > 450 + probe_noise
      or coalesce((read->>'jobs')::bigint,0) > 50 + probe_noise
      or coalesce((read->>'projects')::bigint,0) > probe_noise then
      raise exception 'unexpected movement page reads in the % company (expected % stock, % use): %', label, grown + 50, grown + 26, read;
    end if;
  end loop;
  -- What the comparison cannot see. The library: its total counts the 1,020 documents once and the page
  -- reads its own 50; a page that collects the library shares the count's read or adds a second one. The
  -- trash and the week's 28 visits: another organization's cost both organizations the same.
  for label, table_name, grown in select * from (values ('dokumente', 'documents', 1070), ('dokumente-trash', 'documents', 5),
      ('plantafel-week', 'planning_occurrences', 28), ('plantafel-week-person', 'planning_occurrences', 28)) expected loop
    if abs(coalesce((costs#>>array[label,'large',table_name])::bigint, 0) - grown) > probe_noise then
      raise exception 'hot read % reads % rows of % instead of %', label, costs#>>array[label,'large',table_name], table_name, grown;
    end if;
  end loop;
  -- The counters see the index entries an index returns, not the ones it walks past. Without an
  -- index that leads with organization_id, the planner walks one that holds it further back, such
  -- as the (id, organization_id) replica identity, and the walk stays invisible here. A partial
  -- index serves only reads that imply its predicate, so only a whole one counts.
  for label, table_name in select key, unnest((value->>0)::text[]) from jsonb_each(reads) loop
    if not exists(select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
        where i.indrelid = ('public.'||table_name)::regclass and i.indisvalid and i.indpred is null and a.attname = 'organization_id') then
      raise exception 'hot read % bounds % by organization, but no whole index of % leads with organization_id', label, table_name, table_name;
    end if;
  end loop;
  -- A forgotten table fails here on every run, not at random. One that a read searched and that holds a history needs its
  -- lock and its ANALYZE above; both keep a lock until the rollback. Searches count, not rows: a seek that finds nothing
  -- touches none, and leftovers may turn it into a walk.
  select string_agg(rel, ', ') into table_name from pg_temp.table_reads()
  where seq_scans + index_scans > (seeded_scans->>rel)::bigint
    and pg_stat_get_xact_tuples_inserted(relid) > 10 * probe_noise
    and (select count(distinct held.mode) from pg_locks held where held.relation = relid
      and held.pid = pg_backend_pid() and held.mode in ('ShareRowExclusiveLock', 'ShareUpdateExclusiveLock')) < 2;
  if table_name is not null then
    raise exception 'the plans of % follow leftover statistics: lock, fill for the young companies and analyze it above', table_name;
  end if;
  raise notice 'hot read costs %', costs;
end $$;
reset role;
-- A failure in a single SQL statement is different from an empty set.
revoke select on app_private.open_visit_reviews from service_role;
set local role service_role;
do $$
declare
  answer jsonb := public.read_attention_first_sets(pg_temp.org(1),(select owner from hot_ids),true,current_date,now(),now(),10000);
begin
  if answer->'visit_reports' is distinct from 'null'::jsonb or jsonb_array_length(answer->'order_extras') is distinct from 1 then
    raise exception 'a failed visit read must leave the open Nachtrag and identify the missing reports';
  end if;
end $$;
reset role;
grant select on app_private.open_visit_reviews to service_role;
-- Without its two indexes the week is a sequential scan: no other index can serve it, so no statistics lead
-- the planner to one that walks the company's past. A comparison of costs finds that only by chance.
drop index public.planning_occurrences_timed_period_idx, public.planning_occurrences_all_day_period_idx;
do $$ begin
  if pg_temp.measure(format($q$select id from public.list_planning_occurrences_in_period(%L,'{[2026-10-05,2026-10-11]}',null)$q$, pg_temp.org(1)))
       ->'seqScans'->>'planning_occurrences' is distinct from '2' then
    raise exception 'another index can serve the visits of a period, so the plan depends on statistics';
  end if;
end $$;
-- A customer search judges every customer and contact, so its rows grow with them by design. Its function
-- calls must not: the digits rule costs a call per phone number, and a name search has no number to compare.
set local session_replication_role = replica;
-- A generic plan expects few rows per company. An index on the company alone
-- can then look cheaper than checking several keys for a possible duplicate.
insert into public.clients(id,organization_id,name)
select company,company,'Kunde' from young where waits;
insert into public.client_contacts(organization_id,client_id,name)
select company,company,'Kontakt' from young where waits;
insert into public.client_contacts(organization_id,client_id,name,phone,email)
select pg_temp.org(o),pg_temp.id('client',o,c),'Kontakt '||c,'0711 '||(100000+c),'kontakt'||c||'@example.test'
from generate_series(1,2) o, generate_series(1,1000) c where (o=1 or c<=100);
insert into public.client_sites(organization_id,client_id,name,street,postal_code)
select pg_temp.org(o),pg_temp.id('client',o,c),'Haus '||c,'Ring '||c,'12345'
from generate_series(1,2) o, generate_series(1,1000) c where (o=1 or c<=100);
insert into public.client_requests(id,organization_id,summary,caller_name,caller_phone,caller_email,caller_address)
select pg_temp.id('request',o,1),pg_temp.org(o),'Anruf','Niemand','030 999999','neu@example.test','Markt 1, 12345 Musterstadt'
from generate_series(1,2) o;
set local session_replication_role = origin;
set local track_functions = 'all';
create function pg_temp.function_calls(p_read text) returns bigint language plpgsql as $$
declare
  before bigint;
  calls bigint;
begin
  select sum(pg_stat_get_xact_function_calls(oid)) into before from pg_proc where pronamespace = 'app_private'::regnamespace;
  execute p_read;
  select sum(pg_stat_get_xact_function_calls(oid)) into calls from pg_proc where pronamespace = 'app_private'::regnamespace;
  return coalesce(calls, 0) - coalesce(before, 0);
end $$;
do $$ declare
  template text;
  large bigint;
  small bigint;
begin
  foreach template in array array[$q$select public.list_customer_page(%L,%L,1,50,false)$q$,
      $q$select public.search_customer_sites_and_contacts(%L,%L,5)$q$] loop
    large := pg_temp.function_calls(format(template, pg_temp.org(1), 'Niemand'));
    small := pg_temp.function_calls(format(template, pg_temp.org(2), 'Niemand'));
    if large is distinct from small then
      raise exception 'a customer search by name calls a function per customer: % calls with 1,000 customers, % with 100 (%)', large, small, template;
    end if;
    -- The counter sees the calls: a search by number compares every contact's.
    large := pg_temp.function_calls(format(template, pg_temp.org(1), '0711 100001'));
    if large < 1000 then raise exception 'the function counter missed the calls of a search by number: %', large; end if;
  end loop;
end $$;
-- The town shares a postal code. Check a miss and a single customer found through all three tables.
-- A miss alone can hide a join that walks the whole company once a candidate exists.
analyze public.clients;
analyze public.client_contacts;
analyze public.client_sites;
analyze public.client_requests;
set local role service_role;
do $$ declare
  template text;
  plan_mode text;
  company integer;
  cost jsonb;
begin
  foreach template in array array[
    $q$select * from public.find_client_duplicates(pg_temp.org(%1$s),'HK1','Kontakt 1','030 100001',
      'kontakt1@example.test','Ring 1, 12345 Musterstadt',6)$q$,
    $q$select * from public.find_client_duplicates(pg_temp.org(%1$s),'HK0','Niemand','030 999999',
      'neu@example.test','Markt 1, 12345 Musterstadt',6)$q$,
    $q$select * from public.find_client_request_caller_matches(pg_temp.org(%1$s),pg_temp.id('request',%1$s,1),11)$q$
  ] loop
    foreach plan_mode in array array['force_custom_plan','force_generic_plan'] loop
      perform set_config('plan_cache_mode', plan_mode, true);
      foreach company in array array[1,2] loop
        cost := pg_temp.measure(format(template, company));
        if exists (select 1 from jsonb_each_text(cost->'touched') where value::bigint > 10) then
          raise exception 'a duplicate lookup walks stored rows with % in company %: % (%)', plan_mode, company, cost, template;
        end if;
      end loop;
    end loop;
  end loop;
end $$;
reset role;
set local plan_cache_mode = auto;
-- The worker's year of corrections has one record and login. Counting all
-- 260 requests must check that pair once, even when the plan is reused.
set local role service_role;
do $$ declare
  actor constant regprocedure := 'app_private.is_p1_23_employee_record_actor(uuid,uuid,uuid)'::regprocedure;
  plan_mode text;
  visibility text;
  result jsonb;
  calls bigint;
begin
  foreach plan_mode in array array['force_custom_plan','force_generic_plan'] loop
    perform set_config('plan_cache_mode',plan_mode,true);
    foreach visibility in array array['own','own_and_employee_subjects','own_and_member_subjects'] loop
      calls := coalesce(pg_stat_get_xact_function_calls(actor),0);
      result := public.list_time_correction_history_page(pg_temp.org(1),pg_temp.worker(1),visibility,1,50);
      calls := pg_stat_get_xact_function_calls(actor) - calls;
      if (result->>'total')::int is distinct from 260 or jsonb_array_length(result->'ids') is distinct from 50 then
        raise exception 'correction history % with % did not return a full page of the year', visibility, plan_mode;
      end if;
      if calls is distinct from 1 then
        raise exception 'correction history % with % checked one record and login % times', visibility, plan_mode, calls;
      end if;
    end loop;
  end loop;
end $$;
reset role;
set local plan_cache_mode = auto;
-- The clock's day, a week of recorded time and a job by its number (werk-flow/werkflow-planning#1300). Their
-- statistics know both companies, unlike those of the reads above: the planner multiplies the share of a company
-- by the share of a person, so among 500 young companies it expects no row and any index looks as good. The
-- time of other companies goes until the rollback, because it would thin out the same shares. Forty people
-- record one session each working day of a year, in the small company of the last week only; Friday's still runs.
set local session_replication_role = replica;
delete from public.time_segments;
delete from public.time_sessions;
insert into public.time_sessions(id,organization_id,employee_record_id,user_id,status,started_at,ended_at)
select pg_temp.id('session'||k,o,d),pg_temp.org(o),pg_temp.id('person',o,k),pg_temp.id('person',o,k),
  case when d=341 then 'open' else 'closed' end::public.time_session_status,day,case when d<341 then day+interval '8 hours' end
from generate_series(1,2) o, generate_series(1,40) k, generate_series(0,341) d,
  lateral (select '2025-11-02T07:00:00Z'::timestamptz+d*interval '1 day' as day) work_day
where extract(isodow from '2025-11-02'::date+d)<6 and (o=1 or d>=337);
insert into public.time_segments(organization_id,session_id,employee_record_id,kind,allocation_kind,started_at,ended_at,start_source,end_source)
select organization_id,id,employee_record_id,'work','unallocated',started_at,ended_at,'employee',
  case when ended_at is not null then 'employee' end::public.time_capture_source from public.time_sessions;
set local session_replication_role = origin;
analyze public.time_sessions;
analyze public.time_segments;
-- Dependency choices (lib/work-lifecycle/options.ts): five checklist items per job,
-- including the finished jobs. Let the planner see both companies before it chooses a window.
lock table public.job_instruction_items in share row exclusive mode;
set local session_replication_role = replica;
insert into public.job_instruction_items(organization_id,job_id,created_by,content,created_at)
select job.organization_id,job.id,job.created_by,'Prüfen '||n,job.created_at+n*interval '1 minute'
from public.jobs job cross join generate_series(1,5) n
where job.organization_id in (pg_temp.org(1),pg_temp.org(2));
set local session_replication_role = origin;
analyze public.job_instruction_items;
analyze public.jobs;
create function pg_temp.people(p_organization integer) returns uuid[] language sql stable as $$
  select array_agg(pg_temp.id('person',p_organization,k)) from generate_series(1,40) k $$;
grant execute on all functions in schema pg_temp to service_role;
set local role service_role;
set local enable_seqscan = off;
-- PostgREST prepares its statements, so a connection may reuse one plan for every company and period.
-- The clock: the caller's sessions since yesterday (lib/time-tracking/canonical-clock-state.ts, readCanonicalClockDay).
prepare hot_clock_day(uuid,uuid,timestamptz,timestamptz,integer) as
  select session.id, (select json_agg(segment) from public.time_segments segment
    where segment.session_id=session.id and segment.organization_id=session.organization_id
      and segment.started_at<=$4 and (segment.ended_at is null or segment.ended_at>=$3))
  from public.time_sessions session where session.organization_id=$1 and session.user_id=$2
    and session.started_at<=$4 and (session.ended_at is null or session.ended_at>=$3)
  order by session.started_at, session.id limit $5;
-- Zeiterfassung and Kalender: the week of these people (lib/time-tracking/canonical-entries.ts, readCanonicalSegments).
prepare hot_time_week(uuid,uuid[],timestamptz,timestamptz,integer) as
  select * from public.time_segments where organization_id=$1 and employee_record_id=any($2)
    and started_at<=$4 and (ended_at is null or ended_at>=$3) order by started_at, id limit $5;
-- The job page: one job by the number in its address (lib/jobs/job-detail-reads.ts, readJob).
prepare hot_job_by_number(uuid,text) as select * from public.jobs where organization_id=$1 and job_number=$2;
prepare hot_predecessor_items(uuid,text,integer) as
  select id,content,job_id from public.job_instruction_items
  where organization_id=$1 and content ilike $2 order by created_at limit $3;
do $$ declare
  -- Each read: its statement, where %1$s is the company's number, and the plans it runs with. The week runs with
  -- its dates only: without them the planner expects a third of all rows before the week's end and a third after
  -- its start, so two indexes cost about the same. After five years of history a connection still plans it with
  -- the dates, which is cheaper.
  reads constant jsonb := jsonb_build_object(
    'predecessor-jobs', jsonb_build_array('{force_custom_plan,force_generic_plan}',
      $q$select public.search_work_predecessor_options(pg_temp.org(%1$s),'job','',25)$q$),
    'predecessor-items', jsonb_build_array('{force_custom_plan,force_generic_plan}',
      $q$execute hot_predecessor_items(pg_temp.org(%1$s),'%%%%',25)$q$),
    'clock-day', jsonb_build_array('{force_custom_plan,force_generic_plan}', $q$execute hot_clock_day(pg_temp.org(%1$s),
      pg_temp.id('person',%1$s,1),'2026-10-07T22:00:00Z','2026-10-09T21:59:59.999Z',1000)$q$),
    'time-week', jsonb_build_array('{force_custom_plan}', $q$execute hot_time_week(pg_temp.org(%1$s),
      pg_temp.people(%1$s),'2026-10-04T22:00:00Z','2026-10-11T21:59:59.999Z',1000)$q$),
    'job-by-number', jsonb_build_array('{force_custom_plan,force_generic_plan}',
      $q$execute hot_job_by_number(pg_temp.org(%1$s),'HJ%1$s-2000')$q$));
  label text;
  read jsonb;
  plan_mode text;
  large jsonb;
  small jsonb;
begin
  for label, read in select key, value from jsonb_each(reads) loop
    foreach plan_mode in array (read->>0)::text[] loop
      perform set_config('plan_cache_mode', plan_mode, true);
      small := pg_temp.measure(format(read->>1, 2));
      large := pg_temp.measure(format(read->>1, 1));
      raise notice 'hot read % with % costs % in the large company, % in the small one', label, plan_mode, large, small;
      if small->'touched' is not distinct from '{}' then raise exception 'hot read % finds nothing, so it proves nothing', label; end if;
      -- The two companies may get different plans, which differ by the open rows. The past is over fifteen times the rest.
      if large->'seqScans' is distinct from '{}' or exists(select 1 from jsonb_each_text(large->'touched') cost
          where cost.value::bigint > 10 + 2 * coalesce((small->'touched'->>cost.key)::bigint, 0)) then
        raise exception 'hot read % with % costs % in the organization with a closed history, % without', label, plan_mode, large, small;
      end if;
    end loop;
  end loop;
end $$;
reset role;
set local plan_cache_mode = auto;
-- /inventar: the open material of its page and of the 50 shown items (werk-flow/werkflow-planning#1355). Both
-- companies have a hundred active jobs with material, two lines of five taken in full. The large one also
-- finished 1,900 jobs and 98 projects: one job in 33 was cancelled with its whole plan untaken, and of the others'
-- lines 2 in 100 keep a rest that nobody took. The past costs exactly those lines and the cancelled jobs.
set local session_replication_role = replica;
update public.jobs set execution_state = 'cancelled' where id in (select pg_temp.id('job',1,j) from generate_series(33,1900,33) j);
insert into public.job_material_lines(id,organization_id,job_id,item_id,planned_quantity,taken_quantity,status)
select pg_temp.id('line',o,n),pg_temp.org(o),pg_temp.id('job',o,j),pg_temp.id('item',o,1+n%200),4,taken,
  case taken when 0 then 'planned' when 4 then 'taken' else 'partially_taken' end
from generate_series(1,2) o, generate_series(1,2000) j, generate_series(1,5) l, lateral (select j*5+l as n) line,
  lateral (select case when j>1900 then case when l<3 then 4 else 0 end when j%33=0 then 0 when n%50=0 then 2 else 4 end as taken) quantity
where o=1 or j>1900;
insert into public.job_material_lines(organization_id,project_id,item_id,planned_quantity,taken_quantity,status)
select pg_temp.org(o),pg_temp.id('project',o,p),pg_temp.id('item',o,l),4,case when p>2 then 4 else 0 end,case when p>2 then 'taken' else 'planned' end
from generate_series(1,2) o, generate_series(1,100) p, generate_series(1,3) l where o=1 or p<=2;
insert into public.inventory_reservations(organization_id,job_material_line_id,item_id,location_id,quantity)
select pg_temp.org(o),pg_temp.id('line',o,j*5+3),pg_temp.id('item',o,1+(j*5+3)%200),pg_temp.id('location',o,1),1
from generate_series(1,2) o, generate_series(1901,2000) j;
-- The page reads the project of each line without a job by its id. In a table of a few pages, a company's whole
-- list costs the planner less than that, so the projects of the 500 young companies come first
-- (werk-flow/werkflow-planning#1580).
insert into public.projects(id,organization_id,name,project_number,created_by) select id,company,'Projekt','HY'||n,person from young;
set local session_replication_role = origin;
analyze public.projects;
analyze public.job_material_lines;
analyze public.inventory_items;
analyze public.inventory_reservations;
analyze public.jobs;
set local role service_role;
set local enable_seqscan = off;
do $$ declare
  history jsonb;
  label text;
  template text;
  large jsonb;
  small jsonb;
  grown jsonb;
begin
  select jsonb_build_object('jobs',(select count(*) from public.jobs where organization_id=pg_temp.org(1) and execution_state='cancelled'),
    'job_material_lines',count(*) filter (where organization_id=pg_temp.org(1))-count(*) filter (where organization_id=pg_temp.org(2))) into history
  from public.job_material_lines where planned_quantity>taken_quantity and organization_id in (pg_temp.org(1),pg_temp.org(2));
  for label, template in values ('page', $q$select public.list_inventory_page(pg_temp.org(%s))$q$),
      ('shown items', $q$select * from public.read_inventory_open_material_demand(pg_temp.org(%1$s),array(select pg_temp.id('item',%1$s,i) from generate_series(1,50) i))$q$) loop
    small := pg_temp.measure(format(template, 2));
    large := pg_temp.measure(format(template, 1));
    raise notice 'the inventory % costs % in the large company, % in the small one', label, large, small;
    if large->'seqScans' ?| array['job_material_lines','jobs','inventory_reservations'] or small->'seqScans' ?| array['job_material_lines','jobs','inventory_reservations'] then
      raise exception 'the inventory % scans a table sequentially: %', label, large->'seqScans';
    end if;
    select jsonb_object_agg(rel, coalesce((large->'touched'->>rel)::bigint, 0) - coalesce((small->'touched'->>rel)::bigint, 0)) into grown
    from (select jsonb_object_keys(large->'touched') union select jsonb_object_keys(small->'touched') union select jsonb_object_keys(history)) tables(rel);
    if exists(select 1 from jsonb_each_text(grown) cost(rel, touched) where abs(touched::bigint - coalesce((history->>rel)::bigint, 0)) > 10) then
      raise exception 'the past costs the inventory % these rows: %, instead of %', label, grown, history;
    end if;
    -- Another company's rows would cost both the same, so the open work has its own ceiling: 306 lines with something
    -- left, and the ten jobs of its project for each of the six that belong to a project.
    if (small->'touched'->>'job_material_lines')::bigint > 330 or coalesce((small->'touched'->>'jobs')::bigint, 0) > 90 then
      raise exception 'the inventory % of the small company reads %', label, small;
    end if;
  end loop;
end $$;
reset role;
-- The billing list of the maintenance page (lib/maintenance/billing-reads.ts) passes every completed visit, issued
-- invoice and decision by design: one index entry each, once, and nothing else of the past. So its history costs a
-- fixed number of rows at this volume. Ten visits wait in both organizations; the large one settled 1,000 more, 600
-- by invoice and 400 by decision, 100 of them taken back and decided again. Its 1,000 Anzahlungsrechnungen settle nothing.
lock table public.invoices, public.maintenance_billing_decisions in share row exclusive mode;
set local session_replication_role = replica;
insert into public.maintenance_due_work(organization_id,id,maintenance_plan_id,maintenance_plan_revision_id,original_due_date,
  due_date,window_start_date,window_end_date,status,scope_outcome,completed_on,job_id,created_by,updated_by)
select pg_temp.org(o),pg_temp.id('billing-due',o,j),pg_temp.id('plan',o,1),pg_temp.id('revision',o,1),day,day,day,day,'completed','complete',day,
  pg_temp.id('job',o,j),owner,owner
from hot_ids, generate_series(1,2) o, generate_series(201,1910) j, lateral (select date '2000-01-01'+j as day) due_day
where j>1900 or (o=1 and j<=1200);
insert into public.invoices(organization_id,status,kind,invoice_number,job_id,client_id,recipient_client_id,created_by,updated_by,issue_date,issued_at,issue_snapshot)
select pg_temp.org(1),'ausgestellt',kind,kind||j,pg_temp.id('job',1,j),pg_temp.id('client',1,1),pg_temp.id('client',1,1),owner,owner,
  date '2000-01-01'+j,'2000-01-01T08:00:00Z'::timestamptz+j*interval '1 day','{}'
from hot_ids, generate_series(201,1200) j, unnest(array['rechnung','anzahlungsrechnung']) kind where kind='anzahlungsrechnung' or j<=800;
insert into public.maintenance_billing_decisions(id,organization_id,job_id,kind,reason,reverses_id,idempotency_key)
select pg_temp.id('decision-'||step,1,j),pg_temp.org(1),pg_temp.id('job',1,j),case when step=2 then 'reversal' else 'nicht_abzurechnen' end,
  'Im Vertrag enthalten',case when step=2 then pg_temp.id('decision-1',1,j) end,gen_random_uuid()
from generate_series(801,1200) j, generate_series(1,3) step where step=1 or j<=900;
set local session_replication_role = origin;
-- Rolled-back batches can leave the partial settling index larger than an index on all
-- invoices. Rebuild them together so the badge sees the sizes of this fixture.
reindex table public.invoices;
analyze public.maintenance_due_work;
analyze public.invoices;
analyze public.maintenance_billing_decisions;
set local role service_role;
set local enable_seqscan = off;
do $$ declare
  badge constant text := $q$select public.read_maintenance_billing_page(%L,'',false,1,1,false)$q$;
  open_page constant text := $q$select public.read_maintenance_billing_page(%L,'',false,1,50)$q$;
  history constant jsonb := '{"maintenance_due_work":1000,"invoices":600,"maintenance_billing_decisions":600}';
  label text;
  template text;
  large jsonb;
  small jsonb;
  grown jsonb;
  searches bigint;
begin
  for label, template in values ('badge', badge), ('open page', open_page) loop
    small := pg_temp.measure(format(template, pg_temp.org(2)));
    large := pg_temp.measure(format(template, pg_temp.org(1)));
    if large->'seqScans' is distinct from '{}' or small->'seqScans' is distinct from '{}' then
      raise exception 'the billing % scans a table sequentially: %', label, large->'seqScans';
    end if;
    select jsonb_object_agg(rel, coalesce((large->'touched'->>rel)::bigint, 0) - coalesce((small->'touched'->>rel)::bigint, 0)) into grown
    from (select jsonb_object_keys(large->'touched') union select jsonb_object_keys(small->'touched') union select jsonb_object_keys(history)) tables(rel);
    if exists(select 1 from jsonb_each_text(grown) cost(rel, touched) where abs(touched::bigint - coalesce((history->>rel)::bigint, 0)) > 10) then
      raise exception 'the settled visits cost the billing % these rows: %, instead of %', label, grown, history;
    end if;
  end loop;
  -- The badge reads nothing else in either organization: another organization's rows would cost both the same.
  small := pg_temp.measure(format(badge, pg_temp.org(2)))->'touched';
  if exists(select 1 from jsonb_each_text(small) cost(rel, touched) where touched::bigint > case rel when 'maintenance_due_work' then 20 else 10 end) then
    raise exception 'the billing badge of ten open visits reads %', small;
  end if;
  -- A search in the settled visits finds its jobs as one set. A check per visit would search an index for each of the 1,010.
  select sum(index_scans) into searches from pg_temp.table_reads();
  perform public.read_maintenance_billing_page(pg_temp.org(1),'Nirgends',true,1,50);
  select sum(index_scans) - searches into searches from pg_temp.table_reads();
  if searches > 100 then
    raise exception 'a search in the settled visits searches indexes % times', searches;
  end if;
end $$;
reset role;
rollback;
