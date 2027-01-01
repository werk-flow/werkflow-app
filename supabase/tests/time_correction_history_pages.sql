-- Service-only page reader of the correction history: the visibility each
-- caller class resolves to, the count and the page boundary apply in the
-- database, a former member's request never counts for an employee approver,
-- more than 1,000 requests stay reachable newest first, a foreign
-- organization neither counts nor matches, a request of a record its subject
-- no longer holds lists only for approvers of others, and browser roles
-- cannot execute the reader.
-- Runs inside one transaction against the local stack and rolls back.
begin;
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select id::uuid,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',email,'',now(),'{}','{}',now(),now()
from (values
  ('77000000-0000-4000-8000-000000000001','history-admin@example.test'),
  ('77000000-0000-4000-8000-000000000002','history-buero@example.test'),
  ('77000000-0000-4000-8000-000000000003','history-employee@example.test'),
  ('77000000-0000-4000-8000-000000000004','history-colleague@example.test'),
  ('77000000-0000-4000-8000-000000000005','history-former@example.test')
) users(id,email);
insert into public.organizations(id,name,admin_id,unique_code) values
('77000000-0000-4000-8000-000000000010','Correction history pages','77000000-0000-4000-8000-000000000001','TCHISTA'),
('77000000-0000-4000-8000-000000000011','Other correction history pages','77000000-0000-4000-8000-000000000001','TCHISTB');
-- Creating an organization adds its admin as a member.
insert into public.organization_members(organization_id,user_id,role) values
('77000000-0000-4000-8000-000000000010','77000000-0000-4000-8000-000000000002','buero'),
('77000000-0000-4000-8000-000000000010','77000000-0000-4000-8000-000000000003','employee'),
('77000000-0000-4000-8000-000000000010','77000000-0000-4000-8000-000000000004','employee');

-- Requests are written only through their RPCs; the seed bypasses the
-- triggers. Each request names the record its subject holds: a member's from
-- their membership, the former member's own. Request n was filed n minutes
-- after the base:
-- * 1..1051: the colleague (employee) about themself;
-- * 1052..1054: the Büro member about themself;
-- * 1055..1056: the caller (employee) about themself;
-- * 1057: the admin about a former member, who no longer belongs to the organization.
set local session_replication_role = replica;
insert into public.employee_records(id,organization_id,user_id,first_name,last_name) values
('77000000-0000-4000-8000-0000000000a5','77000000-0000-4000-8000-000000000010','77000000-0000-4000-8000-000000000005','History','Former'),
('77000000-0000-4000-8000-0000000000a7','77000000-0000-4000-8000-000000000010',null,'History','Removed'),
('77000000-0000-4000-8000-000000000091','77000000-0000-4000-8000-000000000011','77000000-0000-4000-8000-000000000003','History','Foreign');
insert into public.time_correction_requests(id,organization_id,subject_employee_record_id,subject_user_id,requested_by,kind,status,source_scope_key,created_at)
select md5('tc-'||number)::uuid,'77000000-0000-4000-8000-000000000010',
  (select record.id from public.employee_records record where record.organization_id='77000000-0000-4000-8000-000000000010' and record.user_id=subject::uuid),
  subject::uuid,requester::uuid,
  'add','withdrawn',md5('tc-scope-a-'||number)||md5('tc-scope-b-'||number),
  '2026-01-01T00:00:00Z'::timestamptz + number * interval '1 minute'
