-- Service-only entity searches of the pickers: projects, clock jobs, inventory
-- items, service cases and coverages. Each searches the whole organization in
-- the database and returns one page with a continuation, more than 1,000 rows
-- stay reachable in natural number order, filters apply before the page
-- boundary, `%` and `_` match literally, a foreign organization neither counts
-- nor matches, and browser roles cannot execute the readers.
-- Runs inside one transaction against the local stack and rolls back.
begin;
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('78000000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','options-owner@example.test','',now(),'{}','{"first_name":"Optionen","last_name":"Inhaber"}',now(),now()),
('78000000-0000-4000-8000-000000000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','options-worker@example.test','',now(),'{}','{"first_name":"Optionen","last_name":"Monteur"}',now(),now());
insert into public.organizations(id,name,admin_id,unique_code) values
('78000000-0000-4000-8000-000000000010','Entity options','78000000-0000-4000-8000-000000000001','OPTSQLA'),
('78000000-0000-4000-8000-000000000011','Other entity options','78000000-0000-4000-8000-000000000001','OPTSQLB');
insert into public.organization_members(organization_id,user_id,role) values
('78000000-0000-4000-8000-000000000010','78000000-0000-4000-8000-000000000002','employee');
insert into public.clients(id,organization_id,name) values
('78000000-0000-4000-8000-000000000020','78000000-0000-4000-8000-000000000010','Hauptkunde'),
('78000000-0000-4000-8000-000000000021','78000000-0000-4000-8000-000000000010','Nebenkunde 50%_'),
('78000000-0000-4000-8000-000000000022','78000000-0000-4000-8000-000000000011','Fremdkunde');
insert into public.client_sites(id,organization_id,client_id,name,is_primary,created_by) values
('78000000-0000-4000-8000-000000000030','78000000-0000-4000-8000-000000000010','78000000-0000-4000-8000-000000000020','Heizzentrale',true,'78000000-0000-4000-8000-000000000001'),
('78000000-0000-4000-8000-000000000031','78000000-0000-4000-8000-000000000010','78000000-0000-4000-8000-000000000021','Werkstatt',true,'78000000-0000-4000-8000-000000000001'),
('78000000-0000-4000-8000-000000000032','78000000-0000-4000-8000-000000000011','78000000-0000-4000-8000-000000000022','Fremdort',true,'78000000-0000-4000-8000-000000000001');

set local session_replication_role = replica;

-- Projects: PRJ-2026-1 .. PRJ-2026-1051 of the main customer; project 1051
-- has three finished jobs (closed), project 1050 one open job, project 1049 an
-- override `abgeschlossen`, project 1048 belongs to the second customer, and
-- one project carries no number. The foreign organization holds PRJ-2026-9999.
insert into public.projects(id,organization_id,name,project_number,client_id,created_by)
select md5('opt-project-'||n)::uuid,'78000000-0000-4000-8000-000000000010','Projekt '||n,'PRJ-2026-'||n,
  case when n=1048 then '78000000-0000-4000-8000-000000000021' else '78000000-0000-4000-8000-000000000020' end::uuid,
  '78000000-0000-4000-8000-000000000001'
from generate_series(1,1051) n;
update public.projects set status_override='abgeschlossen' where id=md5('opt-project-1049')::uuid;
update public.projects set site_id='78000000-0000-4000-8000-000000000030' where id=md5('opt-project-1047')::uuid;
insert into public.projects(id,organization_id,name,project_number,created_by) values
('78000000-0000-4000-8000-000000000040','78000000-0000-4000-8000-000000000010','Ohne Nummer',null,'78000000-0000-4000-8000-000000000001'),
('78000000-0000-4000-8000-000000000041','78000000-0000-4000-8000-000000000011','Fremdprojekt','PRJ-2026-9999','78000000-0000-4000-8000-000000000001');

