-- Service-only page readers: complete filtering/counting before page selection.
begin;
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('74000000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','lists-owner@example.test','',now(),'{}','{"first_name":"Lists","last_name":"Owner"}',now(),now()),
('74000000-0000-4000-8000-000000000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','lists-worker@example.test','',now(),'{}','{"first_name":"Lists","last_name":"Worker"}',now(),now());
set local role service_role;
insert into public.organizations(id,name,admin_id,unique_code) values
('74000000-0000-4000-8000-000000000010','List pages','74000000-0000-4000-8000-000000000001','LISTSQLA'),
('74000000-0000-4000-8000-000000000011','Other list pages','74000000-0000-4000-8000-000000000001','LISTSQLB');
insert into public.organization_members(organization_id,user_id,role) values ('74000000-0000-4000-8000-000000000010','74000000-0000-4000-8000-000000000002','employee');
insert into public.clients(id,organization_id,name) select md5('list-client-'||number)::uuid,'74000000-0000-4000-8000-000000000010','Kunde '||lpad(number::text,4,'0') from generate_series(1,1051) number;
insert into public.clients(id,organization_id,name) values ('74000000-0000-4000-8000-000000000099','74000000-0000-4000-8000-000000000011','Foreign');
insert into public.client_contacts(client_id,organization_id,name) values(md5('list-client-1051')::uuid,'74000000-0000-4000-8000-000000000010','Später Ansprechpartner 50%_');
insert into public.client_sites(client_id,organization_id,name,street,postal_code,city) values(md5('list-client-1050')::uuid,'74000000-0000-4000-8000-000000000010','Werkstatt','Nebenstraße','12345','Suchstadt');
insert into public.projects(id,organization_id,name,project_number,created_by) values('74000000-0000-4000-8000-000000000020','74000000-0000-4000-8000-000000000010','Projekt','PAGE-P','74000000-0000-4000-8000-000000000001');
insert into public.jobs(id,organization_id,title,job_number,created_by,client_id)
select md5('list-job-'||number)::uuid,'74000000-0000-4000-8000-000000000010','Auftrag '||lpad(number::text,4,'0'),'PAGE-'||number,'74000000-0000-4000-8000-000000000001',md5('list-client-'||number)::uuid from generate_series(1,1051) number;
insert into public.jobs(id,organization_id,title,job_number,created_by,project_id)
select md5('list-child-'||number)::uuid,'74000000-0000-4000-8000-000000000010','Projektarbeit '||number,'CHILD-'||number,'74000000-0000-4000-8000-000000000001','74000000-0000-4000-8000-000000000020' from generate_series(1,55) number;
insert into public.job_assignments(organization_id,job_id,user_id,assigned_by) values
('74000000-0000-4000-8000-000000000010',md5('list-child-55')::uuid,'74000000-0000-4000-8000-000000000002','74000000-0000-4000-8000-000000000001');
insert into public.documents(id,organization_id,storage_path,original_file_name,display_name,size_bytes,uploaded_by)
select md5('list-doc-'||number)::uuid,'74000000-0000-4000-8000-000000000010','74000000-0000-4000-8000-000000000010/list-page/'||number,'file.txt','Datei '||lpad(number::text,4,'0'),1,'74000000-0000-4000-8000-000000000001' from generate_series(1,1051) number;
insert into public.document_links(organization_id,document_id,client_id,created_by)
select '74000000-0000-4000-8000-000000000010',md5('list-doc-'||number)::uuid,md5('list-client-'||number)::uuid,'74000000-0000-4000-8000-000000000001' from generate_series(1,1050) number;

do $$ declare
  org_id uuid := '74000000-0000-4000-8000-000000000010';
  owner_id uuid := '74000000-0000-4000-8000-000000000001';
  worker_id uuid := '74000000-0000-4000-8000-000000000002';
  query jsonb := '{"page":1,"pageSize":50,"search":"","status":"alle","entryType":"alle","clientIds":[],"employeeIds":[],"dateFrom":"","dateTo":"","sort":"bezeichnung","direction":"asc","enabled":true}';
  result jsonb; next_result jsonb; signature text; variant jsonb;