from (
  select number,
    case when number<=1051 then '77000000-0000-4000-8000-000000000004'
      when number<=1054 then '77000000-0000-4000-8000-000000000002'
      when number<=1056 then '77000000-0000-4000-8000-000000000003'
      else '77000000-0000-4000-8000-000000000005' end as subject,
    case when number<=1051 then '77000000-0000-4000-8000-000000000004'
      when number<=1054 then '77000000-0000-4000-8000-000000000002'
      when number<=1056 then '77000000-0000-4000-8000-000000000003'
      else '77000000-0000-4000-8000-000000000001' end as requester
  from generate_series(1,1057) number
) seeded;
insert into public.time_correction_requests(id,organization_id,subject_employee_record_id,subject_user_id,requested_by,kind,status,source_scope_key) values
('77000000-0000-4000-8000-000000000090','77000000-0000-4000-8000-000000000011','77000000-0000-4000-8000-000000000091','77000000-0000-4000-8000-000000000003','77000000-0000-4000-8000-000000000003','add','withdrawn',md5('tc-foreign-a')||md5('tc-foreign-b'));
set local session_replication_role = origin;

set local role service_role;

do $$ declare
  org_id uuid := '77000000-0000-4000-8000-000000000010';
  caller uuid := '77000000-0000-4000-8000-000000000003';
  result jsonb; next_result jsonb;
  signature text := 'public.list_time_correction_history_page(uuid,uuid,text,integer,integer)';