-- Jobs: JOB-1 .. JOB-1051 open and unassigned; job 1 and job 2 are assigned
-- to the worker, job 2 has the worker's visit today and job 3 a visit of
-- another day; job 1051 is finished. Project jobs carry the counts above.
insert into public.jobs(id,organization_id,title,job_number,client_id,status,created_by)
select md5('opt-job-'||n)::uuid,'78000000-0000-4000-8000-000000000010','Auftrag '||lpad(n::text,4,'0'),'AUF-2026-'||n,
  '78000000-0000-4000-8000-000000000020',(case when n=1051 then 'fertig' else 'nicht_bearbeitet' end)::public.job_status,
  '78000000-0000-4000-8000-000000000001'
from generate_series(1,1051) n;
insert into public.jobs(id,organization_id,title,job_number,project_id,status,created_by)
select md5('opt-project-job-'||n)::uuid,'78000000-0000-4000-8000-000000000010','Projektarbeit '||n,'PJ-'||n,
  case when n<=3 then md5('opt-project-1051')::uuid else md5('opt-project-1050')::uuid end,
  (case when n<=3 then 'fertig' else 'nicht_bearbeitet' end)::public.job_status,'78000000-0000-4000-8000-000000000001'
from generate_series(1,4) n;
-- Order options: 1046 is cancelled, 1045 has only cancelled jobs, 1044 also
-- has a finished job, and 1043 has its own running state despite its job.
update public.projects set execution_state_override='cancelled' where id=md5('opt-project-1046')::uuid;
update public.projects set execution_state_override='in_progress' where id=md5('opt-project-1043')::uuid;
insert into public.jobs(organization_id,title,project_id,status,execution_state,created_by)
select '78000000-0000-4000-8000-000000000010','Montage',md5('opt-project-'||n)::uuid,
  status::public.job_status,state::public.work_execution_state,'78000000-0000-4000-8000-000000000001'
from (values
  (1045,'nicht_bearbeitet','cancelled'),(1045,'in_bearbeitung','cancelled'),
  (1044,'fertig','execution_complete'),(1044,'nicht_bearbeitet','cancelled'),
  (1043,'nicht_bearbeitet','cancelled')
) jobs(n,status,state);
insert into public.jobs(id,organization_id,title,job_number,status,created_by) values
('78000000-0000-4000-8000-000000000050','78000000-0000-4000-8000-000000000011','Fremdauftrag Auftrag','AUF-2026-1','nicht_bearbeitet','78000000-0000-4000-8000-000000000001');
insert into public.job_assignments(organization_id,job_id,user_id,assigned_by) values
('78000000-0000-4000-8000-000000000010',md5('opt-job-1')::uuid,'78000000-0000-4000-8000-000000000002','78000000-0000-4000-8000-000000000001'),
('78000000-0000-4000-8000-000000000010',md5('opt-job-2')::uuid,'78000000-0000-4000-8000-000000000002','78000000-0000-4000-8000-000000000001'),
-- Job 6 is the owner's own, never the worker's.
('78000000-0000-4000-8000-000000000010',md5('opt-job-6')::uuid,'78000000-0000-4000-8000-000000000001','78000000-0000-4000-8000-000000000001');
-- Clock order: five jobs about the same work. 2001 is the worker's job in progress,
-- 2002 and 2003 have the worker's next visits (12.10. timed, 11.10. all day),
-- 2004 is parked with a visit today, 2005 is in progress but not the worker's.
-- 2002 has the first title, so only its date can put it behind 2003.
insert into public.jobs(id,organization_id,title,job_number,client_id,status,execution_state,created_by)
select md5('opt-order-'||n)::uuid,'78000000-0000-4000-8000-000000000010',case when n=2 then 'Alte ' else '' end||'Heizkörper austauschen','AUF-2026-'||(2000+n),
  '78000000-0000-4000-8000-000000000020',
  (case when n in (1,5) then 'in_bearbeitung' when n=4 then 'geparkt' else 'nicht_bearbeitet' end)::public.job_status,
  (case when n in (1,5) then 'in_progress' else 'not_started' end)::public.work_execution_state,
  '78000000-0000-4000-8000-000000000001'
