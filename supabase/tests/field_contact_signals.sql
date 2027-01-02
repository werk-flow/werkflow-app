-- A corrected customer, site, contact or material detail signals the open job page of everybody
-- assigned to it (docs/technical/realtime-and-caching.md, "Realtime model";
-- werk-flow/werkflow-planning#1119). Runs inside one transaction and rolls back.
--
-- One signal per person and edit, only for a column the field page shows. Nobody
-- reads another person's signal, another organization's, or one of a job or an
-- organization they left. A signal that fails never costs the office its save.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('fc000000-0000-4000-8000-00000000000' || person.n)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'fcs-' || person.n || '@example.test', '', now(), '{}',
  json_build_object('first_name', person.first_name, 'last_name', 'Musterfrau')::text::jsonb, now(), now()
from (values ('1', 'Admin'), ('3', 'Erika'), ('4', 'Max'), ('5', 'Fremd'), ('6', 'Fremdkraft'),
  ('7', 'Mara'), ('8', 'Unbeteiligt'), ('9', 'Fertig')) as person(n, first_name);

set local role service_role;
insert into public.organizations (id, name, admin_id, unique_code) values
('fc000000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH', 'fc000000-0000-4000-8000-000000000001', 'FCSSQL01'),
('fc000000-0000-4000-8000-000000000011', 'Fremdbetrieb GmbH', 'fc000000-0000-4000-8000-000000000005', 'FCSSQL02');
insert into public.organization_members (organization_id, user_id, role) values
('fc000000-0000-4000-8000-000000000010', 'fc000000-0000-4000-8000-000000000003', 'employee'),
('fc000000-0000-4000-8000-000000000010', 'fc000000-0000-4000-8000-000000000004', 'employee'),
('fc000000-0000-4000-8000-000000000010', 'fc000000-0000-4000-8000-000000000007', 'employee'),
('fc000000-0000-4000-8000-000000000010', 'fc000000-0000-4000-8000-000000000008', 'employee'),
('fc000000-0000-4000-8000-000000000010', 'fc000000-0000-4000-8000-000000000009', 'employee'),
('fc000000-0000-4000-8000-000000000011', 'fc000000-0000-4000-8000-000000000006', 'employee');
reset role;

-- Without triggers: fixed assignment ids, a job whose own customer differs from
-- its project's, and a foreign job forged onto this organization's customer.
set local session_replication_role = replica;
insert into public.clients (id, organization_id, name) values
('fc000000-0000-4000-8000-000000000020', 'fc000000-0000-4000-8000-000000000010', 'Hausverwaltung Lindenhof'),
('fc000000-0000-4000-8000-000000000022', 'fc000000-0000-4000-8000-000000000010', 'Familie Beispiel');
insert into public.client_sites (id, organization_id, client_id, name, created_by) values
('fc000000-0000-4000-8000-000000000021', 'fc000000-0000-4000-8000-000000000010',
 'fc000000-0000-4000-8000-000000000020', 'Heizraum', 'fc000000-0000-4000-8000-000000000001');
insert into public.client_contacts (id, organization_id, client_id, name, created_by) values
('fc000000-0000-4000-8000-000000000023', 'fc000000-0000-4000-8000-000000000010',
 'fc000000-0000-4000-8000-000000000020', 'Hausmeister', 'fc000000-0000-4000-8000-000000000001');
insert into public.projects (id, organization_id, name, project_number, client_id, created_by) values
('fc000000-0000-4000-8000-000000000040', 'fc000000-0000-4000-8000-000000000010', 'Heizungsmodernisierung', 'FCS-P-1',
 'fc000000-0000-4000-8000-000000000020', 'fc000000-0000-4000-8000-000000000001');
insert into public.jobs (id, organization_id, title, job_number, status, project_id, client_id, site_id, contact_id, created_by)
select ('fc000000-0000-4000-8000-0000000000' || job.n)::uuid, ('fc000000-0000-4000-8000-0000000000' || job.org)::uuid,
  'Auftrag ' || job.n, 'FCS-' || job.n, job.status::public.job_status,
  ('fc000000-0000-4000-8000-0000000000' || job.project)::uuid, ('fc000000-0000-4000-8000-0000000000' || job.client)::uuid,
  ('fc000000-0000-4000-8000-0000000000' || job.site)::uuid, ('fc000000-0000-4000-8000-0000000000' || job.contact)::uuid,
  'fc000000-0000-4000-8000-000000000001'
from (values
  ('30', '10', 'nicht_bearbeitet', null, '20', '21', '23'),
  ('31', '10', 'nicht_bearbeitet', '40', '22', null, null),
  ('32', '10', 'fertig', null, '20', '21', null),
  ('33', '10', 'nicht_bearbeitet', null, '22', null, null),
  ('34', '11', 'nicht_bearbeitet', null, '20', '21', '23')
) as job(n, org, status, project, client, site, contact);
insert into public.job_assignments (id, job_id, organization_id, user_id, assigned_by)
select ('fc000000-0000-4000-8000-0000000000' || team.n)::uuid, ('fc000000-0000-4000-8000-0000000000' || team.job)::uuid,
  ('fc000000-0000-4000-8000-0000000000' || team.org)::uuid, ('fc000000-0000-4000-8000-0000000000' || team.person)::uuid,
  'fc000000-0000-4000-8000-000000000001'
from (values
  ('50', '30', '10', '03'),
  ('51', '30', '10', '07'),
  ('52', '32', '10', '03'),
  ('53', '32', '10', '09'),
  ('54', '31', '10', '04'),
  ('55', '33', '10', '08'),
  ('56', '34', '11', '06')
) as team(n, job, org, person);
-- Two jobs share an article. Only one names the Lager. The cancelled and
-- foreign lines refer to both but neither belongs in a field read.
-- A line already uses the article, so only a legacy unit outside the list can be corrected.
insert into public.inventory_items (id, organization_id, name, unit) values
('fc000000-0000-4000-8000-000000000060', 'fc000000-0000-4000-8000-000000000010', 'Rohr', 'lfm');
insert into public.inventory_locations (id, organization_id, name) values
('fc000000-0000-4000-8000-000000000061', 'fc000000-0000-4000-8000-000000000010', 'Halle');
insert into public.job_material_lines (job_id, organization_id, item_id, preferred_location_id, status)
select job.id, job.organization_id, 'fc000000-0000-4000-8000-000000000060',
  case when line.n <> '32' then 'fc000000-0000-4000-8000-000000000061'::uuid end, line.status
from (values ('30', 'planned'), ('32', 'taken'), ('33', 'cancelled'), ('34', 'planned')) line(n, status)
join public.jobs job on job.id = ('fc000000-0000-4000-8000-0000000000' || line.n)::uuid;
set local session_replication_role = origin;

-- Capture the writes themselves: now() is the same throughout this transaction.
create temporary table written_signals (assignment_id uuid);
create function pg_temp.capture_signal() returns trigger language plpgsql as $$
begin
  insert into written_signals values (new.assignment_id);
  return new;
end;
$$;
create trigger capture_signal after insert or update on public.job_equipment_signals
for each row execute function pg_temp.capture_signal();

-- Saves one field the way the office does and returns the signalled assignments.
create function pg_temp.save(p_table text, p_changes jsonb) returns text language plpgsql as $$
declare
  org constant uuid := 'fc000000-0000-4000-8000-000000000010';
  actor constant uuid := 'fc000000-0000-4000-8000-000000000001';
begin
  truncate written_signals;
  case p_table
    when 'item' then update public.inventory_items set
      name = coalesce(p_changes->>'name', name),
      unit = coalesce(p_changes->>'unit', unit),
      item_type = coalesce(p_changes->>'item_type', item_type),
      notes = coalesce(p_changes->>'notes', notes)
      where organization_id = org and id = 'fc000000-0000-4000-8000-000000000060';
    when 'location' then update public.inventory_locations set name = p_changes->>'name'
      where organization_id = org and id = 'fc000000-0000-4000-8000-000000000061';
    when 'client' then perform public.update_client_master(actor, org, 'fc000000-0000-4000-8000-000000000020', p_changes);
    when 'site' then perform public.update_client_site(actor, org, 'fc000000-0000-4000-8000-000000000021', p_changes);
    when 'contact' then perform public.update_client_contact(actor, org, 'fc000000-0000-4000-8000-000000000023', p_changes);
  end case;
  return (select coalesce(string_agg(right(assignment_id::text, 2), ',' order by assignment_id), 'none') from written_signals);
end;
$$;

do $$
declare
  edit record;
  signalled text;
begin
  for edit in select * from (values
    -- Erika (50, 52) gets one row for two jobs; a finished job counts (53); a
    -- project's job follows the project's customer (54), not its own (55 stays out).
    ('client', '{"name":"Hausverwaltung Lindenhof GmbH"}', '50,51,53,54'),
    ('client', '{"phone":"030 1234567"}', '50,51,53,54'),
    ('site', '{"name":"Heizraum Nord"}', '50,51,53'),
    ('site', '{"street":"Lindenweg 4"}', '50,51,53'),
    ('site', '{"postal_code":"10115"}', '50,51,53'),
    ('site', '{"city":"Berlin"}', '50,51,53'),
    ('site', '{"access_notes":"Schlüssel beim Nachbarn"}', '50,51,53'),
    ('contact', '{"name":"Frau Muster"}', '50,51'),
    ('contact', '{"role":"Hausmeisterin"}', '50,51'),
    ('contact', '{"phone":"030 7654321"}', '50,51'),
    ('item', '{"name":"Kupferrohr"}', '50,51,53'),
    ('location', '{"name":"Halle Nord"}', '50,51'),
    ('item', '{"unit":"meter"}', '50,51,53'),
    ('item', '{"item_type":"consumable"}', '50,51,53'),
    ('item', '{"notes":"Nur intern"}', 'none'),
    ('item', '{"name":"Kupferrohr"}', 'none'),
    ('location', '{"name":"Halle Nord"}', 'none'),
    -- The same value again, and what the field page never shows.
    ('client', '{"phone":"030 1234567"}', 'none'),
    ('client', '{"email":"buero@example.test","notes":"Zahlt spät","address":"Postfach 1","customer_number":"K-FCS"}', 'none'),
    ('site', '{"notes":"Nur intern","is_primary":true}', 'none'),
    ('contact', '{"email":"muster@example.test","notes":"Nur intern","is_primary":true}', 'none')
  ) as edits(source, changes, expected) loop
    signalled := pg_temp.save(edit.source, edit.changes::jsonb);
    if signalled is distinct from edit.expected then
      raise exception 'saving % % must signal %, got %', edit.source, edit.changes, edit.expected, signalled;
    end if;
  end loop;
end;
$$;

create function pg_temp.expect_signals(p_user uuid, p_count integer, p_case text) returns void language plpgsql as $$
declare
  actual integer;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into actual from public.job_equipment_signals;
  execute 'reset role';
  if actual is distinct from p_count then
    raise exception '%: expected % readable signals, got %', p_case, p_count, actual;
  end if;
end;
$$;
select pg_temp.expect_signals('fc000000-0000-4000-8000-000000000003', 1, 'an assigned employee reads their own signal');
select pg_temp.expect_signals('fc000000-0000-4000-8000-000000000007', 1, 'a colleague reads their own signal');
select pg_temp.expect_signals('fc000000-0000-4000-8000-000000000009', 1, 'a finished job still signals its employee');
select pg_temp.expect_signals('fc000000-0000-4000-8000-000000000008', 0, 'an employee without an affected job reads nothing');
select pg_temp.expect_signals('fc000000-0000-4000-8000-000000000006', 0, 'another organization''s employee reads nothing');
select pg_temp.expect_signals('fc000000-0000-4000-8000-000000000005', 0, 'another organization''s admin reads nothing');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"fc000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
do $$ begin
  if exists (select 1 from public.inventory_items) or exists (select 1 from public.inventory_locations)
  then raise exception 'an assigned employee must not see the inventory behind the signal'; end if;
end $$;
reset role;

-- Off the job: the signal goes with the assignment, and no new one is written.
delete from public.job_assignments where id = 'fc000000-0000-4000-8000-000000000051';
select pg_temp.expect_signals('fc000000-0000-4000-8000-000000000007', 0, 'an employee taken off the job reads nothing');
do $$
begin
  if pg_temp.save('contact', '{"phone":"030 1111111"}') is distinct from '50' then
    raise exception 'an employee taken off the job must get no new signal';
  end if;
end;
$$;

-- Out of the organization: the row alone goes, so the policy has to refuse the rest.
set local session_replication_role = replica;
delete from public.organization_members
where organization_id = 'fc000000-0000-4000-8000-000000000010' and user_id = 'fc000000-0000-4000-8000-000000000009';
set local session_replication_role = origin;
select pg_temp.expect_signals('fc000000-0000-4000-8000-000000000009', 0, 'a removed member reads nothing');

-- A failing signal costs the office nothing.
create function pg_temp.refuse_signal() returns trigger language plpgsql as $$
begin
  raise exception 'signal refused';
end;
$$;
create trigger refuse_signal before insert or update on public.job_equipment_signals
for each row execute function pg_temp.refuse_signal();
do $$
begin
  if pg_temp.save('site', '{"access_notes":"Code am Tor geändert"}') is distinct from 'none' then
    raise exception 'the refused signal must not be written';
  end if;
  if (select access_notes from public.client_sites where id = 'fc000000-0000-4000-8000-000000000021')
    is distinct from 'Code am Tor geändert'
  then
    raise exception 'a customer edit must survive a failing signal';
  end if;
end;
$$;

rollback;