begin
  if has_function_privilege('anon',signature,'execute') or has_function_privilege('authenticated',signature,'execute') or not has_function_privilege('service_role',signature,'execute') then raise exception 'history page RPC grant mismatch'; end if;

  -- Admin and Büro: the whole history, newest first, counted before the page boundary.
  result := public.list_time_correction_history_page(org_id,'77000000-0000-4000-8000-000000000002','all');
  if (result->>'total')::int is distinct from 1057 or jsonb_array_length(result->'ids') is distinct from 50 then raise exception 'full history first page or total wrong: %',result->>'total'; end if;
  if exists(select 1 from jsonb_array_elements_text(result->'ids') with ordinality listed(id,position) where id<>md5('tc-'||(1058-position))::uuid::text) then raise exception 'history page is not newest first'; end if;
  next_result := public.list_time_correction_history_page(org_id,'77000000-0000-4000-8000-000000000002','all',2);
  if exists(select 1 from jsonb_array_elements(result->'ids') a join jsonb_array_elements(next_result->'ids') b on a=b) then raise exception 'history pages overlap'; end if;
  result := public.list_time_correction_history_page(org_id,'77000000-0000-4000-8000-000000000002','all',22);
  if jsonb_array_length(result->'ids') is distinct from 7 or result->'ids'->>6 is distinct from md5('tc-1')::uuid::text then raise exception 'history tail beyond 1,000 rows unreachable'; end if;

  -- An employee who reviews nobody: only the requests they filed or are the subject of.
  result := public.list_time_correction_history_page(org_id,caller,'own');
  if (result->>'total')::int is distinct from 2 or result->'ids' is distinct from jsonb_build_array(md5('tc-1056')::uuid,md5('tc-1055')::uuid) then raise exception 'own history wrong: %',result; end if;
  -- An employee approving through a Büro source: their own and every employee subject, never a Büro or former subject.
  result := public.list_time_correction_history_page(org_id,caller,'own_and_employee_subjects');
  if (result->>'total')::int is distinct from 1053 or result->'ids'->>0 is distinct from md5('tc-1056')::uuid::text or result->'ids'->>2 is distinct from md5('tc-1051')::uuid::text then raise exception 'delegated employee history wrong: %',result->>'total'; end if;
  if public.list_time_correction_history_page(org_id,caller,'own_and_employee_subjects',22)->'ids' is distinct from jsonb_build_array(md5('tc-3')::uuid,md5('tc-2')::uuid,md5('tc-1')::uuid) then raise exception 'delegated employee tail unreachable'; end if;
  -- An employee whose time approval reaches every role (an admin source or a
  -- direct assignment): their own and every subject who is still a member,
  -- never the former member's request at the top of the history. The server
  -- shows another person's request to them only for a subject with a
  -- membership (`holderCovers`), so the total and a full first page agree with
  -- what it shows.
  result := public.list_time_correction_history_page(org_id,caller,'own_and_member_subjects');
  if (result->>'total')::int is distinct from 1056 or jsonb_array_length(result->'ids') is distinct from 50 or result->'ids' ? md5('tc-1057')::uuid::text then raise exception 'delegated history counts or pages a former member''s request: %',result->>'total'; end if;
  if exists(select 1 from jsonb_array_elements_text(result->'ids') with ordinality listed(id,position) where id<>md5('tc-'||(1057-position))::uuid::text) then raise exception 'delegated history first page is not the newest member requests'; end if;
  if public.list_time_correction_history_page(org_id,caller,'own_and_member_subjects',22)->'ids' is distinct from jsonb_build_array(md5('tc-6')::uuid,md5('tc-5')::uuid,md5('tc-4')::uuid,md5('tc-3')::uuid,md5('tc-2')::uuid,md5('tc-1')::uuid) then raise exception 'delegated history tail unreachable'; end if;
  -- A Büro member who only sees their own (the rule follows the passed visibility, not the role).
  if (public.list_time_correction_history_page(org_id,'77000000-0000-4000-8000-000000000002','own')->>'total')::int is distinct from 3 then raise exception 'own history of a Büro subject wrong'; end if;
  -- An unknown visibility lists nothing.
  result := public.list_time_correction_history_page(org_id,caller,'everything');
  if (result->>'total')::int is distinct from 0 or result->'ids' is distinct from '[]'::jsonb then raise exception 'an unknown visibility lists requests'; end if;

  -- Bounds: at most 100 rows, at least one row, never a page before the first, empty past the end.
  if jsonb_array_length(public.list_time_correction_history_page(org_id,caller,'all',1,100000)->'ids') is distinct from 100 then raise exception 'history page size is not capped at 100'; end if;
  if jsonb_array_length(public.list_time_correction_history_page(org_id,caller,'all',1,0)->'ids') is distinct from 1 then raise exception 'history page size has no lower bound'; end if;
  if public.list_time_correction_history_page(org_id,caller,'all',-3)->'ids'->>0 is distinct from md5('tc-1057')::uuid::text then raise exception 'history page number has no lower bound'; end if;
  result := public.list_time_correction_history_page(org_id,caller,'all',2147483647,100);
  if (result->>'total')::int is distinct from 1057 or result->'ids' is distinct from '[]'::jsonb then raise exception 'history page past the end is not empty'; end if;

  -- Tenant isolation: the caller's own request in the other organization never lists here, and vice versa.
  if exists(select 1 from jsonb_array_elements_text(public.list_time_correction_history_page(org_id,caller,'own')->'ids') listed(id) where id='77000000-0000-4000-8000-000000000090') then raise exception 'history tenant leaked'; end if;
  -- Organization B's admin, as the caller there holds no record with access.
  result := public.list_time_correction_history_page('77000000-0000-4000-8000-000000000011','77000000-0000-4000-8000-000000000001','all');
  if (result->>'total')::int is distinct from 1 or result->'ids' is distinct from jsonb_build_array('77000000-0000-4000-8000-000000000090'::uuid) then raise exception 'foreign organization history wrong'; end if;
  result := public.list_time_correction_history_page('77000000-0000-4000-8000-000000000012',caller,'all');
  if (result->>'total')::int is distinct from 0 or result->'ids' is distinct from '[]'::jsonb then raise exception 'empty organization reports history'; end if;
end $$;