from generate_series(1,5) n;
insert into public.job_assignments(organization_id,job_id,user_id,assigned_by)
select '78000000-0000-4000-8000-000000000010',md5('opt-order-'||n)::uuid,'78000000-0000-4000-8000-000000000002','78000000-0000-4000-8000-000000000001'
from generate_series(1,4) n;
-- The membership created the worker's employee record; 0061 is a record without a login.
insert into public.employee_records(id,organization_id,user_id) values
('78000000-0000-4000-8000-000000000061','78000000-0000-4000-8000-000000000010',null);
insert into public.planning_occurrences(id,organization_id,job_id,entry_kind,time_kind,status,start_at,end_at) values
('78000000-0000-4000-8000-000000000070','78000000-0000-4000-8000-000000000010',md5('opt-job-2')::uuid,'job_visit','timed','scheduled','2026-10-09T08:00:00Z','2026-10-09T10:00:00Z'),
('78000000-0000-4000-8000-000000000071','78000000-0000-4000-8000-000000000010',md5('opt-job-3')::uuid,'job_visit','timed','scheduled','2026-10-10T08:00:00Z','2026-10-10T10:00:00Z'),
('78000000-0000-4000-8000-000000000072','78000000-0000-4000-8000-000000000010',md5('opt-job-4')::uuid,'job_visit','timed','scheduled','2026-10-09T08:00:00Z','2026-10-09T10:00:00Z');
insert into public.planning_occurrences(id,organization_id,job_id,entry_kind,time_kind,status,start_date,end_date_exclusive) values
('78000000-0000-4000-8000-000000000073','78000000-0000-4000-8000-000000000010',md5('opt-job-5')::uuid,'job_visit','all_day','scheduled','2026-10-08','2026-10-10');
insert into public.planning_occurrences(id,organization_id,job_id,entry_kind,time_kind,status,start_at,end_at) values
('78000000-0000-4000-8000-000000000074','78000000-0000-4000-8000-000000000010',md5('opt-order-2')::uuid,'job_visit','timed','scheduled','2026-10-12T06:00:00Z','2026-10-12T08:00:00Z'),
('78000000-0000-4000-8000-000000000076','78000000-0000-4000-8000-000000000010',md5('opt-order-4')::uuid,'job_visit','timed','scheduled','2026-10-09T06:00:00Z','2026-10-09T08:00:00Z');
insert into public.planning_occurrences(id,organization_id,job_id,entry_kind,time_kind,status,start_date,end_date_exclusive) values
('78000000-0000-4000-8000-000000000075','78000000-0000-4000-8000-000000000010',md5('opt-order-3')::uuid,'job_visit','all_day','scheduled','2026-10-11','2026-10-12');
insert into public.planning_occurrence_assignments(organization_id,occurrence_id,employee_record_id) values
('78000000-0000-4000-8000-000000000010','78000000-0000-4000-8000-000000000070',(select id from public.employee_records where organization_id='78000000-0000-4000-8000-000000000010' and user_id='78000000-0000-4000-8000-000000000002')),
('78000000-0000-4000-8000-000000000010','78000000-0000-4000-8000-000000000071',(select id from public.employee_records where organization_id='78000000-0000-4000-8000-000000000010' and user_id='78000000-0000-4000-8000-000000000002')),
('78000000-0000-4000-8000-000000000010','78000000-0000-4000-8000-000000000072','78000000-0000-4000-8000-000000000061'),
('78000000-0000-4000-8000-000000000010','78000000-0000-4000-8000-000000000073',(select id from public.employee_records where organization_id='78000000-0000-4000-8000-000000000010' and user_id='78000000-0000-4000-8000-000000000002')),
('78000000-0000-4000-8000-000000000010','78000000-0000-4000-8000-000000000074',(select id from public.employee_records where organization_id='78000000-0000-4000-8000-000000000010' and user_id='78000000-0000-4000-8000-000000000002')),
('78000000-0000-4000-8000-000000000010','78000000-0000-4000-8000-000000000075',(select id from public.employee_records where organization_id='78000000-0000-4000-8000-000000000010' and user_id='78000000-0000-4000-8000-000000000002')),
('78000000-0000-4000-8000-000000000010','78000000-0000-4000-8000-000000000076',(select id from public.employee_records where organization_id='78000000-0000-4000-8000-000000000010' and user_id='78000000-0000-4000-8000-000000000002'));