begin
  foreach signature in array array['public.list_customer_page(uuid,text,integer,integer)','public.list_job_entries_page(uuid,uuid,boolean,jsonb)','public.list_project_job_page(uuid,uuid,boolean,uuid,integer,integer)','public.list_document_page(uuid,jsonb)','public.list_request_page(uuid,text,text,text[],integer,integer)'] loop
    if has_function_privilege('anon',signature,'execute') or has_function_privilege('authenticated',signature,'execute') or not has_function_privilege('service_role',signature,'execute') then raise exception 'page RPC grant mismatch: %',signature; end if;
  end loop;
  result := public.list_customer_page(org_id,'',1,50);
  if jsonb_array_length(result->'clients') is distinct from 50 or result->'ids' is distinct from(select jsonb_agg(value->'id') from jsonb_array_elements(result->'clients')) then raise exception 'customer row payload is not the ordered bounded id page'; end if;
  if exists(select 1 from jsonb_array_elements(result->'clients') client where client->>'organizationId'<>org_id::text or not (client ?& array['id','organizationId','name','clientType','customerNumber','email','phone','address','notes','createdAt','updatedAt'])) then raise exception 'customer payload scope or shape changed'; end if;
  result := public.list_customer_page(org_id,'',22,50);
  if (result->>'total')::int is distinct from 1051 or jsonb_array_length(result->'ids') is distinct from 1 then raise exception 'customer last page or global count incomplete: %',result; end if;
  if jsonb_array_length(result->'clients') is distinct from 1 or result#>>'{clients,0,name}' is distinct from 'Kunde 1051' then raise exception 'customer tail row hydration lost'; end if;
  result := public.list_customer_page(org_id,'50%_',1,50);
  if result->'ids' is distinct from jsonb_build_array(md5('list-client-1051')::uuid) then raise exception 'literal contact search missed tail'; end if;
  if result#>>'{clients,0,id}' is distinct from md5('list-client-1051')::uuid::text then raise exception 'customer contact match payload lost'; end if;
  result := public.list_customer_page(org_id,'Nebenstraße 12345 Suchstadt',1,50);
  if result->'ids' is distinct from jsonb_build_array(md5('list-client-1050')::uuid) then raise exception 'site address search missed tail'; end if;
  result := public.list_customer_page(org_id,'Foreign',1,50);
  if (result->>'total')::int is distinct from 0 or result->'clients' is distinct from '[]'::jsonb then raise exception 'customer tenant leaked'; end if;
  result := public.list_job_entries_page(org_id,owner_id,true,jsonb_build_object('active',query));
  next_result := public.list_job_entries_page(org_id,owner_id,true,jsonb_build_object('active',query||'{"page":2}'));
  if (result#>>'{active,total}')::int is distinct from 1052 or jsonb_array_length(result#>'{active,entries}') is distinct from 50 then raise exception 'unified parent totals/page wrong'; end if;
  if exists(select 1 from jsonb_array_elements(result#>'{active,entries}') a join jsonb_array_elements(next_result#>'{active,entries}') b on a->>'id'=b->>'id') then raise exception 'parent pages overlap'; end if;
  result := public.list_job_entries_page(org_id,owner_id,true,jsonb_build_object('active',query||'{"search":"Projektarbeit 55"}'));
  if (result#>>'{active,total}')::int is distinct from 1 or result#>>'{active,entries,0,id}' is distinct from '74000000-0000-4000-8000-000000000020' or (result#>>'{active,entries,0,jobCount}')::int is distinct from 55 then raise exception 'child search lost grouping or full aggregate'; end if;
  result := public.list_job_entries_page(org_id,worker_id,false,jsonb_build_object('active',query));
  if (result#>>'{active,total}')::int is distinct from 1 or (result#>>'{active,entries,0,jobCount}')::int is distinct from 1 then raise exception 'employee scope leaked hidden jobs'; end if;
  -- „ohne Termin“ (`undated`, WerkFlow KI's auftraege_finden): only entries without a date, in the caller's
  -- organization and scope. Every job and the project here have none until job 1 gets one.
  insert into public.jobs(id,organization_id,title,created_by) values(md5('list-foreign-undated')::uuid,'74000000-0000-4000-8000-000000000011','Fremd ohne Termin',owner_id);
  update public.jobs set planned_date=date '2037-01-15' where id=md5('list-job-1')::uuid;
  result := public.list_job_entries_page(org_id,owner_id,true,jsonb_build_object('active',query||'{"undated":true,"pageSize":100}'));
  if (result#>>'{active,total}')::int is distinct from 1051 then raise exception 'undated kept the dated job or counted another organization: %',result#>>'{active,total}'; end if;
  if exists(select 1 from jsonb_array_elements(result#>'{active,entries}') entry where entry->>'id'=md5('list-job-1')::uuid::text) then raise exception 'undated listed the dated job'; end if;
  result := public.list_job_entries_page(org_id,owner_id,true,jsonb_build_object('active',query));
  if (result#>>'{active,total}')::int is distinct from 1052 then raise exception 'a query without undated lost the dated job'; end if;
  result := public.list_job_entries_page(org_id,worker_id,false,jsonb_build_object('active',query||'{"undated":true}'));
  if (result#>>'{active,total}')::int is distinct from 1 then raise exception 'undated widened the employee scope'; end if;
  -- „Ohne Termin“ in the list: a project counts by its own planned start although a job in it has a date, a job in it
  -- never counts by itself, and parked or finished work without a date stays in its own section.
  update public.jobs set planned_date=date '2037-01-16' where id=md5('list-child-1')::uuid;
  insert into public.projects(id,organization_id,name,created_by,planned_start_date) values(md5('undated-dated-project')::uuid,org_id,'Undatiert Projekt mit Beginn',owner_id,date '2037-01-17');
  insert into public.jobs(id,organization_id,title,created_by,status,execution_state) values
    (md5('undated-open')::uuid,org_id,'Undatiert offen',owner_id,'nicht_bearbeitet',null),
    (md5('undated-parked')::uuid,org_id,'Undatiert geparkt',owner_id,'geparkt',null),
    (md5('undated-complete')::uuid,org_id,'Undatiert fertig',owner_id,'fertig','execution_complete'),
    (md5('undated-handed')::uuid,org_id,'Undatiert übergeben',owner_id,'fertig','handed_over'),
    (md5('undated-cancelled')::uuid,org_id,'Undatiert storniert',owner_id,'fertig','cancelled');
  result := public.list_job_entries_page(org_id,owner_id,true,jsonb_build_object('active',query||'{"undated":true,"search":"Undatiert"}'));
  if result#>'{active,entries}' is null or (select jsonb_agg(entry->'id') from jsonb_array_elements(result#>'{active,entries}') entry) is distinct from jsonb_build_array(md5('undated-open')::uuid) or (result#>>'{active,total}')::int is distinct from 1 then raise exception 'undated listed or counted dated, parked or finished work: %',result#>'{active}'; end if;
  result := public.list_job_entries_page(org_id,owner_id,true,jsonb_build_object('active',query||'{"undated":true,"entryType":"projekte"}'));
  if (select jsonb_agg(entry->'id') from jsonb_array_elements(result#>'{active,entries}') entry) is distinct from jsonb_build_array('74000000-0000-4000-8000-000000000020'::uuid) then raise exception 'undated lost the project with a dated job: %',result#>'{active}'; end if;
  result := public.list_job_entries_page(org_id,owner_id,true,jsonb_build_object('active',query||'{"undated":true,"entryType":"jobs"}'));
  next_result := public.list_job_entries_page(org_id,owner_id,true,jsonb_build_object('active',query||'{"undated":true,"entryType":"jobs","enabled":false}'));
  if (result#>>'{active,total}')::int is distinct from 1051 or next_result#>'{active,total}' is distinct from result#>'{active,total}' then raise exception 'undated jobs differ between the list and its count: %, %',result#>'{active,total}',next_result#>'{active,total}'; end if;
  -- The office's list carries that count for every query of the active section, so it equals the list „Planen“ opens.
  result := public.list_job_entries_page(org_id,owner_id,true,jsonb_build_object('active',query||'{"undated":true}'));
  if (result#>>'{active,total}')::int is distinct from 1052 then raise exception 'the undated fixture changed: %',result#>'{active,total}'; end if;
  foreach variant in array array['{}','{"page":2}','{"search":"Undatiert"}','{"entryType":"projekte"}','{"status":"in_progress"}','{"undated":true}','{"dateFrom":"2037-01-01"}','{"enabled":false}']::jsonb[] loop
    next_result := public.list_job_entries_page(org_id,owner_id,true,jsonb_build_object('active',query||variant));
    if next_result#>'{active,statusCounts,undated}' is distinct from result#>'{active,total}' then raise exception 'the undated count followed the query %: %',variant,next_result#>'{active,statusCounts}'; end if;
  end loop;
  next_result := public.list_job_entries_page('74000000-0000-4000-8000-000000000011',owner_id,true,jsonb_build_object('active',query));
  if (next_result#>>'{active,statusCounts,undated}')::int is distinct from 1 then raise exception 'the undated count crossed the organization: %',next_result#>'{active,statusCounts}'; end if;
  next_result := public.list_job_entries_page(org_id,owner_id,true,jsonb_build_object('parked',query,'archived',query));
  if next_result#>'{parked,statusCounts}' ? 'undated' or next_result#>'{archived,statusCounts}' ? 'undated' then raise exception 'another section counts undated work: %',next_result; end if;
  next_result := public.list_job_entries_page(org_id,worker_id,false,jsonb_build_object('active',query));
  if (next_result#>'{active,statusCounts}' ? 'undated') is distinct from false then raise exception 'an employee received the office count: %',next_result#>'{active,statusCounts}'; end if;
  delete from public.jobs where id in(md5('undated-open')::uuid,md5('undated-parked')::uuid,md5('undated-complete')::uuid,md5('undated-handed')::uuid,md5('undated-cancelled')::uuid);
  delete from public.projects where id=md5('undated-dated-project')::uuid;
  update public.jobs set planned_date=null where id=md5('list-child-1')::uuid;
  -- `withClient` (the KI start's customer card): the project has no customer of its own, every job has one.
  result := public.list_job_entries_page(org_id,owner_id,true,jsonb_build_object('active',query||'{"withClient":true,"sort":"datum","direction":"asc","pageSize":1}'));
  if (result#>>'{active,total}')::int is distinct from 1051 or result#>>'{active,entries,0,id}' is distinct from md5('list-job-1')::uuid::text then raise exception 'withClient kept the project without a customer or lost the dated job: %',result#>'{active}'; end if;
  update public.jobs set planned_date=null where id=md5('list-job-1')::uuid;
  delete from public.jobs where id=md5('list-foreign-undated')::uuid;
  result := public.list_project_job_page(org_id,owner_id,true,'74000000-0000-4000-8000-000000000020',2,50);
  if (result->>'total')::int is distinct from 55 or jsonb_array_length(result->'ids') is distinct from 5 then raise exception 'project child page incomplete'; end if;
  result := public.list_project_job_page(org_id,worker_id,false,'74000000-0000-4000-8000-000000000020',1,50);
  if result->'ids' is distinct from jsonb_build_array(md5('list-child-55')::uuid) then raise exception 'project child role scope leaked'; end if;
  result := public.list_document_page(org_id,'{"view":"all","sort":"name","linkFilter":"unlinked","page":1,"pageSize":50}');
  if result->'ids' is distinct from jsonb_build_array(md5('list-doc-1051')::uuid) then raise exception 'unlinked filter stopped at 1000 links'; end if;
  result := public.list_document_page(org_id,'{"view":"clients","sort":"name","page":21,"pageSize":50}');
  if (result->>'total')::int is distinct from 1050 or jsonb_array_length(result->'ids') is distinct from 50 then raise exception 'linked document last page incomplete'; end if;
end $$;
-- Equal sort values must preserve newest-created-first across the page boundary.
-- Hashed identities deliberately differ from creation order.
insert into public.jobs(id,organization_id,title,created_by,planned_date,created_at)
select md5('sort-null-'||number)::uuid,'74000000-0000-4000-8000-000000000010','Sort Null '||number,
  '74000000-0000-4000-8000-000000000001',null,'2026-01-01T00:00:00Z'::timestamptz + number * interval '1 second'
from generate_series(1,55) number;
insert into public.jobs(id,organization_id,title,created_by,planned_date,created_at)
select md5('sort-date-'||number)::uuid,'74000000-0000-4000-8000-000000000010','Sort Date '||number,
  '74000000-0000-4000-8000-000000000001','2026-09-08','2026-01-01T00:00:00Z'::timestamptz + number * interval '1 second'
from generate_series(1,55) number;
insert into public.projects(id,organization_id,name,created_by,planned_start_date,created_at)
select md5('sort-project-'||number)::uuid,'74000000-0000-4000-8000-000000000010','Sort Project '||number,
  '74000000-0000-4000-8000-000000000001','2026-09-08','2026-01-01T00:00:00Z'::timestamptz + number * interval '1 second'
from generate_series(1,55) number;

do $$ declare
  example record; direction text; page_number integer; result jsonb;
  query jsonb := '{"pageSize":50,"status":"alle","entryType":"alle","clientIds":[],"employeeIds":[],"dateFrom":"","dateTo":"","sort":"datum","enabled":true}';
begin
  for example in select * from (values ('Sort Null','sort-null-'),('Sort Date','sort-date-'),('Sort Project','sort-project-')) cases(search,prefix) loop
    foreach direction in array array['asc','desc'] loop
      for page_number in 1..2 loop
        result := public.list_job_entries_page('74000000-0000-4000-8000-000000000010','74000000-0000-4000-8000-000000000001',true,
          jsonb_build_object('active',query||jsonb_build_object('search',example.search,'direction',direction,'page',page_number)));
        if (result#>>'{active,total}')::int is distinct from 55 or jsonb_array_length(result#>'{active,entries}') is distinct from(case when page_number=1 then 50 else 5 end) then
          raise exception 'equal-date total/page incorrect for %',example.search;
        end if;
        if exists(select 1 from jsonb_array_elements(result#>'{active,entries}') with ordinality listed(entry,position)
          where entry->>'id'<>md5(example.prefix||(56-(page_number-1)*50-position)::text)::uuid::text) then
          raise exception 'equal-date creation order changed across page % for % (%)',page_number,example.search,direction;
        end if;
      end loop;
    end loop;
  end loop;
end $$;

-- Identical timestamps still need a stable final key.
insert into public.jobs(id,organization_id,title,created_by,created_at) values
('74000000-0000-4000-8000-000000000082','74000000-0000-4000-8000-000000000010','Sort Same Timestamp','74000000-0000-4000-8000-000000000001','2026-01-01'),
('74000000-0000-4000-8000-000000000081','74000000-0000-4000-8000-000000000010','Sort Same Timestamp','74000000-0000-4000-8000-000000000001','2026-01-01');
do $$ declare result jsonb;
begin
  result := public.list_job_entries_page('74000000-0000-4000-8000-000000000010','74000000-0000-4000-8000-000000000001',true,
    '{"active":{"page":1,"pageSize":50,"search":"Sort Same Timestamp","sort":"datum","direction":"desc"}}');
  if result#>>'{active,entries,0,id}' is distinct from '74000000-0000-4000-8000-000000000081' or result#>>'{active,entries,1,id}' is distinct from '74000000-0000-4000-8000-000000000082' then
    raise exception 'identical creation timestamps lost deterministic identity order';
  end if;
end $$;

-- The "Nr." sort orders record numbers by year, then by the numeric sequence,
-- across the page boundary; a number outside the form sorts last ascending and
-- first descending.
insert into public.jobs(id,organization_id,title,job_number,created_by)
select md5('natural-job-'||number)::uuid,'74000000-0000-4000-8000-000000000010','Naturnummer '||number,number,'74000000-0000-4000-8000-000000000001'
from unnest(array['AUF-2026-1000','AUF-2026-101','ALT-7','AUF-2026-100','AUF-2025-1200','AUF-2026-099']) number;
do $$ declare
  expected text[] := array['AUF-2025-1200','AUF-2026-099','AUF-2026-100','AUF-2026-101','AUF-2026-1000','ALT-7'];
  direction text; page_number integer; position integer; result jsonb;
begin
  foreach direction in array array['asc','desc'] loop
    for page_number in 1..3 loop
      result := public.list_job_entries_page('74000000-0000-4000-8000-000000000010','74000000-0000-4000-8000-000000000001',true,
        jsonb_build_object('active',jsonb_build_object('page',page_number,'pageSize',2,'search','Naturnummer','sort','nr','direction',direction)));
      for position in 1..2 loop
        if result#>>array['active','entries',(position-1)::text,'id'] is distinct from md5('natural-job-'||expected[case when direction='asc' then page_number*2-2+position else 7-(page_number*2-2+position) end])::uuid::text then
          raise exception 'job numbers do not sort naturally on page % (%)',page_number,direction;
        end if;
      end loop;
    end loop;
  end loop;
end $$;

-- A project without an override takes its section from the jobs the caller sees; an override decides
-- alone. A closed section (enabled false) answers the counts of the open one, for both roles.
insert into public.projects(id,organization_id,name,created_by,status_override,execution_state_override)
select md5('section-project-'||name)::uuid,'74000000-0000-4000-8000-000000000010','Abschnitt '||name,'74000000-0000-4000-8000-000000000001',status_override::public.project_status,execution_state_override::public.work_execution_state
from (values ('finished',null,null),('parked',null,null),('mixed',null,null),('empty',null,null),('handed-over',null,'handed_over'),('reopened','abgeschlossen','in_progress'),('closed','abgeschlossen',null),('set-aside','geparkt','handed_over')) cases(name,status_override,execution_state_override);
insert into public.jobs(id,organization_id,title,created_by,project_id,status,execution_state)
select md5('section-job-'||project||number)::uuid,'74000000-0000-4000-8000-000000000010','Abschnittsarbeit','74000000-0000-4000-8000-000000000001',md5('section-project-'||project)::uuid,status::public.job_status,null
from (values ('finished',1,'fertig'),('parked',1,'geparkt'),('mixed',1,'fertig'),('mixed',2,'nicht_bearbeitet'),('handed-over',1,'nicht_bearbeitet'),('reopened',1,'fertig')) cases(project,number,status);
insert into public.jobs(id,organization_id,title,created_by,status,execution_state)
select md5('section-single-'||number)::uuid,'74000000-0000-4000-8000-000000000010','Abschnitt einzeln','74000000-0000-4000-8000-000000000001','fertig','handed_over' from generate_series(1,3) number;
insert into public.job_assignments(organization_id,job_id,user_id,assigned_by)
select '74000000-0000-4000-8000-000000000010',id,'74000000-0000-4000-8000-000000000002','74000000-0000-4000-8000-000000000001'
from unnest(array[md5('section-job-mixed1')::uuid,md5('section-single-1')::uuid]) id;
do $$ declare
  org_id uuid := '74000000-0000-4000-8000-000000000010';
  owner_id uuid := '74000000-0000-4000-8000-000000000001';
  worker_id uuid := '74000000-0000-4000-8000-000000000002';
  example record; filter jsonb; is_manager boolean; caller_id uuid; opened jsonb; closed jsonb;
begin
  for example in select * from (values
    (true,'active',array['mixed','empty','reopened']),(true,'parked',array['parked','set-aside']),(true,'archived',array['finished','handed-over','closed']),
    -- The worker is assigned to the finished job of the mixed project only.
    (false,'active',array[]::text[]),(false,'parked',array[]::text[]),(false,'archived',array['mixed'])) cases(manager,section,projects) loop
    opened := public.list_job_entries_page(org_id,case when example.manager then owner_id else worker_id end,example.manager,
      jsonb_build_object(example.section,'{"search":"Abschnitt ","entryType":"projekte","sort":"nr","direction":"asc"}'::jsonb))->example.section;
    if array(select value->>'id' from jsonb_array_elements(opened->'entries') order by 1) is distinct from
      array(select md5('section-project-'||name)::uuid::text from unnest(example.projects) name order by 1) then
      raise exception 'projects in the wrong section % (manager %): %',example.section,example.manager,opened;
    end if;
  end loop;
  foreach is_manager in array array[true,false] loop
    caller_id := case when is_manager then owner_id else worker_id end;
    foreach filter in array array['{}'::jsonb,'{"search":"Abschnitt"}','{"entryType":"jobs"}','{"unbekannt":"x"}'] loop
      opened := public.list_job_entries_page(org_id,caller_id,is_manager,jsonb_build_object('active',filter,'parked',filter,'archived',filter));
      closed := public.list_job_entries_page(org_id,caller_id,is_manager,(select jsonb_object_agg(section,filter||'{"enabled":false}') from unnest(array['active','parked','archived']) section));
      if closed is distinct from (select jsonb_object_agg(key,value||'{"entries":[]}') from jsonb_each(opened)) then
        raise exception 'a closed section counts differently than the open one (manager %, %): % / %',is_manager,filter,closed,opened;
      end if;
    end loop;
  end loop;
  -- The mixed project and one of three single jobs: a count from the index alone keeps the assignment check.
  if public.list_job_entries_page(org_id,worker_id,false,'{"archived":{"enabled":false}}')#>'{archived,total}' is distinct from '2'::jsonb then
    raise exception 'the closed archive counts work the employee is not assigned to';
  end if;
end $$;

-- Document pages: every page of a place together is what public.ordinary_documents holds there, in order,
-- equal names by id. A protected personnel document and another organization's document stay out of the
-- page and of the total, whichever filter asks.
insert into public.organizations(id,name,admin_id,unique_code) values('74000000-0000-4000-8000-000000000013','Document pages','74000000-0000-4000-8000-000000000001','LISTSQLC');
insert into public.employee_records(id,organization_id,first_name,last_name) values('74000000-0000-4000-8000-000000000093','74000000-0000-4000-8000-000000000013','Paula','Personal');
insert into public.document_folders(id,organization_id,name,created_by)
select md5('page-folder-'||place)::uuid,case place when 'foreign' then '74000000-0000-4000-8000-000000000011' else '74000000-0000-4000-8000-000000000013' end::uuid,'Ordner '||place,'74000000-0000-4000-8000-000000000001' from unnest(array['a','b','c','foreign']) place;
-- „Gleich“ lies in the library, in each folder and in the trash; protected and foreign documents share its name.
-- „Zange“ is the newest, the rest are equally old.
insert into public.documents(id,organization_id,folder_id,storage_path,original_file_name,display_name,category,size_bytes,uploaded_by,created_at,deleted_at,source_reference)
select md5('page-doc-'||place||name)::uuid,org,case when place in ('a','b','c','foreign') then md5('page-folder-'||place)::uuid end,org||'/pages/'||place||name,'seite.pdf',name,
  case when name='Apfel' then 'photo' else 'other' end,1,'74000000-0000-4000-8000-000000000001',
  case when name='Zange' then '2026-01-02' else '2026-01-01' end::timestamptz,case when place like '%trash' then now() end,'ALT-'||place
from unnest(array['root','a','b','c','trash','foreign','foreign-root','foreign-trash']) place, unnest(array['Gleich','Zange','Ähre','Apfel']) name,
  lateral (select case when place like 'foreign%' then '74000000-0000-4000-8000-000000000011' else '74000000-0000-4000-8000-000000000013' end::uuid org) owner
where name='Gleich' or place in ('root','a','trash','foreign');
insert into public.documents(id,organization_id,storage_path,original_file_name,display_name,category,size_bytes,uploaded_by,created_at,deleted_at,source_reference)
select md5('page-protected-'||number)::uuid,'74000000-0000-4000-8000-000000000013','74000000-0000-4000-8000-000000000013/protected/'||number,'seite.pdf','Gleich geheim '||number,'photo',1,
  '74000000-0000-4000-8000-000000000001','2026-01-01',case when number=3 then now() end,'ALT-geheim' from generate_series(1,3) number;
insert into public.personnel_documents(organization_id,employee_record_id,document_id,document_type,access_class)
select '74000000-0000-4000-8000-000000000013','74000000-0000-4000-8000-000000000093',md5('page-protected-'||number)::uuid,'contract','admin_restricted' from generate_series(1,3) number;
do $$ declare
  org_id uuid := '74000000-0000-4000-8000-000000000013';
  example record; page_number integer; result jsonb; listed jsonb;
begin
  for example in
    select place, filters||jsonb_build_object('sort',sort,'pageSize',2) filters, (
      select coalesce(jsonb_agg(d.id order by case when sort='name' then d.display_name end collate "de-DE-x-icu", case when sort='created_at' then d.created_at end desc, d.id),'[]')
      from public.ordinary_documents d where d.organization_id=org_id and (d.deleted_at is not null)=(place='trash')
        and (place in ('library','old number','trash') or place='photos' and d.category='photo' or place='search' and d.display_name='Gleich'
          or place='root' and d.folder_id is null or place='a' and d.folder_id=md5('page-folder-a')::uuid)
    ) expected
    from (values ('library','{"view":"all"}'::jsonb),('photos','{"view":"photos"}'),('search','{"view":"all","searchQuery":"GLEICH"}'),('old number','{"view":"all","searchQuery":"alt-"}'),
      ('root','{"view":"folders"}'),('a',jsonb_build_object('view','folders','folderId',md5('page-folder-a')::uuid)),
      ('foreign folder',jsonb_build_object('view','folders','folderId',md5('page-folder-foreign')::uuid)),('trash','{"view":"trash"}')) places(place,filters),
      unnest(array['name','created_at']) sort
  loop
    listed := '[]';
    for page_number in 1..7 loop
      result := public.list_document_page(org_id,example.filters||jsonb_build_object('page',page_number));
      if (result->>'total')::int is distinct from jsonb_array_length(example.expected) then
        raise exception 'document total wrong for % on page %: % instead of %',example.place,page_number,result->>'total',jsonb_array_length(example.expected);
      end if;
      listed := listed||(result->'ids');
    end loop;
    if listed is distinct from example.expected then
      raise exception 'document pages of % are not its ordinary documents in order (%): % instead of %',example.place,example.filters,listed,example.expected;
    end if;
  end loop;
  if (public.list_document_page(org_id,'{"view":"all","sort":"name"}')->>'total')::int is distinct from 10 then
    raise exception 'the document page examples lost their documents';
  end if;
end $$;

-- Request pages: status scope, search and count before the page boundary, newest first.
insert into public.client_requests(id,organization_id,summary,status,category,client_id,assigned_to,received_at)
select md5('list-request-'||number)::uuid,'74000000-0000-4000-8000-000000000010','Anfrage '||lpad(number::text,4,'0'),
  (case when number<=5 then 'in_klaerung' else 'offen' end)::public.request_status,
  (case when number=7 then 'wartung' else 'sonstiges' end)::public.request_category,
  case when number=120 then md5('list-client-1051')::uuid end,
  case when number=119 then '74000000-0000-4000-8000-000000000002'::uuid end,
  '2026-01-01T00:00:00Z'::timestamptz + number * interval '1 minute'
from generate_series(1,120) number;
insert into public.client_requests(organization_id,summary) values('74000000-0000-4000-8000-000000000011','Fremde Anfrage');
do $$ declare
  org_id uuid := '74000000-0000-4000-8000-000000000010';
  result jsonb;
begin
  result := public.list_request_page(org_id,'aktiv','','{}',1,50);
  if (result->>'total')::int is distinct from 120 or jsonb_array_length(result->'rows') is distinct from 50 or not (result->>'hasAny')::boolean then raise exception 'request page total or size wrong: %',result->>'total'; end if;
  if exists(select 1 from jsonb_array_elements(result->'rows') with ordinality listed(entry,position) where entry->>'id'<>md5('list-request-'||(121-position))::uuid::text) then raise exception 'request page is not newest first'; end if;
  if result#>>'{rows,0,clientName}' is distinct from 'Kunde 1051' or result#>>'{rows,1,assigneeEmail}' is distinct from 'lists-worker@example.test' or not (result#>>'{rows,1,hasAssignee}')::boolean or (result#>>'{rows,2,hasAssignee}')::boolean then raise exception 'request row labels lost'; end if;
  result := public.list_request_page(org_id,'aktiv','','{}',3,50);
  if (result->>'total')::int is distinct from 120 or jsonb_array_length(result->'rows') is distinct from 20 or result#>>'{rows,19,id}' is distinct from md5('list-request-1')::uuid::text then raise exception 'request last page incomplete'; end if;
  -- Bounds: at most 100 rows, at least one row, and never a page before the first.
  if jsonb_array_length(public.list_request_page(org_id,'aktiv','','{}',1,100000)->'rows') is distinct from 100 then raise exception 'request page size is not capped at 100'; end if;
  if jsonb_array_length(public.list_request_page(org_id,'aktiv','','{}',1,0)->'rows') is distinct from 1 then raise exception 'request page size has no lower bound'; end if;
  if public.list_request_page(org_id,'aktiv','','{}',-3,50)#>>'{rows,0,id}' is distinct from md5('list-request-120')::uuid::text then raise exception 'request page number has no lower bound'; end if;
  result := public.list_request_page(org_id,'aktiv','','{}',2147483647,100);
  if (result->>'total')::int is distinct from 120 or result->'rows' is distinct from '[]'::jsonb then raise exception 'request page past the end is not empty'; end if;
  -- Status scope and search count before paging.
  if (public.list_request_page(org_id,'in_klaerung','','{}',1,50)->>'total')::int is distinct from 5 or (public.list_request_page(org_id,'geschlossen','','{}',1,50)->>'total')::int is distinct from 0 or (public.list_request_page(org_id,'alle','','{}',1,50)->>'total')::int is distinct from 120 then raise exception 'request status scope wrong'; end if;
  result := public.list_request_page(org_id,'aktiv','anfrage 0001','{}',1,50);
  if (result->>'total')::int is distinct from 1 or result#>>'{rows,0,id}' is distinct from md5('list-request-1')::uuid::text then raise exception 'request search missed the oldest row'; end if;
  if public.list_request_page(org_id,'aktiv','kunde 1051','{}',1,50)#>>'{rows,0,id}' is distinct from md5('list-request-120')::uuid::text or public.list_request_page(org_id,'aktiv','lists-worker','{}',1,50)#>>'{rows,0,id}' is distinct from md5('list-request-119')::uuid::text then raise exception 'request search missed customer or assignee'; end if;
  result := public.list_request_page(org_id,'aktiv','wartung',array['wartung'],1,50);
  if (result->>'total')::int is distinct from 1 or result#>>'{rows,0,id}' is distinct from md5('list-request-7')::uuid::text then raise exception 'request category search wrong'; end if;
  -- Tenant isolation: the other organization's request is neither counted nor found, and an organization without requests reports none.
  result := public.list_request_page(org_id,'alle','Fremde','{}',1,50);
  if (result->>'total')::int is distinct from 0 or result->'rows' is distinct from '[]'::jsonb then raise exception 'request tenant leaked'; end if;
  result := public.list_request_page('74000000-0000-4000-8000-000000000011','alle','','{}',1,50);
  if (result->>'total')::int is distinct from 1 or jsonb_array_length(result->'rows') is distinct from 1 then raise exception 'foreign organization page wrong'; end if;
  result := public.list_request_page('74000000-0000-4000-8000-000000000012','alle','','{}',1,50);
  if (result->>'total')::int is distinct from 0 or (result->>'hasAny')::boolean then raise exception 'empty organization reports requests'; end if;
end $$;
rollback;