-- Identical filing times keep a deterministic identity order across the page boundary.
reset role;
set local session_replication_role = replica;
insert into public.time_correction_requests(id,organization_id,subject_employee_record_id,subject_user_id,requested_by,kind,status,source_scope_key,created_at) values
('77000000-0000-4000-8000-000000000082','77000000-0000-4000-8000-000000000010',(select record.id from public.employee_records record where record.organization_id='77000000-0000-4000-8000-000000000010' and record.user_id='77000000-0000-4000-8000-000000000004'),'77000000-0000-4000-8000-000000000004','77000000-0000-4000-8000-000000000004','add','withdrawn',md5('tc-same-b')||md5('tc-same-b'),'2027-01-01'),
('77000000-0000-4000-8000-000000000081','77000000-0000-4000-8000-000000000010',(select record.id from public.employee_records record where record.organization_id='77000000-0000-4000-8000-000000000010' and record.user_id='77000000-0000-4000-8000-000000000004'),'77000000-0000-4000-8000-000000000004','77000000-0000-4000-8000-000000000004','add','withdrawn',md5('tc-same-a')||md5('tc-same-a'),'2027-01-01');
set local session_replication_role = origin;
set local role service_role;
do $$ begin
  if public.list_time_correction_history_page('77000000-0000-4000-8000-000000000010','77000000-0000-4000-8000-000000000004','own',1,1)->'ids' is distinct from jsonb_build_array('77000000-0000-4000-8000-000000000081'::uuid)
    or public.list_time_correction_history_page('77000000-0000-4000-8000-000000000010','77000000-0000-4000-8000-000000000004','own',2,1)->'ids' is distinct from jsonb_build_array('77000000-0000-4000-8000-000000000082'::uuid) then
    raise exception 'identical filing times lost the id order';
  end if;
end $$;

-- The caller's old record lost its login. A request they filed on it, newest
-- of all, no longer lists for them under any visibility; an approver of
-- others still lists it, since an open request blocks its month's close.
reset role;
set local session_replication_role = replica;
insert into public.time_correction_requests(id,organization_id,subject_employee_record_id,subject_user_id,requested_by,kind,status,source_scope_key,created_at) values
('77000000-0000-4000-8000-000000000095','77000000-0000-4000-8000-000000000010','77000000-0000-4000-8000-0000000000a7','77000000-0000-4000-8000-000000000003','77000000-0000-4000-8000-000000000003','add','withdrawn',md5('tc-removed-a')||md5('tc-removed-b'),'2037-12-31');
set local session_replication_role = origin;
set local role service_role;
do $$ declare
  org_id uuid := '77000000-0000-4000-8000-000000000010';
  caller uuid := '77000000-0000-4000-8000-000000000003';
  buero uuid := '77000000-0000-4000-8000-000000000002';
  removed text := '77000000-0000-4000-8000-000000000095';
  result jsonb;
begin
  result := public.list_time_correction_history_page(org_id,caller,'own');
  if (result->>'total')::int is distinct from 2 or result->'ids' ? removed then raise exception 'own history lists a request of a record its subject no longer holds: %',result; end if;
  if public.list_time_correction_history_page(org_id,caller,'own_and_employee_subjects')->'ids' ? removed then raise exception 'delegated history lists the caller''s request of a record they no longer hold'; end if;
  if public.list_time_correction_history_page(org_id,caller,'all')->'ids' ? removed then raise exception 'full history lists the caller''s request of a record they no longer hold'; end if;
  if public.list_time_correction_history_page(org_id,caller,'own_and_member_subjects')->'ids' ? removed then raise exception 'member-subject history lists the caller''s request of a record they no longer hold'; end if;
  if public.list_time_correction_history_page(org_id,buero,'own_and_member_subjects')->'ids'->>0 is distinct from removed then raise exception 'a member-subject approver''s history lost a request of a record its subject no longer holds'; end if;
  result := public.list_time_correction_history_page(org_id,buero,'all');
  if (result->>'total')::int is distinct from 1060 or result->'ids'->>0 is distinct from removed then raise exception 'an approver''s history lost a request of a record its subject no longer holds: %',result->>'total'; end if;
  if public.list_time_correction_history_page(org_id,buero,'own_and_employee_subjects')->'ids'->>0 is distinct from removed then raise exception 'an employee-subject approver''s history lost a request of a record its subject no longer holds'; end if;
end $$;