-- Inventory: 1,105 active items, one inactive, one with a literal `50%_`
-- name, one found only by its barcode; one foreign item.
insert into public.inventory_items(id,organization_id,name,item_type,unit,created_by)
select md5('opt-item-'||n)::uuid,'78000000-0000-4000-8000-000000000010','Artikel '||lpad(n::text,4,'0'),'material','piece','78000000-0000-4000-8000-000000000001'
from generate_series(1,1105) n;
insert into public.inventory_items(id,organization_id,name,item_type,unit,is_active,is_billable,internal_sku,created_by) values
('78000000-0000-4000-8000-000000000080','78000000-0000-4000-8000-000000000010','Inaktiver Artikel','material','piece',false,true,null,'78000000-0000-4000-8000-000000000001'),
('78000000-0000-4000-8000-000000000081','78000000-0000-4000-8000-000000000010','Rabatt 50%_ Ventil','material','meter',true,false,'SKU-81','78000000-0000-4000-8000-000000000001'),
('78000000-0000-4000-8000-000000000082','78000000-0000-4000-8000-000000000010','Rabatt 500 Ventil','material','piece',true,true,null,'78000000-0000-4000-8000-000000000001'),
('78000000-0000-4000-8000-000000000083','78000000-0000-4000-8000-000000000011','Fremdartikel','material','piece',true,true,null,'78000000-0000-4000-8000-000000000001');
insert into public.inventory_item_barcodes(organization_id,item_id,barcode_type,barcode_value) values
('78000000-0000-4000-8000-000000000010',md5('opt-item-7')::uuid,'ean','4001234567890');

-- Service cases: SRV-2026-1 .. 1051 at the main customer's site; case 1051
-- is resolved, case 1050 sits at the second customer.
insert into public.service_cases(id,organization_id,case_number,intake_type,client_id,site_id,original_statement,summary,status,resolution_note,created_by,updated_by)
select md5('opt-case-'||n)::uuid,'78000000-0000-4000-8000-000000000010','SRV-2026-'||n,'direct',
  case when n=1050 then '78000000-0000-4000-8000-000000000021' else '78000000-0000-4000-8000-000000000020' end::uuid,
  case when n=1050 then '78000000-0000-4000-8000-000000000031' else '78000000-0000-4000-8000-000000000030' end::uuid,
  'Meldung','Störung '||n,(case when n=1051 then 'resolved' else 'new' end)::public.service_case_status,case when n=1051 then 'Erledigt' end,
  '78000000-0000-4000-8000-000000000001','78000000-0000-4000-8000-000000000001'
from generate_series(1,1051) n;
insert into public.service_cases(id,organization_id,case_number,intake_type,client_id,site_id,original_statement,summary,created_by,updated_by) values
('78000000-0000-4000-8000-000000000090','78000000-0000-4000-8000-000000000011','SRV-2026-1','direct','78000000-0000-4000-8000-000000000022','78000000-0000-4000-8000-000000000032','Meldung','Fremde Störung','78000000-0000-4000-8000-000000000001','78000000-0000-4000-8000-000000000001');

-- Coverages: WDV-2026-1 .. 1051 at the main customer's site, coverage 1050 at
-- the second customer, coverage 1049 with a literal `50%_` reference.
insert into public.maintenance_coverages(id,organization_id,coverage_number,client_id,site_id,reference,created_by,updated_by)
select md5('opt-coverage-'||n)::uuid,'78000000-0000-4000-8000-000000000010','WDV-2026-'||n,
  case when n=1050 then '78000000-0000-4000-8000-000000000021' else '78000000-0000-4000-8000-000000000020' end::uuid,
  case when n=1050 then '78000000-0000-4000-8000-000000000031' else '78000000-0000-4000-8000-000000000030' end::uuid,
  case when n=1049 then 'Vertrag 50%_' when n=1048 then 'Vertrag 500' end,
  '78000000-0000-4000-8000-000000000001','78000000-0000-4000-8000-000000000001'
from generate_series(1,1051) n;
insert into public.maintenance_coverages(id,organization_id,coverage_number,client_id,site_id,created_by,updated_by) values
('78000000-0000-4000-8000-000000000095','78000000-0000-4000-8000-000000000011','WDV-2026-1','78000000-0000-4000-8000-000000000022','78000000-0000-4000-8000-000000000032','78000000-0000-4000-8000-000000000001','78000000-0000-4000-8000-000000000001');
set local session_replication_role = origin;