-- The Data API follows the same rule. Two more requests: the caller filed one
-- about the colleague, who holds its record (096), and the Büro member filed
-- one about themself on the record that lost its login (097).
reset role;
set local session_replication_role = replica;
insert into public.time_correction_requests(id,organization_id,subject_employee_record_id,subject_user_id,requested_by,kind,status,source_scope_key,created_at) values
('77000000-0000-4000-8000-000000000096','77000000-0000-4000-8000-000000000010',
  (select record.id from public.employee_records record where record.organization_id='77000000-0000-4000-8000-000000000010' and record.user_id='77000000-0000-4000-8000-000000000004'),
  '77000000-0000-4000-8000-000000000004','77000000-0000-4000-8000-000000000003','add','withdrawn',md5('tc-filed-a')||md5('tc-filed-b'),'2025-06-01'),
('77000000-0000-4000-8000-000000000097','77000000-0000-4000-8000-000000000010','77000000-0000-4000-8000-0000000000a7','77000000-0000-4000-8000-000000000002','77000000-0000-4000-8000-000000000002','add','withdrawn',md5('tc-own-old-a')||md5('tc-own-old-b'),'2025-06-01');
set local session_replication_role = origin;
-- While the colleague holds the record, the caller reads the request they
-- filed about them in the history and through the Data API alike.
set local role service_role;
do $$ begin
  if not public.list_time_correction_history_page('77000000-0000-4000-8000-000000000010','77000000-0000-4000-8000-000000000003','own')->'ids' ? '77000000-0000-4000-8000-000000000096' then raise exception 'own history lost a request filed about a colleague who holds its record'; end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"77000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
do $$ begin
  if not exists(select 1 from public.time_correction_requests where id='77000000-0000-4000-8000-000000000096') then raise exception 'the caller cannot read a request they filed about a colleague who holds its record'; end if;
end $$;
reset role;
-- The colleague's access is suspended. Every reader counts a record as held
-- only with effective access (RLS helpers must check it), so the history and
-- the Data API both drop the caller's request about them, together.
insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at)
select record.organization_id, record.id, 'suspended', now() from public.employee_records record
where record.organization_id='77000000-0000-4000-8000-000000000010' and record.user_id='77000000-0000-4000-8000-000000000004'
on conflict (employee_record_id) do update set state = 'suspended', state_effective_at = now();
set local role service_role;
do $$ begin
  if public.list_time_correction_history_page('77000000-0000-4000-8000-000000000010','77000000-0000-4000-8000-000000000003','own')->'ids' ? '77000000-0000-4000-8000-000000000096' then raise exception 'own history lists a request about a suspended colleague'; end if;