do $$ declare
  org uuid := '78000000-0000-4000-8000-000000000010';
  owner_id uuid := '78000000-0000-4000-8000-000000000001';
  worker uuid := '78000000-0000-4000-8000-000000000002';
  result jsonb; signature text; offset_value integer; seen integer := 0;
begin
  foreach signature in array array[
    'public.search_project_options(uuid,text,uuid,boolean,integer,uuid,boolean)',
    'public.search_clock_job_options(uuid,uuid,boolean,date,timestamptz,timestamptz,text,integer,uuid)',
    'public.search_inventory_item_options(uuid,text,integer)',
    'public.search_service_case_options(uuid,text,uuid,uuid,boolean,integer)',
    'public.search_coverage_options(uuid,text,uuid,uuid,integer)'
  ] loop
    if has_function_privilege('anon',signature,'execute') or has_function_privilege('authenticated',signature,'execute')
      or not has_function_privilege('service_role',signature,'execute') then
      raise exception 'option search grant mismatch: %',signature;
    end if;
  end loop;

  -- Projects: newest number first across the page boundary, the unnumbered last.
  result := public.search_project_options(org,'',null,false,0);
  if jsonb_array_length(result->'options') is distinct from 50 or not (result->>'hasMore')::boolean
    or result#>>'{options,0,projectNumber}' is distinct from 'PRJ-2026-1051' or result#>>'{options,49,projectNumber}' is distinct from 'PRJ-2026-1002' then
    raise exception 'project first page wrong: %',result#>>'{options,0,projectNumber}';
  end if;
  if result#>>'{options,0,clientName}' is distinct from 'Hauptkunde' or (result#>>'{options,0,jobCount}')::int is distinct from 3
    or (result#>>'{options,0,completedJobCount}')::int is distinct from 3 then raise exception 'project counts or customer lost'; end if;
  if result#>>'{options,5,projectNumber}' is distinct from 'PRJ-2026-1046'
    or result#>>'{options,6,projectNumber}' is distinct from 'PRJ-2026-1045' then
    raise exception 'default project search lost cancelled projects';
  end if;
  result := public.search_project_options(org, p_exclude_cancelled => true);
  if jsonb_array_length(result->'options') is distinct from 50 or (result->>'hasMore') is distinct from 'true'
    or result#>>'{options,49,projectNumber}' is distinct from 'PRJ-2026-1000' then
    raise exception 'order search must exclude cancelled projects before the page boundary';
  end if;
  if (select array_agg(item.value->>'projectNumber' order by item.position)
      from jsonb_array_elements(result->'options') with ordinality item(value,position) where item.position <= 7)
    is distinct from array['PRJ-2026-1051','PRJ-2026-1050','PRJ-2026-1049','PRJ-2026-1048',
      'PRJ-2026-1047','PRJ-2026-1044','PRJ-2026-1043'] then
    raise exception 'order search must skip only cancelled projects and keep finished, open, mixed and overridden work';
  end if;
  result := public.search_project_options(org,'',null,false,1050);
  if jsonb_array_length(result->'options') is distinct from 2 or (result->>'hasMore')::boolean
    or result#>>'{options,0,projectNumber}' is distinct from 'PRJ-2026-1' or result#>>'{options,1,name}' is distinct from 'Ohne Nummer' then
    raise exception 'project last page wrong: %',result->'options';
  end if;
  -- Open only: the closed project 1051 and the override 1049 drop before the page boundary.
  result := public.search_project_options(org,'',null,true,0);
  if jsonb_array_length(result->'options') is distinct from 50 or result#>>'{options,0,projectNumber}' is distinct from 'PRJ-2026-1050'
    or result#>>'{options,1,projectNumber}' is distinct from 'PRJ-2026-1048' then raise exception 'open projects wrong'; end if;
  -- Customer filter keeps projects without a customer and drops the other customer's.
  result := public.search_project_options(org,'',  '78000000-0000-4000-8000-000000000021',false,0);
  if jsonb_array_length(result->'options') is distinct from 2 or result#>>'{options,0,projectNumber}' is distinct from 'PRJ-2026-1048'
    or result#>>'{options,1,name}' is distinct from 'Ohne Nummer' then raise exception 'project customer filter wrong'; end if;
  result := public.search_project_options(org,'nebenkunde 50%_',null,false,0);
  if jsonb_array_length(result->'options') is distinct from 1 then raise exception 'project search by customer name failed'; end if;
  -- A site filter keeps only the projects at that site.
  result := public.search_project_options(org,'',null,false,0,'78000000-0000-4000-8000-000000000030');
  if jsonb_array_length(result->'options') is distinct from 1 or result#>>'{options,0,siteId}' is distinct from '78000000-0000-4000-8000-000000000030' then raise exception 'project site filter wrong'; end if;
  result := public.search_project_options(org,'9999',null,false,0);
  if jsonb_array_length(result->'options') is distinct from 0 then raise exception 'project search leaked a foreign project'; end if;

  -- Clock jobs: the worker sees the assigned open jobs, never a parked one: own job in
  -- progress, today's own visit, the next own visits by date, then the other own jobs.
  result := public.search_clock_job_options(org,worker,false,'2026-10-09','2026-10-08T22:00:00Z','2026-10-09T22:00:00Z','',50,null);
  if (select array_agg(item.value->>'jobNumber' order by item.position) from jsonb_array_elements(result->'options') with ordinality item(value,position))
    is distinct from array['AUF-2026-2001','AUF-2026-2','AUF-2026-2003','AUF-2026-2002','AUF-2026-1']
    or (select array_agg(item.value->>'group' order by item.position) from jsonb_array_elements(result->'options') with ordinality item(value,position))
    is distinct from array['in_progress','today','upcoming','upcoming','own']
    or result#>>'{options,2,nextVisitDate}' is distinct from '2026-10-11' or result#>>'{options,3,nextVisitDate}' is distinct from '2026-10-12'
    or not (result#>>'{options,1,plannedToday}')::boolean then
    raise exception 'worker clock order wrong: %',result->'options';
  end if;
  result := public.search_clock_job_options(org,worker,false,'2026-10-09','2026-10-08T22:00:00Z','2026-10-09T22:00:00Z','Heizkörper',2,null);
  if (select array_agg(item.value->>'jobNumber' order by item.position) from jsonb_array_elements(result->'options') with ordinality item(value,position))
    is distinct from array['AUF-2026-2001','AUF-2026-2003'] or not (result->>'hasMore')::boolean then
    raise exception 'clock order not applied before the page boundary: %',result->'options';
  end if;
  -- An office role gets the same own groups first (another worker's visit and
  -- another job in progress do not count), then everyone else's jobs by title.
  result := public.search_clock_job_options(org,worker,true,'2026-10-09','2026-10-08T22:00:00Z','2026-10-09T22:00:00Z','',50,null);
  if (select array_agg(item.value->>'jobNumber' order by item.position) from jsonb_array_elements(result->'options') with ordinality item(value,position))[1:8]
    is distinct from array['AUF-2026-2001','AUF-2026-2','AUF-2026-5','AUF-2026-3','AUF-2026-2003','AUF-2026-2002','AUF-2026-1','AUF-2026-4']
    or result#>>'{options,7,group}' is distinct from 'other' or not (result->>'hasMore')::boolean then
    raise exception 'manager clock ranking wrong: %',result->'options';
  end if;
  result := public.search_clock_job_options(org,worker,true,'2026-10-09','2026-10-08T22:00:00Z','2026-10-09T22:00:00Z','Heizkörper',50,null);
  if (select array_agg(item.value->>'jobNumber' order by item.position) from jsonb_array_elements(result->'options') with ordinality item(value,position))
    is distinct from array['AUF-2026-2001','AUF-2026-2003','AUF-2026-2002','AUF-2026-2005'] then
    raise exception 'manager clock search lists a parked job or misorders: %',result->'options';
  end if;
  result := public.search_clock_job_options(org,worker,true,'2026-10-09','2026-10-08T22:00:00Z','2026-10-09T22:00:00Z','',1000,null);
  if jsonb_array_length(result->'options') is distinct from 1000 or not (result->>'hasMore')::boolean then raise exception 'clock limit wrong'; end if;
  result := public.search_clock_job_options(org,worker,true,'2026-10-09','2026-10-08T22:00:00Z','2026-10-09T22:00:00Z','AUF-2026-1051',50,md5('opt-job-1051')::uuid);
  if jsonb_array_length(result->'options') is distinct from 0 or result#>>'{selected,jobNumber}' is distinct from 'AUF-2026-1051' then
    raise exception 'finished job listed or selected job lost';
  end if;
  result := public.search_clock_job_options(org,worker,false,'2026-10-09','2026-10-08T22:00:00Z','2026-10-09T22:00:00Z','',50,md5('opt-job-9')::uuid);
  if result->'selected' is distinct from 'null'::jsonb then raise exception 'worker sees an unassigned selected job'; end if;
  result := public.search_clock_job_options(org,worker,true,'2026-10-09','2026-10-08T22:00:00Z','2026-10-09T22:00:00Z','fremdauftrag',50,null);
  if jsonb_array_length(result->'options') is distinct from 0 then raise exception 'clock search leaked a foreign job'; end if;
  result := public.search_clock_job_options(org,worker,true,'2026-10-09','2026-10-08T22:00:00Z','2026-10-09T22:00:00Z','',50,'78000000-0000-4000-8000-000000000050');
  if result->'selected' is distinct from 'null'::jsonb then raise exception 'clock selection leaked a foreign job'; end if;
  -- The search runs over title, description, number, project and customer as one text, in any case, and takes `%` literally.
  result := public.search_clock_job_options(org,worker,true,'2026-10-09','2026-10-08T22:00:00Z','2026-10-09T22:00:00Z','KÖRPER austauschen auf-2026-2005 haupt',50,null);
  if jsonb_array_length(result->'options') is distinct from 1 or result#>>'{options,0,clientName}' is distinct from 'Hauptkunde' then
    raise exception 'clock search across number and customer failed: %',result->'options';
  end if;
  result := public.search_clock_job_options(org,worker,true,'2026-10-09','2026-10-08T22:00:00Z','2026-10-09T22:00:00Z','projekt 1050',50,null);
  if jsonb_array_length(result->'options') is distinct from 1 or result#>>'{options,0,jobNumber}' is distinct from 'PJ-4'
    or result#>>'{options,0,projectName}' is distinct from 'Projekt 1050' or result#>'{options,0,clientName}' is distinct from 'null'::jsonb then
    raise exception 'clock search by project failed: %',result->'options';
  end if;
  result := public.search_clock_job_options(org,worker,true,'2026-10-09','2026-10-08T22:00:00Z','2026-10-09T22:00:00Z','%',50,null);
  if jsonb_array_length(result->'options') is distinct from 0 then raise exception 'clock search read a wildcard'; end if;
  -- A running job that was parked or finished meanwhile is still the selected one, with its group, but no option.
  result := public.search_clock_job_options(org,worker,false,'2026-10-09','2026-10-08T22:00:00Z','2026-10-09T22:00:00Z','2004',50,md5('opt-order-4')::uuid);
  if jsonb_array_length(result->'options') is distinct from 0 or result->'selected' is distinct from jsonb_build_object(
      'id',md5('opt-order-4')::uuid,'title','Heizkörper austauschen','description',null,'jobNumber','AUF-2026-2004','status','geparkt',
      'projectName',null,'clientName','Hauptkunde','plannedToday',true,'group','today','nextVisitDate',null) then
    raise exception 'the parked selected job is an option or lost its facts: %',result;
  end if;

  -- Inventory: name order, inactive excluded, literal `%_`, barcode, more than 1,000 reachable.
  result := public.search_inventory_item_options(org,'',0);
  if jsonb_array_length(result->'options') is distinct from 50 or not (result->>'hasMore')::boolean or result#>>'{options,0,name}' is distinct from 'Artikel 0001' then
    raise exception 'inventory first page wrong';
  end if;
  result := public.search_inventory_item_options(org,'',1100);
  if jsonb_array_length(result->'options') is distinct from 7 or (result->>'hasMore')::boolean then
    raise exception 'inventory last page wrong: %',result->'options';
  end if;
  result := public.search_inventory_item_options(org,'50%_',0);
  if jsonb_array_length(result->'options') is distinct from 1 or result#>>'{options,0,unit}' is distinct from 'meter' or (result#>>'{options,0,isBillable}')::boolean
    or result#>>'{options,0,internalSku}' is distinct from 'SKU-81' then raise exception 'inventory literal search wrong'; end if;
  result := public.search_inventory_item_options(org,'4001234',0);
  if jsonb_array_length(result->'options') is distinct from 1 or result#>>'{options,0,name}' is distinct from 'Artikel 0007' then raise exception 'barcode search failed'; end if;
  result := public.search_inventory_item_options(org,'artikel',0);
  if exists(select 1 from jsonb_array_elements(result->'options') option where option->>'name' in ('Inaktiver Artikel','Fremdartikel')) then
    raise exception 'inactive or foreign item listed';
  end if;

  -- Service cases: natural number order across the page boundary.
  result := public.search_service_case_options(org,'',null,null,false,0);
  if jsonb_array_length(result->'options') is distinct from 50 or result#>>'{options,0,caseNumber}' is distinct from 'SRV-2026-1'
    or result#>>'{options,49,caseNumber}' is distinct from 'SRV-2026-50' then raise exception 'case first page wrong'; end if;
  for offset_value in 0..1050 by 50 loop
    result := public.search_service_case_options(org,'',null,null,false,offset_value);
    seen := seen + jsonb_array_length(result->'options');
  end loop;
  if seen is distinct from 1051 then raise exception 'cases unreachable: %',seen; end if;
  result := public.search_service_case_options(org,'',null,null,false,1000);
  if result#>>'{options,0,caseNumber}' is distinct from 'SRV-2026-1001' or result#>>'{options,49,caseNumber}' is distinct from 'SRV-2026-1050' or not (result->>'hasMore')::boolean then
    raise exception 'case natural order wrong at the boundary';
  end if;
  result := public.search_service_case_options(org,'','78000000-0000-4000-8000-000000000020','78000000-0000-4000-8000-000000000030',true,1000);
  if jsonb_array_length(result->'options') is distinct from 49 or result#>>'{options,48,caseNumber}' is distinct from 'SRV-2026-1049' then
    raise exception 'case customer, site or open filter wrong';
  end if;
  result := public.search_service_case_options(org,'störung 105',null,null,false,0);
  if jsonb_array_length(result->'options') is distinct from 3 then raise exception 'case search wrong'; end if;

  -- Coverages: customer and site filter, literal search, no foreign rows.
  result := public.search_coverage_options(org,'','78000000-0000-4000-8000-000000000021','78000000-0000-4000-8000-000000000031',0);
  if jsonb_array_length(result->'options') is distinct from 1 or result#>>'{options,0,coverageNumber}' is distinct from 'WDV-2026-1050' then
    raise exception 'coverage filter wrong';
  end if;
  result := public.search_coverage_options(org,'50%_',null,null,0);
  if jsonb_array_length(result->'options') is distinct from 1 or result#>>'{options,0,coverageNumber}' is distinct from 'WDV-2026-1049' then
    raise exception 'coverage literal search wrong';
  end if;
  result := public.search_coverage_options(org,'',null,null,1001);
  if jsonb_array_length(result->'options') is distinct from 50 or (result->>'hasMore')::boolean or result#>>'{options,49,coverageNumber}' is distinct from 'WDV-2026-1051' then
    raise exception 'coverage last page wrong';
  end if;
  result := public.search_coverage_options('78000000-0000-4000-8000-000000000011','',null,null,0);
  if jsonb_array_length(result->'options') is distinct from 1 then raise exception 'coverage tenant scope wrong'; end if;
end $$;

-- A browser role cannot call a reader at all.
set local role authenticated;
do $$ begin
  perform public.search_project_options('78000000-0000-4000-8000-000000000010');
  raise exception 'authenticated executed search_project_options';
exception when insufficient_privilege then null;
end $$;
reset role;
rollback;