end $$;
reset role;
set local role authenticated;
-- The caller reads their request on the record they hold, never their request
-- on the record they no longer hold nor the one about the suspended colleague.
select set_config('request.jwt.claims','{"sub":"77000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
do $$ begin
  if not exists(select 1 from public.time_correction_requests where id=md5('tc-1055')::uuid) then raise exception 'the caller cannot read their request on the record they hold'; end if;
  if exists(select 1 from public.time_correction_requests where id='77000000-0000-4000-8000-000000000096') then raise exception 'the Data API lists a request about a suspended colleague'; end if;
  if exists(select 1 from public.time_correction_requests where id='77000000-0000-4000-8000-000000000095') then raise exception 'the caller reads a request of a record they no longer hold'; end if;
end $$;
-- Büro reads another person's request on a record its subject no longer holds,
-- never its own.
select set_config('request.jwt.claims','{"sub":"77000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
do $$ begin
  if not exists(select 1 from public.time_correction_requests where id='77000000-0000-4000-8000-000000000095') then raise exception 'Büro cannot read a request of a record its subject no longer holds'; end if;
  if exists(select 1 from public.time_correction_requests where id='77000000-0000-4000-8000-000000000097') then raise exception 'Büro reads its own request on a record it no longer holds'; end if;
end $$;

-- A browser session cannot execute the reader, even for its own organization.
reset role;
set local role authenticated;
do $$ begin
  perform public.list_time_correction_history_page('77000000-0000-4000-8000-000000000010','77000000-0000-4000-8000-000000000003','all');
  raise exception 'authenticated executed list_time_correction_history_page';
exception when insufficient_privilege then null;
end $$;
reset role;
set local role anon;
do $$ begin
  perform public.list_time_correction_history_page('77000000-0000-4000-8000-000000000010','77000000-0000-4000-8000-000000000003','all');
  raise exception 'anon executed list_time_correction_history_page';
exception when insufficient_privilege then null;
end $$;
reset role;

-- The same caller in B holds record 91. Their old record 92 now belongs
-- to the colleague, 93 has lost its login, and 94 belongs to a former
-- member. The saved login and the record must both match, in this company.
create function pg_temp.history_id(n integer) returns uuid language sql immutable as $$
  select ('77000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;
set local session_replication_role = replica;
insert into public.organization_members(organization_id,user_id,role)
select pg_temp.history_id(11),pg_temp.history_id(n),'employee' from (values (3),(4)) member(n);
insert into public.employee_records(id,organization_id,user_id,first_name,last_name)
select pg_temp.history_id(record_id),pg_temp.history_id(11),pg_temp.history_id(login),'History','Subject'
from (values (92,4),(93,null),(94,5)) records(record_id,login);
-- Same filing time as 90. The caller is the subject of 70 and 71 and
-- filed 72..74 for others. 72 qualifies both ways and 73 only by delegation
-- before the return. The colleague filed 76 on that same record.
insert into public.time_correction_requests(id,organization_id,subject_employee_record_id,subject_user_id,requested_by,kind,status,source_scope_key)
select pg_temp.history_id(n),pg_temp.history_id(11),coalesce(pg_temp.history_id(record_id),admin_record.id),
  pg_temp.history_id(subject),pg_temp.history_id(filer),'add','withdrawn',repeat(md5('history-'||n),2)
from (values (70,91,3,1),(71,92,3,3),(72,92,4,3),(73,93,4,3),(74,94,5,3),(75,null,1,1),(76,92,4,4))
  requests(n,record_id,subject,filer)
cross join public.employee_records admin_record
where admin_record.organization_id=pg_temp.history_id(11) and admin_record.user_id=pg_temp.history_id(1);
set local session_replication_role = origin;

create function pg_temp.check_history_pages(returned boolean) returns void language plpgsql as $$
declare
  visibility text;
  ids int[];
  page_number int;
  expected jsonb;
  actual jsonb;
begin
  for visibility, ids in values
    ('own',case when returned then array[70,72,74,90] else array[70,72,90] end),
    ('own_and_employee_subjects',case when returned then array[70,72,73,74,76,90] else array[70,72,73,76,90] end),
    ('own_and_member_subjects',case when returned then array[70,72,73,74,75,76,90] else array[70,72,73,75,76,90] end),
    ('all',array[70,72,73,74,75,76,90]),
    ('unknown',array[]::int[])
  loop
    for page_number in 1..(cardinality(ids)+1) loop
      expected := jsonb_build_object('total',cardinality(ids),'ids',
        case when page_number > cardinality(ids) then '[]'::jsonb else jsonb_build_array(pg_temp.history_id(ids[page_number])) end);
      actual := public.list_time_correction_history_page(pg_temp.history_id(11),pg_temp.history_id(3),visibility,page_number,1);
      if actual is distinct from expected then
        raise exception 'history % page % after record handoff (returned %): expected %, got %',visibility,page_number,returned,expected,actual;
      end if;
    end loop;
  end loop;
end $$;
grant execute on function pg_temp.history_id(integer), pg_temp.check_history_pages(boolean) to service_role;
set local role service_role;
select pg_temp.check_history_pages(false);
reset role;
set local session_replication_role = replica;
insert into public.organization_members(organization_id,user_id,role) values (pg_temp.history_id(11),pg_temp.history_id(5),'employee');
set local session_replication_role = origin;
set local role service_role;
select pg_temp.check_history_pages(true);
reset role;
rollback;
