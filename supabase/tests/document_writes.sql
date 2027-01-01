-- Document writes that touch several rows apply completely or not at all
-- (migrations 20261004140000_write_document_uploads_and_links_atomically.sql,
-- 20261004140100_write_document_changes_with_their_audit_events.sql and
-- 20261004140200_export_work_artifacts_atomically.sql): a refusal of a later
-- step leaves no document, link, folder or audit event behind. The functions
-- refuse a foreign organization, a field worker outside the assigned job,
-- by owner decision a field worker's export of a project artifact and every
-- export of an internal revision
-- (20261108030001_export_only_customer_facing_work_artifacts.sql), and an
-- office member's change of an Admin-only personnel document
-- (20261107160000_refuse_office_writes_to_admin_only_personnel_documents.sql).
-- Only the service role executes them.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('26140000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'document-writes-admin@example.test', '', now(), '{}',
 '{"first_name":"Admin","last_name":"Documents"}', now(), now()),
('26140000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'document-writes-employee@example.test', '', now(), '{}',
 '{"first_name":"Employee","last_name":"Documents"}', now(), now()),
('26140000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'document-writes-outsider@example.test', '', now(), '{}',
 '{"first_name":"Outsider","last_name":"Documents"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('26140000-0000-0000-0000-000000000010', 'Document writes SQL',
 '26140000-0000-0000-0000-000000000001', 'DOCWSQLA'),
('26140000-0000-0000-0000-000000000011', 'Document writes SQL outsider',
 '26140000-0000-0000-0000-000000000003', 'DOCWSQLB');
insert into public.organization_members (organization_id, user_id, role) values
('26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000002', 'employee');

insert into public.projects (id, organization_id, name, created_by) values
('26140000-0000-0000-0000-000000000020', '26140000-0000-0000-0000-000000000010',
 'Dokumentprojekt', '26140000-0000-0000-0000-000000000001');
insert into public.jobs (id, organization_id, project_id, title, job_number, created_by) values
('26140000-0000-0000-0000-000000000021', '26140000-0000-0000-0000-000000000010',
 '26140000-0000-0000-0000-000000000020', 'Projektauftrag', 'DOCW-1', '26140000-0000-0000-0000-000000000001'),
('26140000-0000-0000-0000-000000000022', '26140000-0000-0000-0000-000000000010',
 null, 'Einzelauftrag', 'DOCW-2', '26140000-0000-0000-0000-000000000001'),
('26140000-0000-0000-0000-000000000023', '26140000-0000-0000-0000-000000000011',
 null, 'Fremder Auftrag', 'DOCW-3', '26140000-0000-0000-0000-000000000003');
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by) values
('26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000021',
 '26140000-0000-0000-0000-000000000002', '26140000-0000-0000-0000-000000000001'),
('26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000022',
 '26140000-0000-0000-0000-000000000002', '26140000-0000-0000-0000-000000000001');
insert into public.clients (id, organization_id, name) values
('26140000-0000-0000-0000-000000000024', '26140000-0000-0000-0000-000000000010', 'Kunde Dokumente');

-- A folder tree Root > Child with one document each, and a document at the library root.
insert into public.document_folders (id, organization_id, parent_folder_id, name, created_by) values
('26140000-0000-0000-0000-000000000030', '26140000-0000-0000-0000-000000000010', null, 'Ordner',
 '26140000-0000-0000-0000-000000000001'),
('26140000-0000-0000-0000-000000000031', '26140000-0000-0000-0000-000000000010',
 '26140000-0000-0000-0000-000000000030', 'Unterordner', '26140000-0000-0000-0000-000000000001');
insert into public.documents (
  id, organization_id, folder_id, storage_path, original_file_name, display_name, category, size_bytes, uploaded_by
) values
('26140000-0000-0000-0000-000000000040', '26140000-0000-0000-0000-000000000010',
 '26140000-0000-0000-0000-000000000030', '26140000-0000-0000-0000-000000000010/d40/plan.pdf', 'plan.pdf',
 'plan.pdf', 'contract', 10, '26140000-0000-0000-0000-000000000001'),
('26140000-0000-0000-0000-000000000041', '26140000-0000-0000-0000-000000000010',
 '26140000-0000-0000-0000-000000000031', '26140000-0000-0000-0000-000000000010/d41/foto.jpg', 'foto.jpg',
 'foto.jpg', 'photo', 10, '26140000-0000-0000-0000-000000000001'),
('26140000-0000-0000-0000-000000000042', '26140000-0000-0000-0000-000000000010',
 null, '26140000-0000-0000-0000-000000000010/d42/angebot.pdf', 'angebot.pdf',
 'angebot.pdf', 'offer', 10, '26140000-0000-0000-0000-000000000001'),
('26140000-0000-0000-0000-000000000043', '26140000-0000-0000-0000-000000000011',
 null, '26140000-0000-0000-0000-000000000011/d43/fremd.pdf', 'fremd.pdf',
 'fremd.pdf', 'offer', 10, '26140000-0000-0000-0000-000000000003');
insert into public.document_links (organization_id, document_id, client_id, created_by) values
('26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000042',
 '26140000-0000-0000-0000-000000000024', '26140000-0000-0000-0000-000000000001');

-- Runs one call and requires the named refusal.
create function pg_temp.expect_refusal(p_label text, p_statement text, p_refusal text) returns void
language plpgsql as $$
begin
  begin
    execute p_statement;
  exception when others then
    if sqlerrm is distinct from p_refusal then
      raise exception '% refused with % instead of %', p_label, sqlerrm, p_refusal;
    end if;
    return;
  end;
  raise exception '% was not refused', p_label;
end;
$$;
grant execute on function pg_temp.expect_refusal(text, text, text) to service_role;

-- A refusal of the last step of a write: the test arms it on a table and a
-- marker value, and the write must then leave nothing behind.
create table pg_temp.refused_last_step (marker text primary key);
grant select on pg_temp.refused_last_step to service_role;
create function pg_temp.refuse_marked_write() returns trigger
language plpgsql as $$
begin
  if exists (select 1 from pg_temp.refused_last_step where marker = tg_table_name) then
    raise exception 'refused_last_step';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger refuse_marked_audit before insert on public.document_audit_events
  for each row execute function pg_temp.refuse_marked_write();
create trigger refuse_marked_folder before update on public.document_folders
  for each row execute function pg_temp.refuse_marked_write();

set local role service_role;

-- Upload: the document, its link and both audit events, or nothing.
do $$
declare
  v_org constant uuid := '26140000-0000-0000-0000-000000000010';
  v_admin constant uuid := '26140000-0000-0000-0000-000000000001';
  v_employee constant uuid := '26140000-0000-0000-0000-000000000002';
  v_document public.documents;
begin
  v_document := public.finalize_document_upload(v_admin, v_org, '26140000-0000-0000-0000-000000000050',
    null, v_org || '/d50/bericht.pdf', 'bericht.pdf', ' bericht.pdf ', 'report', 'application/pdf', 20,
    'job', '26140000-0000-0000-0000-000000000022');
  if v_document.display_name is distinct from 'bericht.pdf'
    or not exists (select 1 from public.document_links where document_id = v_document.id
      and job_id = '26140000-0000-0000-0000-000000000022')
    or (select array_agg(event_type order by event_type) from public.document_audit_events
      where document_id = v_document.id) is distinct from array['linked', 'uploaded']
  then raise exception 'the upload did not write the document, its link and both audit events'; end if;

  -- The field worker uploads to the assigned job, never to the project or a folder.
  perform public.finalize_document_upload(v_employee, v_org, '26140000-0000-0000-0000-000000000051',
    null, v_org || '/d51/foto.jpg', 'foto.jpg', 'foto.jpg', 'photo', 'image/jpeg', 20,
    'job', '26140000-0000-0000-0000-000000000021');
end;
$$;

select pg_temp.expect_refusal('upload linked to a foreign job', $sql$
  select public.finalize_document_upload('26140000-0000-0000-0000-000000000001',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000052', null,
    '26140000-0000-0000-0000-000000000010/d52/a.pdf', 'a.pdf', 'a.pdf', 'other', null, 1,
    'job', '26140000-0000-0000-0000-000000000023')
$sql$, 'link_failed');
select pg_temp.expect_refusal('upload by a field worker to the project', $sql$
  select public.finalize_document_upload('26140000-0000-0000-0000-000000000002',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000052', null,
    '26140000-0000-0000-0000-000000000010/d52/a.pdf', 'a.pdf', 'a.pdf', 'other', null, 1,
    'project', '26140000-0000-0000-0000-000000000020')
$sql$, 'not_authorized');
select pg_temp.expect_refusal('upload by a field worker into a folder', $sql$
  select public.finalize_document_upload('26140000-0000-0000-0000-000000000002',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000052',
    '26140000-0000-0000-0000-000000000030', '26140000-0000-0000-0000-000000000010/d52/a.pdf', 'a.pdf',
    'a.pdf', 'other', null, 1, 'job', '26140000-0000-0000-0000-000000000022')
$sql$, 'not_authorized');
select pg_temp.expect_refusal('upload by another organization''s admin', $sql$
  select public.finalize_document_upload('26140000-0000-0000-0000-000000000003',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000052', null,
    '26140000-0000-0000-0000-000000000010/d52/a.pdf', 'a.pdf', 'a.pdf', 'other', null, 1, null, null)
$sql$, 'not_a_member');
select pg_temp.expect_refusal('second finalize of one upload', $sql$
  select public.finalize_document_upload('26140000-0000-0000-0000-000000000001',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000050', null,
    '26140000-0000-0000-0000-000000000010/d50/bericht.pdf', 'bericht.pdf', 'bericht (1).pdf', 'report',
    null, 1, null, null)
$sql$, 'already_finalized');
reset role;
insert into pg_temp.refused_last_step values ('document_audit_events');
set local role service_role;
select pg_temp.expect_refusal('upload whose audit event is refused', $sql$
  select public.finalize_document_upload('26140000-0000-0000-0000-000000000001',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000052', null,
    '26140000-0000-0000-0000-000000000010/d52/a.pdf', 'a.pdf', 'a.pdf', 'other', null, 1,
    'client', '26140000-0000-0000-0000-000000000024')
$sql$, 'refused_last_step');
reset role;
delete from pg_temp.refused_last_step;
set local role service_role;
do $$
begin
  if exists (select 1 from public.documents where id = '26140000-0000-0000-0000-000000000052')
    or exists (select 1 from public.document_links where document_id = '26140000-0000-0000-0000-000000000052')
    or exists (select 1 from public.document_audit_events
      where document_id = '26140000-0000-0000-0000-000000000052')
  then raise exception 'a refused upload left a document, link or audit event behind'; end if;
end;
$$;

-- Version upload: the archived version, the new current file and the audit event, or nothing.
do $$
declare
  v_org constant uuid := '26140000-0000-0000-0000-000000000010';
  v_admin constant uuid := '26140000-0000-0000-0000-000000000001';
  v_document public.documents;
begin
  v_document := public.finalize_document_version_upload(v_admin, v_org,
    '26140000-0000-0000-0000-000000000040', 1, v_org || '/d40/versions/2-plan.pdf', 'plan.pdf',
    'application/pdf', 30);
  if v_document.current_version_number is distinct from 2 or v_document.storage_path is distinct from v_org || '/d40/versions/2-plan.pdf'
    or not exists (select 1 from public.document_versions
      where document_id = v_document.id and version_number = 1 and storage_path = v_org || '/d40/plan.pdf')
    or not exists (select 1 from public.document_audit_events
      where document_id = v_document.id and event_type = 'version_uploaded')
  then raise exception 'the version upload did not archive, replace and record'; end if;
end;
$$;
select pg_temp.expect_refusal('version upload on a stale version', $sql$
  select public.finalize_document_version_upload('26140000-0000-0000-0000-000000000001',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000040', 1,
    '26140000-0000-0000-0000-000000000010/d40/versions/2-other.pdf', 'other.pdf', null, 30)
$sql$, 'version_conflict');
select pg_temp.expect_refusal('version upload of a photo', $sql$
  select public.finalize_document_version_upload('26140000-0000-0000-0000-000000000001',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000041', 1,
    '26140000-0000-0000-0000-000000000010/d41/versions/2-foto.jpg', 'foto.jpg', null, 30)
$sql$, 'versioning_not_supported');
select pg_temp.expect_refusal('version upload of a foreign document', $sql$
  select public.finalize_document_version_upload('26140000-0000-0000-0000-000000000001',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000043', 1,
    '26140000-0000-0000-0000-000000000010/d43/versions/2-fremd.pdf', 'fremd.pdf', null, 30)
$sql$, 'document_not_found');
reset role;
insert into pg_temp.refused_last_step values ('document_audit_events');
set local role service_role;
select pg_temp.expect_refusal('version upload whose audit event is refused', $sql$
  select public.finalize_document_version_upload('26140000-0000-0000-0000-000000000001',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000040', 2,
    '26140000-0000-0000-0000-000000000010/d40/versions/3-plan.pdf', 'plan.pdf', null, 30)
$sql$, 'refused_last_step');
reset role;
delete from pg_temp.refused_last_step;
set local role service_role;
do $$
begin
  if (select current_version_number from public.documents where id = '26140000-0000-0000-0000-000000000040') is distinct from 2
    or exists (select 1 from public.document_versions
      where document_id = '26140000-0000-0000-0000-000000000040' and version_number = 2)
  then raise exception 'a refused version upload archived or replaced the file'; end if;
end;
$$;

-- Links: removals and additions with their audit events, or none of them.
do $$
declare
  v_org constant uuid := '26140000-0000-0000-0000-000000000010';
  v_admin constant uuid := '26140000-0000-0000-0000-000000000001';
  v_client_link uuid;
  v_counts record;
begin
  select id into v_client_link from public.document_links
  where document_id = '26140000-0000-0000-0000-000000000042';
  perform pg_temp.expect_refusal('link change with a foreign job last', format($sql$
    select public.update_document_links(%L, %L, %L, array[%L]::uuid[],
      array['26140000-0000-0000-0000-000000000022', '26140000-0000-0000-0000-000000000023']::uuid[],
      null, null, null, null, null, null)
  $sql$, v_admin, v_org, '26140000-0000-0000-0000-000000000042', v_client_link),
    'document link job must belong to the same organization');
  if not exists (select 1 from public.document_links where id = v_client_link)
    or exists (select 1 from public.document_links where document_id = '26140000-0000-0000-0000-000000000042'
      and job_id is not null)
    or exists (select 1 from public.document_audit_events
      where document_id = '26140000-0000-0000-0000-000000000042')
  then raise exception 'a refused link change removed or added a link'; end if;
  perform pg_temp.expect_refusal('removal of another document''s link', format($sql$
    select public.update_document_links(%L, %L, %L, array[%L]::uuid[], null, null, null, null, null, null, null)
  $sql$, v_admin, v_org, '26140000-0000-0000-0000-000000000040', v_client_link), 'link_not_found');

  select * into v_counts from public.update_document_links(v_admin, v_org,
    '26140000-0000-0000-0000-000000000042', array[v_client_link],
    array['26140000-0000-0000-0000-000000000022']::uuid[], array['26140000-0000-0000-0000-000000000020']::uuid[],
    null, null, null, null, null);
  if v_counts.added_count is distinct from 2 or v_counts.removed_count is distinct from 1
    or exists (select 1 from public.document_links where id = v_client_link)
    or (select count(*) from public.document_links where document_id = '26140000-0000-0000-0000-000000000042') <> 2
    or (select array_agg(event_type order by event_type) from public.document_audit_events
      where document_id = '26140000-0000-0000-0000-000000000042') is distinct from array['linked', 'linked', 'unlinked']
  then raise exception 'the link change did not apply with its audit events'; end if;
  -- An existing link counts as added without a second event.
  select * into v_counts from public.update_document_links(v_admin, v_org,
    '26140000-0000-0000-0000-000000000042', null, array['26140000-0000-0000-0000-000000000022']::uuid[],
    null, null, null, null, null, null);
  if v_counts.added_count is distinct from 1 or (select count(*) from public.document_audit_events
      where document_id = '26140000-0000-0000-0000-000000000042') <> 3
  then raise exception 'an existing link was linked twice'; end if;
end;
$$;
select pg_temp.expect_refusal('link change by a field worker', $sql$
  select public.update_document_links('26140000-0000-0000-0000-000000000002',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000042', null,
    array['26140000-0000-0000-0000-000000000021']::uuid[], null, null, null, null, null, null)
$sql$, 'not_authorized');
select pg_temp.expect_refusal('link change on a foreign document', $sql$
  select public.update_document_links('26140000-0000-0000-0000-000000000001',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000043', null,
    array['26140000-0000-0000-0000-000000000022']::uuid[], null, null, null, null, null, null)
$sql$, 'document_not_found');

-- Changes of one document: the row and its audit event, or neither.
do $$
declare
  v_org constant uuid := '26140000-0000-0000-0000-000000000010';
  v_admin constant uuid := '26140000-0000-0000-0000-000000000001';
  v_document public.documents;
  v_paths text[];
begin
  v_document := public.rename_document(v_admin, v_org, '26140000-0000-0000-0000-000000000042', 'Angebot.pdf');
  v_document := public.update_document_category(v_admin, v_org, '26140000-0000-0000-0000-000000000042', 'invoice');
  v_document := public.move_document(v_admin, v_org, '26140000-0000-0000-0000-000000000042',
    '26140000-0000-0000-0000-000000000030', 'alter Name.pdf');
  if v_document.display_name is distinct from 'Angebot.pdf' then
    raise exception 'a move undid the rename and stored %', v_document.display_name;
  end if;
  v_document := public.copy_document(v_admin, v_org, '26140000-0000-0000-0000-000000000042',
    '26140000-0000-0000-0000-000000000053', null, v_org || '/d53/angebot.pdf', 'Kopie von Angebot.pdf');
  perform public.trash_document(v_admin, v_org, '26140000-0000-0000-0000-000000000053');
  perform public.restore_document(v_admin, v_org, '26140000-0000-0000-0000-000000000053', 'Kopie von Angebot.pdf');
  perform public.trash_document(v_admin, v_org, '26140000-0000-0000-0000-000000000053');
  v_paths := public.permanently_delete_document(v_admin, v_org, '26140000-0000-0000-0000-000000000053');
  if v_paths is distinct from array[v_org || '/d53/angebot.pdf']
    or exists (select 1 from public.documents where id = '26140000-0000-0000-0000-000000000053')
  then raise exception 'the permanent deletion did not return the object paths'; end if;
  select * into v_document from public.documents where id = '26140000-0000-0000-0000-000000000042';
  if v_document.display_name is distinct from 'Angebot.pdf' or v_document.category is distinct from 'invoice'
    or v_document.folder_id is distinct from '26140000-0000-0000-0000-000000000030'
    or (select count(*) from public.document_audit_events where document_id = v_document.id
      and event_type in ('renamed', 'category_changed', 'moved')) <> 3
    or (select array_agg(event_type order by created_at, event_type) from public.document_audit_events
      where event_payload->>'documentId' = '26140000-0000-0000-0000-000000000053'
        or event_payload->>'copiedFromDocumentId' = v_document.id::text)
      is distinct from array['copied', 'permanently_deleted']
  then raise exception 'a document change was not recorded with its audit event'; end if;
end;
$$;
-- A trashed personnel document of an Admin-only access class comes back only
-- through an Admin; the office restores a standard personnel document.
reset role;
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('26140000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'document-writes-office@example.test', '', now(), '{}',
 '{"first_name":"Office","last_name":"Documents"}', now(), now());
insert into public.organization_members (organization_id, user_id, role) values
('26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000004', 'buero');
insert into public.employee_records (id, organization_id, first_name, last_name) values
('26140000-0000-0000-0000-000000000090', '26140000-0000-0000-0000-000000000010', 'Paula', 'Personal');
insert into public.documents (
  id, organization_id, storage_path, original_file_name, display_name, category, size_bytes, uploaded_by,
  deleted_at, deleted_by
) values
('26140000-0000-0000-0000-000000000091', '26140000-0000-0000-0000-000000000010',
 '26140000-0000-0000-0000-000000000010/d91/attest.pdf', 'attest.pdf', 'attest.pdf', 'other', 10,
 '26140000-0000-0000-0000-000000000001', now(), '26140000-0000-0000-0000-000000000001'),
('26140000-0000-0000-0000-000000000092', '26140000-0000-0000-0000-000000000010',
 '26140000-0000-0000-0000-000000000010/d92/vertrag.pdf', 'vertrag.pdf', 'vertrag.pdf', 'other', 10,
 '26140000-0000-0000-0000-000000000001', now(), '26140000-0000-0000-0000-000000000001');
insert into public.personnel_documents (organization_id, employee_record_id, document_id, document_type, access_class) values
('26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000090',
 '26140000-0000-0000-0000-000000000091', 'Attest', 'health_evidence'),
('26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000090',
 '26140000-0000-0000-0000-000000000092', 'Arbeitsvertrag', 'personnel_standard');
set local role service_role;

select pg_temp.expect_refusal('restore of an Admin-only personnel document by the office', $sql$
  select public.restore_document('26140000-0000-0000-0000-000000000004',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000091', 'attest.pdf')
$sql$, 'not_authorized');
do $$
begin
  if (select deleted_at from public.documents where id = '26140000-0000-0000-0000-000000000091') is null
  then raise exception 'a refused restore brought the document back'; end if;
  perform public.restore_document('26140000-0000-0000-0000-000000000004',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000092', 'vertrag.pdf');
  perform public.restore_document('26140000-0000-0000-0000-000000000001',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000091', 'attest.pdf');
  if exists (select 1 from public.documents
             where id in ('26140000-0000-0000-0000-000000000091', '26140000-0000-0000-0000-000000000092')
               and deleted_at is not null)
  then raise exception 'the office restore of a standard or the Admin restore of a restricted personnel document failed'; end if;
end;
$$;

-- A release lets an office member read an Admin-only personnel document about
-- themselves, never change it: rename, reclassification, move, copy, trash and
-- a new version refuse it and leave no row or audit event. An Admin changes
-- it, and the office still changes a standard personnel document.
reset role;
insert into public.documents (
  id, organization_id, storage_path, original_file_name, display_name, category, size_bytes, uploaded_by
) values
('26140000-0000-0000-0000-000000000093', '26140000-0000-0000-0000-000000000010',
 '26140000-0000-0000-0000-000000000010/d93/abmahnung.pdf', 'abmahnung.pdf', 'abmahnung.pdf', 'contract', 10,
 '26140000-0000-0000-0000-000000000001'),
('26140000-0000-0000-0000-000000000094', '26140000-0000-0000-0000-000000000010',
 '26140000-0000-0000-0000-000000000010/d94/attest.pdf', 'attest-buero.pdf', 'attest-buero.pdf', 'report', 10,
 '26140000-0000-0000-0000-000000000004');
insert into public.personnel_documents (
  id, organization_id, employee_record_id, document_id, document_type, access_class
)
select protected.id, '26140000-0000-0000-0000-000000000010', record.id, protected.document_id,
  protected.document_type, protected.access_class::public.personnel_document_access_class
from public.employee_records record,
  (values
    ('26140000-0000-0000-0000-000000000095'::uuid, '26140000-0000-0000-0000-000000000093'::uuid,
     'Abmahnung', 'admin_restricted'),
    ('26140000-0000-0000-0000-000000000096'::uuid, '26140000-0000-0000-0000-000000000094'::uuid,
     'Attest', 'health_evidence')
  ) as protected (id, document_id, document_type, access_class)
where record.organization_id = '26140000-0000-0000-0000-000000000010'
  and record.user_id = '26140000-0000-0000-0000-000000000004';
insert into public.personnel_document_releases (
  organization_id, personnel_document_id, employee_record_id, document_version_number, released_by,
  operation_id, request_hash
)
select protected.organization_id, protected.id, protected.employee_record_id, 1,
  '26140000-0000-0000-0000-000000000001', gen_random_uuid(), repeat('0', 64)
from public.personnel_documents protected
where protected.id in ('26140000-0000-0000-0000-000000000095', '26140000-0000-0000-0000-000000000096');
do $$
begin
  if (select count(*) from public.personnel_document_releases
      where personnel_document_id in ('26140000-0000-0000-0000-000000000095',
        '26140000-0000-0000-0000-000000000096')) <> 2
  then raise exception 'the office member has no released Admin-only personnel documents to test'; end if;
end;
$$;
set local role service_role;

do $$
declare
  v_office constant uuid := '26140000-0000-0000-0000-000000000004';
  v_org constant uuid := '26140000-0000-0000-0000-000000000010';
  v_document uuid;
  v_statement text;
begin
  foreach v_document in array array[
    '26140000-0000-0000-0000-000000000093'::uuid, '26140000-0000-0000-0000-000000000094'::uuid
  ] loop
    foreach v_statement in array array[
      format('select public.rename_document(%L, %L, %L, %L)', v_office, v_org, v_document, 'neu.pdf'),
      format('select public.update_document_category(%L, %L, %L, %L)', v_office, v_org, v_document, 'invoice'),
      format('select public.move_document(%L, %L, %L, %L, %L)', v_office, v_org, v_document,
        '26140000-0000-0000-0000-000000000030', 'neu.pdf'),
      format('select public.copy_document(%L, %L, %L, %L, null, %L, %L)', v_office, v_org, v_document,
        gen_random_uuid(), v_org || '/copy/neu.pdf', 'neu.pdf'),
      format('select public.trash_document(%L, %L, %L)', v_office, v_org, v_document),
      format('select public.finalize_document_version_upload(%L, %L, %L, 1, %L, %L, %L, 10)',
        v_office, v_org, v_document, v_org || '/versions/neu.pdf', 'neu.pdf', 'application/pdf')
    ] loop
      perform pg_temp.expect_refusal('a write of a released Admin-only personnel document by the office',
        v_statement, 'not_authorized');
    end loop;
  end loop;
  if exists (select 1 from public.documents
             where id in ('26140000-0000-0000-0000-000000000093', '26140000-0000-0000-0000-000000000094')
               and (display_name not in ('abmahnung.pdf', 'attest-buero.pdf') or category not in ('contract', 'report')
                 or folder_id is not null or deleted_at is not null or current_version_number <> 1))
    or exists (select 1 from public.document_versions
               where document_id in ('26140000-0000-0000-0000-000000000093', '26140000-0000-0000-0000-000000000094'))
    or exists (select 1 from public.document_audit_events
               where document_id in ('26140000-0000-0000-0000-000000000093', '26140000-0000-0000-0000-000000000094')
                 or event_payload->>'copiedFromDocumentId' in ('26140000-0000-0000-0000-000000000093',
                   '26140000-0000-0000-0000-000000000094'))
  then raise exception 'a refused office write changed an Admin-only personnel document'; end if;

  perform public.rename_document('26140000-0000-0000-0000-000000000001', v_org,
    '26140000-0000-0000-0000-000000000093', 'abmahnung-2026.pdf');
  perform public.finalize_document_version_upload('26140000-0000-0000-0000-000000000001', v_org,
    '26140000-0000-0000-0000-000000000093', 1, v_org || '/versions/abmahnung-2.pdf', 'abmahnung-2.pdf',
    'application/pdf', 10);
  perform public.rename_document(v_office, v_org, '26140000-0000-0000-0000-000000000092', 'vertrag-2026.pdf');
  if (select display_name || '/' || current_version_number from public.documents
      where id = '26140000-0000-0000-0000-000000000093') is distinct from 'abmahnung-2026.pdf/2'
    or (select display_name from public.documents where id = '26140000-0000-0000-0000-000000000092')
      is distinct from 'vertrag-2026.pdf'
  then raise exception 'the Admin write of an Admin-only or the office write of a standard personnel document failed'; end if;
end;
$$;

select pg_temp.expect_refusal('rename of a foreign document', $sql$
  select public.rename_document('26140000-0000-0000-0000-000000000001',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000043', 'x.pdf')
$sql$, 'document_not_found');
select pg_temp.expect_refusal('rename by a field worker', $sql$
  select public.rename_document('26140000-0000-0000-0000-000000000002',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000042', 'x.pdf')
$sql$, 'not_authorized');
select pg_temp.expect_refusal('move into the same folder', $sql$
  select public.move_document('26140000-0000-0000-0000-000000000001',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000042',
    '26140000-0000-0000-0000-000000000030', 'Angebot.pdf')
$sql$, 'invalid_target');
reset role;
insert into pg_temp.refused_last_step values ('document_audit_events');
set local role service_role;
select pg_temp.expect_refusal('rename whose audit event is refused', $sql$
  select public.rename_document('26140000-0000-0000-0000-000000000001',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000042', 'Neu.pdf')
$sql$, 'refused_last_step');
select pg_temp.expect_refusal('trash whose audit event is refused', $sql$
  select public.trash_document('26140000-0000-0000-0000-000000000001',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000042')
$sql$, 'refused_last_step');
reset role;
delete from pg_temp.refused_last_step;
set local role service_role;
do $$
begin
  if (select display_name from public.documents where id = '26140000-0000-0000-0000-000000000042') is distinct from 'Angebot.pdf'
    or (select deleted_at from public.documents where id = '26140000-0000-0000-0000-000000000042') is not null
  then raise exception 'a refused change kept its row change'; end if;
end;
$$;

-- Folder copy: every planned folder, document and audit event, or none.
select pg_temp.expect_refusal('folder copy with a foreign source document', $sql$
  select public.copy_document_folder('26140000-0000-0000-0000-000000000001',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000030', null,
    '[{"id":"26140000-0000-0000-0000-000000000060","parentFolderId":null,"name":"Kopie von Ordner"}]',
    '[{"id":"26140000-0000-0000-0000-000000000061","sourceDocumentId":"26140000-0000-0000-0000-000000000043",
       "folderId":"26140000-0000-0000-0000-000000000060",
       "storagePath":"26140000-0000-0000-0000-000000000010/d61/fremd.pdf","displayName":"Kopie von fremd.pdf"}]')
$sql$, 'document_not_found');
select pg_temp.expect_refusal('folder copy with a folder outside the copy', $sql$
  select public.copy_document_folder('26140000-0000-0000-0000-000000000001',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000030', null,
    '[{"id":"26140000-0000-0000-0000-000000000060","parentFolderId":null,"name":"Kopie von Ordner"},
      {"id":"26140000-0000-0000-0000-000000000062","parentFolderId":"26140000-0000-0000-0000-000000000031",
       "name":"Kopie von Unterordner"}]', '[]')
$sql$, 'invalid_target');
select pg_temp.expect_refusal('folder copy whose second document name is taken', $sql$
  select public.copy_document_folder('26140000-0000-0000-0000-000000000001',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000030', null,
    '[{"id":"26140000-0000-0000-0000-000000000060","parentFolderId":null,"name":"Kopie von Ordner"}]',
    '[{"id":"26140000-0000-0000-0000-000000000061","sourceDocumentId":"26140000-0000-0000-0000-000000000040",
       "folderId":"26140000-0000-0000-0000-000000000060",
       "storagePath":"26140000-0000-0000-0000-000000000010/d61/plan.pdf","displayName":"Gleich.pdf"},
      {"id":"26140000-0000-0000-0000-000000000063","sourceDocumentId":"26140000-0000-0000-0000-000000000041",
       "folderId":"26140000-0000-0000-0000-000000000060",
       "storagePath":"26140000-0000-0000-0000-000000000010/d63/foto.jpg","displayName":"gleich.pdf"}]')
$sql$, 'duplicate key value violates unique constraint "documents_unique_active_folder_name_idx"');
do $$
declare
  v_folder public.document_folders;
begin
  if exists (select 1 from public.document_folders where id = '26140000-0000-0000-0000-000000000060')
    or exists (select 1 from public.documents where id = '26140000-0000-0000-0000-000000000061')
  then raise exception 'a refused folder copy left a folder or document behind'; end if;
  v_folder := public.copy_document_folder('26140000-0000-0000-0000-000000000001',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000030', null,
    '[{"id":"26140000-0000-0000-0000-000000000060","parentFolderId":null,"name":"Kopie von Ordner"},
      {"id":"26140000-0000-0000-0000-000000000062","parentFolderId":"26140000-0000-0000-0000-000000000060",
       "name":"Kopie von Unterordner"}]',
    '[{"id":"26140000-0000-0000-0000-000000000061","sourceDocumentId":"26140000-0000-0000-0000-000000000041",
       "folderId":"26140000-0000-0000-0000-000000000062",
       "storagePath":"26140000-0000-0000-0000-000000000010/d61/foto.jpg","displayName":"Kopie von foto.jpg"}]');
  if v_folder.id is distinct from '26140000-0000-0000-0000-000000000060'
    or (select folder_id from public.documents where id = '26140000-0000-0000-0000-000000000061')
      is distinct from '26140000-0000-0000-0000-000000000062'
    or (select count(*) from public.document_audit_events where event_type = 'copied'
      and (folder_id = '26140000-0000-0000-0000-000000000060'
        or document_id = '26140000-0000-0000-0000-000000000061')) <> 2
  then raise exception 'the folder copy did not write its folders, document and audit events'; end if;
end;
$$;

-- Folder deletion: every document of the subtree with its audit event and
-- every folder, or nothing.
reset role;
insert into pg_temp.refused_last_step values ('document_folders');
set local role service_role;
select pg_temp.expect_refusal('folder deletion whose folder update is refused', $sql$
  select public.delete_document_folder('26140000-0000-0000-0000-000000000001',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000030')
$sql$, 'refused_last_step');
reset role;
delete from pg_temp.refused_last_step;
set local role service_role;
do $$
declare
  v_org constant uuid := '26140000-0000-0000-0000-000000000010';
  v_trashed integer;
begin
  if exists (select 1 from public.documents where folder_id in (
      '26140000-0000-0000-0000-000000000030', '26140000-0000-0000-0000-000000000031') and deleted_at is not null)
  then raise exception 'a refused folder deletion trashed documents'; end if;
  perform pg_temp.expect_refusal('deletion of a foreign folder', format($sql$
    select public.delete_document_folder(%L, %L, '26140000-0000-0000-0000-000000000030')
  $sql$, '26140000-0000-0000-0000-000000000003', '26140000-0000-0000-0000-000000000011'), 'folder_not_found');
  v_trashed := public.delete_document_folder('26140000-0000-0000-0000-000000000001', v_org,
    '26140000-0000-0000-0000-000000000030');
  if v_trashed is distinct from 3
    or exists (select 1 from public.document_folders where id in (
      '26140000-0000-0000-0000-000000000030', '26140000-0000-0000-0000-000000000031') and deleted_at is null)
    or (select count(*) from public.document_audit_events where event_type = 'deleted'
      and folder_id = '26140000-0000-0000-0000-000000000030') <> 3
  then raise exception 'the folder deletion did not trash its subtree with the audit events'; end if;
end;
$$;

-- A deleted folder refuses arrivals. A restore falls back to the library root.
-- The live folder of a second organization is just as unavailable as a deleted one.
reset role;
insert into public.document_folders (id, organization_id, name, created_by) values
('26140000-0000-0000-0000-000000000032', '26140000-0000-0000-0000-000000000011',
 'Fremder Ordner', '26140000-0000-0000-0000-000000000003');
set local role service_role;
do $$
declare
  v_org constant uuid := '26140000-0000-0000-0000-000000000010';
  v_admin constant uuid := '26140000-0000-0000-0000-000000000001';
  v_document constant uuid := '26140000-0000-0000-0000-000000000041';
  v_deleted constant uuid := '26140000-0000-0000-0000-000000000031';
  v_foreign constant uuid := '26140000-0000-0000-0000-000000000032';
  v_folder uuid;
begin
  perform public.restore_document(v_admin, v_org, v_document, 'alter Name.jpg');
  if (select display_name from public.documents where id = v_document) is distinct from 'foto (1).jpg' then
    raise exception 'a restore stored the name the caller sent'; end if;
  if not exists (select 1 from public.documents where id = v_document and folder_id is null and deleted_at is null)
    or not exists (select 1 from public.document_audit_events where document_id = v_document
      and event_type = 'restored' and event_payload ->> 'restoredToRoot' = 'true')
  then raise exception 'restore did not record the return to the root after folder deletion'; end if;
  foreach v_folder in array array[v_deleted, v_foreign] loop
    perform pg_temp.expect_refusal('move into an unavailable folder', format(
      'select public.move_document(%L, %L, %L, %L, %L)', v_admin, v_org, v_document, v_folder, 'alt.jpg'
    ), 'folder_not_found');
    perform pg_temp.expect_refusal('upload into an unavailable folder', format(
      'select public.finalize_document_upload(%L, %L, gen_random_uuid(), %L, %L, %L, %L, %L, %L, 10, null, null)',
      v_admin, v_org, v_folder, v_org || '/new/file.pdf', 'file.pdf', 'file.pdf', 'other', 'application/pdf'
    ), 'folder_not_found');
  end loop;
  perform pg_temp.expect_refusal('restore in a foreign organization', format(
    'select public.restore_document(%L, %L, %L, %L)', '26140000-0000-0000-0000-000000000003',
    '26140000-0000-0000-0000-000000000011', '26140000-0000-0000-0000-000000000040', 'plan.pdf'
  ), 'document_not_found');
end;
$$;

-- A new folder has a live parent of its organization. A copy names the path of
-- the file it copied: a source that has another file by now is refused, and a
-- refused copy writes nothing. A folder copy takes no document from outside the
-- folder, and no copy takes a protected one.
reset role;
insert into public.document_folders (id, organization_id, name, created_by) values
('26140000-0000-0000-0000-0000000000b0', '26140000-0000-0000-0000-000000000010', 'Vorlagen',
 '26140000-0000-0000-0000-000000000001');
insert into public.documents (
  id, organization_id, folder_id, storage_path, original_file_name, display_name, category, mime_type, size_bytes,
  uploaded_by
) values
('26140000-0000-0000-0000-0000000000b2', '26140000-0000-0000-0000-000000000010',
 '26140000-0000-0000-0000-0000000000b0', '26140000-0000-0000-0000-000000000010/b2/alt.pdf', 'alt.pdf', 'Vorlage.pdf',
 'report', 'application/pdf', 10, '26140000-0000-0000-0000-000000000001'),
('26140000-0000-0000-0000-0000000000b3', '26140000-0000-0000-0000-000000000010',
 null, '26140000-0000-0000-0000-000000000010/b3/zeugnis.pdf', 'zeugnis.pdf',
 'zeugnis.pdf', 'other', 'application/pdf', 10, '26140000-0000-0000-0000-000000000001');
insert into public.personnel_documents (organization_id, employee_record_id, document_id, document_type, access_class) values
('26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000090',
 '26140000-0000-0000-0000-0000000000b3', 'Zeugnis', 'personnel_standard');
set local role service_role;
do $$
declare
  v_org constant uuid := '26140000-0000-0000-0000-000000000010';
  v_foreign_org constant uuid := '26140000-0000-0000-0000-000000000011';
  v_admin constant uuid := '26140000-0000-0000-0000-000000000001';
  v_employee constant uuid := '26140000-0000-0000-0000-000000000002';
  v_outsider constant uuid := '26140000-0000-0000-0000-000000000003';
  v_office constant uuid := '26140000-0000-0000-0000-000000000004';
  v_deleted constant uuid := '26140000-0000-0000-0000-000000000031';
  v_foreign constant uuid := '26140000-0000-0000-0000-000000000032';
  v_source_folder constant uuid := '26140000-0000-0000-0000-0000000000b0';
  v_source constant uuid := '26140000-0000-0000-0000-0000000000b2';
  v_protected constant uuid := '26140000-0000-0000-0000-0000000000b3';
  v_outside constant uuid := '26140000-0000-0000-0000-000000000041';
  v_copy constant uuid := '26140000-0000-0000-0000-0000000000b4';
  v_copied_folder constant uuid := '26140000-0000-0000-0000-0000000000b5';
  v_old_path constant text := v_org || '/b2/alt.pdf';
  v_new_path constant text := v_org || '/b2/neu.png';
  v_create constant text := 'select public.create_document_folder(%L, %L, %L, %L)';
  v_copy_file constant text := 'select public.copy_document_file(%L, %L, %L, %L, %L, %L, %L, %L)';
  v_copy_folder constant text := 'select public.copy_document_folder(%L, %L, %L, %L, %L, %L)';
  v_target uuid;
  v_case record;
  v_folder public.document_folders;
  v_document public.documents;
begin
  v_folder := public.create_document_folder(v_office, v_org, v_source_folder, 'Pläne');
  if (v_folder.organization_id, v_folder.parent_folder_id, v_folder.name, v_folder.created_by)
    is distinct from (v_org, v_source_folder, 'Pläne'::text, v_office)
  then raise exception 'the new folder was not stored as sent'; end if;
  perform pg_temp.expect_refusal('new folder by a field worker', format(v_create, v_employee, v_org, null, 'Nein'), 'not_authorized');
  perform pg_temp.expect_refusal('new folder in a foreign organization', format(v_create, v_admin, v_foreign_org, null, 'Nein'), 'not_authorized');

  perform public.finalize_document_version_upload(v_admin, v_org, v_source, 1, v_new_path, 'neu.png', 'image/png', 20);
  for v_case in select * from (values
    ('of the older file', v_admin, v_org, v_source, v_old_path, 'version_conflict'),
    ('by a field worker', v_employee, v_org, v_source, v_new_path, 'not_authorized'),
    ('into a foreign organization', v_outsider, v_foreign_org, v_source, v_new_path, 'document_not_found'),
    ('of a protected document', v_admin, v_org, v_protected, v_org || '/b3/zeugnis.pdf', 'protected_document_boundary')
  ) as cases(label, actor, organization, source, path, refusal) loop
    perform pg_temp.expect_refusal('document copy ' || v_case.label, format(v_copy_file, v_case.actor,
      v_case.organization, v_case.source, v_case.path, v_copy, null, v_org || '/kopie-b4', 'Kopie'), v_case.refusal);
  end loop;
  for v_case in select * from (values
    ('of the older file', v_admin, v_org, v_source_folder, v_source, v_old_path, 'version_conflict'),
    ('by a field worker', v_employee, v_org, v_source_folder, v_source, v_new_path, 'not_authorized'),
    ('into a foreign organization', v_outsider, v_foreign_org, v_source_folder, v_source, v_new_path, 'folder_not_found'),
    ('with a document from outside', v_admin, v_org, v_source_folder, v_outside, null, 'document_not_found'),
    ('with a protected document', v_admin, v_org, v_source_folder, v_protected, null, 'document_not_found')
  ) as cases(label, actor, organization, folder, source, path, refusal) loop
    perform pg_temp.expect_refusal('folder copy ' || v_case.label, format(v_copy_folder, v_case.actor,
      v_case.organization, v_case.folder, null,
      jsonb_build_array(jsonb_build_object('id', v_copied_folder, 'parentFolderId', null, 'name', 'Kopie')),
      jsonb_build_array(jsonb_build_object('id', v_copy, 'sourceDocumentId', v_case.source,
        'sourceStoragePath', v_case.path, 'folderId', v_copied_folder, 'storagePath', v_org || '/kopie-b4',
        'displayName', 'Kopie'))), v_case.refusal);
  end loop;
  foreach v_target in array array[v_deleted, v_foreign] loop
    perform pg_temp.expect_refusal('new folder in an unavailable folder', format(v_create, v_admin, v_org, v_target, 'Nein'), 'folder_not_found');
    perform pg_temp.expect_refusal('document copy into an unavailable folder', format(v_copy_file, v_admin, v_org,
      v_source, v_new_path, v_copy, v_target, v_org || '/kopie-b4', 'Kopie'), 'folder_not_found');
    perform pg_temp.expect_refusal('folder copy into an unavailable folder', format(v_copy_folder, v_admin, v_org,
      v_source_folder, v_target, '[]', '[]'), 'folder_not_found');
  end loop;
  perform pg_temp.expect_refusal('folder copy into its own folder', format(v_copy_folder, v_admin, v_org,
    v_source_folder, v_folder.id,
    jsonb_build_array(jsonb_build_object('id', v_copied_folder, 'parentFolderId', v_folder.id, 'name', 'Kopie')),
    '[]'), 'invalid_target');
  perform pg_temp.expect_refusal('folder copy with one document twice', format(v_copy_folder, v_admin, v_org,
    v_source_folder, null,
    jsonb_build_array(jsonb_build_object('id', v_copied_folder, 'parentFolderId', null, 'name', 'Kopie')),
    (select jsonb_agg(jsonb_build_object('id', planned.id, 'sourceDocumentId', v_source,
      'sourceStoragePath', v_new_path, 'folderId', v_copied_folder, 'storagePath', v_org || '/' || planned.id,
      'displayName', planned.id))
    from unnest(array[v_copy, '26140000-0000-0000-0000-0000000000b6']) as planned(id))), 'document_not_found');
  if exists (select 1 from public.documents where id = v_copy)
    or exists (select 1 from public.document_folders where id = v_copied_folder
      or (name = 'Nein' and organization_id in (v_org, v_foreign_org)))
    or exists (select 1 from public.document_audit_events where organization_id = v_org
      and event_payload ->> 'copiedFromDocumentId' = v_source::text)
  then raise exception 'a refused copy or new folder left a row behind'; end if;

  v_document := public.copy_document_file(v_office, v_org, v_source, v_new_path, v_copy, v_source_folder, v_org || '/kopie-b4', 'Kopie');
  perform public.copy_document_folder(v_office, v_org, v_source_folder, null,
    jsonb_build_array(jsonb_build_object('id', v_copied_folder, 'parentFolderId', null, 'name', 'Kopie')),
    jsonb_build_array(jsonb_build_object('id', '26140000-0000-0000-0000-0000000000b6', 'sourceDocumentId', v_source,
      'sourceStoragePath', v_new_path, 'folderId', v_copied_folder, 'storagePath', v_org || '/kopie-b6', 'displayName', 'Kopie')));
  if (select count(*) from public.documents copied
      join public.document_audit_events event on event.document_id = copied.id and event.event_type = 'copied'
      where copied.copied_from_document_id = v_source and copied.original_file_name = 'neu.png'
        and copied.mime_type = 'image/png' and copied.size_bytes = 20
        and event.event_payload ->> 'sourceStoragePath' = v_new_path) <> 2
  then raise exception 'a copy does not describe the file it was made from'; end if;
end;
$$;

-- A move may change the parent, but cannot create a cycle or cross organizations.
do $$
declare
  v_org constant uuid := '26140000-0000-0000-0000-000000000010';
  v_admin constant uuid := '26140000-0000-0000-0000-000000000001';
  v_root constant uuid := '26140000-0000-0000-0000-000000000060';
  v_child constant uuid := '26140000-0000-0000-0000-000000000062';
  v_grandchild constant uuid := '26140000-0000-0000-0000-000000000064';
  v_foreign constant uuid := '26140000-0000-0000-0000-000000000032';
  v_deleted constant uuid := '26140000-0000-0000-0000-000000000031';
  v_move constant text := 'select public.move_document_folder(%L, %L, %L, %L)';
  v_target uuid;
  v_folder public.document_folders;
begin
  perform pg_temp.expect_refusal('field worker moving a folder', format(v_move,
    '26140000-0000-0000-0000-000000000002', v_org, v_child, null), 'not_authorized');
  foreach v_target in array array[v_foreign, v_deleted] loop
    perform pg_temp.expect_refusal('unavailable source', format(v_move, v_admin, v_org, v_target, null), 'folder_not_found');
    perform pg_temp.expect_refusal('unavailable parent', format(v_move, v_admin, v_org, v_root, v_target), 'folder_not_found');
  end loop;
  perform pg_temp.expect_refusal('current parent', format(v_move, v_admin, v_org, v_child, v_root), 'invalid_target');
  perform pg_temp.expect_refusal('self', format(v_move, v_admin, v_org, v_root, v_root), 'invalid_target');
  insert into public.document_folders (id, organization_id, parent_folder_id, name, created_by)
  values (v_grandchild, v_org, v_child, 'Fotos', v_admin);
  perform pg_temp.expect_refusal('descendant', format(v_move, v_admin, v_org, v_root, v_grandchild), 'invalid_target');
  v_folder := public.move_document_folder(v_admin, v_org, v_child, null);
  if v_folder.id is distinct from v_child or v_folder.parent_folder_id is not null then
    raise exception 'the folder did not move to the library root';
  end if;
end;
$$;

-- Export: the report document, its link, the artifact relation and action and
-- the audit event, or nothing. A field worker exports an assigned job's
-- artifact, never a project artifact. Only a customer-facing revision is
-- exported: an internal one stays out of the documents, even for a manager.
do $$
declare
  v_org constant uuid := '26140000-0000-0000-0000-000000000010';
  v_admin constant uuid := '26140000-0000-0000-0000-000000000001';
  v_employee constant uuid := '26140000-0000-0000-0000-000000000002';
  v_result jsonb;
begin
  perform public.create_work_artifact_revision(
    p_organization_id => v_org, p_artifact_id => '26140000-0000-0000-0000-000000000070',
    p_revision_id => '26140000-0000-0000-0000-000000000071', p_job_id => null,
    p_project_id => '26140000-0000-0000-0000-000000000020', p_kind => 'work_report',
    p_visibility => 'customer_facing', p_title => 'Projektbericht',
    p_content => '{"summary":"Anlage geprüft","performedWork":"Filter gereinigt","visitStartedAt":"2026-09-01T06:00:00Z","visitEndedAt":"2026-09-01T07:00:00Z"}'::jsonb,
    p_captured_at => now(), p_correction_reason => null, p_corrects_revision_id => null,
    p_expected_version => null, p_submit => false, p_submit_action_id => null, p_actor_id => v_admin);
  perform public.create_work_artifact_revision(
    p_organization_id => v_org, p_artifact_id => '26140000-0000-0000-0000-000000000072',
    p_revision_id => '26140000-0000-0000-0000-000000000073', p_job_id => '26140000-0000-0000-0000-000000000022',
    p_project_id => null, p_kind => 'work_report', p_visibility => 'customer_facing', p_title => 'Auftragsbericht',
    p_content => '{"summary":"Anlage geprüft","performedWork":"Filter gereinigt","visitStartedAt":"2026-09-01T06:00:00Z","visitEndedAt":"2026-09-01T07:00:00Z"}'::jsonb,
    p_captured_at => now(), p_correction_reason => null, p_corrects_revision_id => null,
    p_expected_version => null, p_submit => false, p_submit_action_id => null, p_actor_id => v_employee);

  perform pg_temp.expect_refusal('project export by a field worker', format($sql$
    select public.export_work_artifact(%L, %L, '26140000-0000-0000-0000-000000000070',
      '26140000-0000-0000-0000-000000000071', '26140000-0000-0000-0000-000000000074',
      '26140000-0000-0000-0000-000000000075',
      (select version from public.work_artifacts where id = '26140000-0000-0000-0000-000000000070'),
      '26140000-0000-0000-0000-000000000076', %L, 'bericht.html', 10, 'v1', repeat('a', 64))
  $sql$, v_org, v_employee, v_org || '/work-artifact-exports/71/v1-a.html'), 'work_artifact_not_authorized');
  perform pg_temp.expect_refusal('project finalize by a field worker', format($sql$
    select public.finalize_work_artifact_export(%L, %L, '26140000-0000-0000-0000-000000000070',
      '26140000-0000-0000-0000-000000000071', '26140000-0000-0000-0000-000000000074',
      '26140000-0000-0000-0000-000000000075',
      (select version from public.work_artifacts where id = '26140000-0000-0000-0000-000000000070'),
      '26140000-0000-0000-0000-000000000040', 'v1', repeat('a', 64))
  $sql$, v_org, v_employee), 'work_artifact_not_authorized');
  perform pg_temp.expect_refusal('export on a stale version', format($sql$
    select public.export_work_artifact(%L, %L, '26140000-0000-0000-0000-000000000070',
      '26140000-0000-0000-0000-000000000071', '26140000-0000-0000-0000-000000000074',
      '26140000-0000-0000-0000-000000000075', 99,
      '26140000-0000-0000-0000-000000000076', %L, 'bericht.html', 10, 'v1', repeat('a', 64))
  $sql$, v_org, v_admin, v_org || '/work-artifact-exports/71/v1-a.html'), 'work_artifact_stale_version');
  perform pg_temp.expect_refusal('export by another organization', format($sql$
    select public.export_work_artifact(%L, %L, '26140000-0000-0000-0000-000000000070',
      '26140000-0000-0000-0000-000000000071', '26140000-0000-0000-0000-000000000074',
      '26140000-0000-0000-0000-000000000075', 1,
      '26140000-0000-0000-0000-000000000076', %L, 'bericht.html', 10, 'v1', repeat('a', 64))
  $sql$, '26140000-0000-0000-0000-000000000011', '26140000-0000-0000-0000-000000000003',
    '26140000-0000-0000-0000-000000000011/work-artifact-exports/71/v1-a.html'), 'work_artifact_not_found');
  perform public.create_work_artifact_revision(
    p_organization_id => v_org, p_artifact_id => '26140000-0000-0000-0000-000000000080',
    p_revision_id => '26140000-0000-0000-0000-000000000081', p_job_id => '26140000-0000-0000-0000-000000000022',
    p_project_id => null, p_kind => 'work_report', p_visibility => 'internal_only', p_title => 'Interne Notiz',
    p_content => '{"summary":"Anlage geprüft","performedWork":"Filter gereinigt","visitStartedAt":"2026-09-01T06:00:00Z","visitEndedAt":"2026-09-01T07:00:00Z"}'::jsonb,
    p_captured_at => now(), p_correction_reason => null, p_corrects_revision_id => null,
    p_expected_version => null, p_submit => false, p_submit_action_id => null, p_actor_id => v_admin);
  perform pg_temp.expect_refusal('export of an internal revision', format($sql$
    select public.export_work_artifact(%L, %L, '26140000-0000-0000-0000-000000000080',
      '26140000-0000-0000-0000-000000000081', '26140000-0000-0000-0000-000000000082',
      '26140000-0000-0000-0000-000000000083',
      (select version from public.work_artifacts where id = '26140000-0000-0000-0000-000000000080'),
      '26140000-0000-0000-0000-000000000084', %L, 'intern.html', 10, 'v1', repeat('c', 64))
  $sql$, v_org, v_admin, v_org || '/work-artifact-exports/81/v1-c.html'),
    'work_artifact_export_requires_customer_visibility');
  perform pg_temp.expect_refusal('finalize of an internal revision', format($sql$
    select public.finalize_work_artifact_export(%L, %L, '26140000-0000-0000-0000-000000000080',
      '26140000-0000-0000-0000-000000000081', '26140000-0000-0000-0000-000000000082',
      '26140000-0000-0000-0000-000000000083',
      (select version from public.work_artifacts where id = '26140000-0000-0000-0000-000000000080'),
      '26140000-0000-0000-0000-000000000040', 'v1', repeat('c', 64))
  $sql$, v_org, v_admin), 'work_artifact_export_requires_customer_visibility');
  if exists (select 1 from public.documents where id in (
      '26140000-0000-0000-0000-000000000076', '26140000-0000-0000-0000-000000000084'))
    or exists (select 1 from public.document_links where document_id in (
      '26140000-0000-0000-0000-000000000076', '26140000-0000-0000-0000-000000000084'))
    or exists (select 1 from public.work_artifact_revision_documents
      where revision_id = '26140000-0000-0000-0000-000000000081')
    or exists (select 1 from public.work_artifact_actions
      where artifact_id = '26140000-0000-0000-0000-000000000080' and action_type = 'exported')
  then raise exception 'a refused export left its document, link, relation or action behind'; end if;

  v_result := public.export_work_artifact(v_org, v_admin, '26140000-0000-0000-0000-000000000070',
    '26140000-0000-0000-0000-000000000071', '26140000-0000-0000-0000-000000000074',
    '26140000-0000-0000-0000-000000000075',
    (select version from public.work_artifacts where id = '26140000-0000-0000-0000-000000000070'),
    '26140000-0000-0000-0000-000000000076', v_org || '/work-artifact-exports/71/v1-a.html', 'bericht.html',
    10, 'v1', repeat('a', 64));
  if (v_result->>'documentId')::uuid is distinct from '26140000-0000-0000-0000-000000000076'
    or (v_result->>'duplicate')::boolean
    or not exists (select 1 from public.document_links where document_id = '26140000-0000-0000-0000-000000000076'
      and project_id = '26140000-0000-0000-0000-000000000020')
    or not exists (select 1 from public.work_artifact_revision_documents
      where document_id = '26140000-0000-0000-0000-000000000076' and relation = 'rendered_export')
    or not exists (select 1 from public.work_artifact_actions
      where artifact_id = '26140000-0000-0000-0000-000000000070' and action_type = 'exported')
    or not exists (select 1 from public.document_audit_events
      where document_id = '26140000-0000-0000-0000-000000000076' and event_type = 'uploaded')
  then raise exception 'the export did not write its document, link, relation, action and audit event'; end if;
  -- The same content again returns the committed export and writes nothing.
  v_result := public.export_work_artifact(v_org, v_admin, '26140000-0000-0000-0000-000000000070',
    '26140000-0000-0000-0000-000000000071', '26140000-0000-0000-0000-000000000077',
    '26140000-0000-0000-0000-000000000078', 0, '26140000-0000-0000-0000-000000000079',
    v_org || '/work-artifact-exports/71/v1-a.html', 'bericht.html', 10, 'v1', repeat('a', 64));
  if not (v_result->>'duplicate')::boolean
    or (v_result->>'documentId')::uuid is distinct from '26140000-0000-0000-0000-000000000076'
    or exists (select 1 from public.documents where id = '26140000-0000-0000-0000-000000000079')
  then raise exception 'a repeated export wrote a second document'; end if;

  -- The field worker exports the assigned job's artifact.
  v_result := public.export_work_artifact(v_org, v_employee, '26140000-0000-0000-0000-000000000072',
    '26140000-0000-0000-0000-000000000073', '26140000-0000-0000-0000-00000000007a',
    '26140000-0000-0000-0000-00000000007b',
    (select version from public.work_artifacts where id = '26140000-0000-0000-0000-000000000072'),
    '26140000-0000-0000-0000-00000000007c', v_org || '/work-artifact-exports/73/v1-b.html', 'auftrag.html',
    10, 'v1', repeat('b', 64));
  if not exists (select 1 from public.document_links where document_id = '26140000-0000-0000-0000-00000000007c'
      and job_id = '26140000-0000-0000-0000-000000000022')
  then raise exception 'the field worker''s job export was not linked to the job'; end if;
end;
$$;

-- Signature uploads: only a document id the server reserved before the document
-- existed can be discarded, only by its uploader and only while no artifact uses
-- it. The discard deletes the document with its links and records the deletion.
do $$
declare
  v_org constant uuid := '26140000-0000-0000-0000-000000000010';
  v_admin constant uuid := '26140000-0000-0000-0000-000000000001';
  v_employee constant uuid := '26140000-0000-0000-0000-000000000002';
  v_artifact constant uuid := '26140000-0000-0000-0000-000000000072';
  v_path text;
begin
  perform pg_temp.expect_refusal('reservation of another organization''s artifact', format($sql$
    select public.reserve_work_artifact_signature_upload(%L, %L, %L, '26140000-0000-0000-0000-0000000000a0')
  $sql$, '26140000-0000-0000-0000-000000000003', '26140000-0000-0000-0000-000000000011', v_artifact),
    'work_artifact_not_found');
  perform pg_temp.expect_refusal('reservation of an existing document', format($sql$
    select public.reserve_work_artifact_signature_upload(%L, %L, %L, '26140000-0000-0000-0000-000000000051')
  $sql$, v_employee, v_org, v_artifact), 'work_artifact_signature_upload_taken');
  -- The field worker's own photo upload was never reserved, so it is not discarded.
  perform pg_temp.expect_refusal('discard of an unreserved own photo', format($sql$
    select public.discard_work_artifact_signature_upload(%L, %L, '26140000-0000-0000-0000-000000000051')
  $sql$, v_employee, v_org), 'work_artifact_signature_not_discardable');

  perform public.reserve_work_artifact_signature_upload(v_employee, v_org, v_artifact,
    '26140000-0000-0000-0000-0000000000a1');
  if not exists (
    select 1 from public.storage_purge_queue
    where organization_id = v_org
      and storage_path = v_org || '/staging/26140000-0000-0000-0000-0000000000a1/' || v_employee || '/Unterschrift.png'
      and purge_after = now() + interval '8 days'
  ) then raise exception 'the web signature reservation did not queue its staging key'; end if;
  perform public.finalize_document_upload(v_employee, v_org, '26140000-0000-0000-0000-0000000000a1',
    null, v_org || '/a1/unterschrift.png', 'unterschrift.png', 'unterschrift.png', 'photo', 'image/png', 20,
    'job', '26140000-0000-0000-0000-000000000022');
  perform pg_temp.expect_refusal('discard of another person''s reservation', format($sql$
    select public.discard_work_artifact_signature_upload(%L, %L, '26140000-0000-0000-0000-0000000000a1')
  $sql$, v_admin, v_org), 'work_artifact_signature_not_discardable');

  -- A reserved upload that a revision uses as its signature stays.
  perform public.reserve_work_artifact_signature_upload(v_employee, v_org, v_artifact,
    '26140000-0000-0000-0000-0000000000a2');
  perform public.finalize_document_upload(v_employee, v_org, '26140000-0000-0000-0000-0000000000a2',
    null, v_org || '/a2/unterschrift.png', 'unterschrift.png', 'unterschrift (1).png', 'photo', 'image/png', 20,
    'job', '26140000-0000-0000-0000-000000000022');
  insert into public.work_artifact_revision_documents (
    id, organization_id, revision_id, document_id, relation, description, created_by
  ) values (
    '26140000-0000-0000-0000-0000000000a3', v_org, '26140000-0000-0000-0000-000000000073',
    '26140000-0000-0000-0000-0000000000a2', 'signature_mark', 'Erfasste Unterschrift', v_employee
  );
  perform pg_temp.expect_refusal('discard of a used signature', format($sql$
    select public.discard_work_artifact_signature_upload(%L, %L, '26140000-0000-0000-0000-0000000000a2')
  $sql$, v_employee, v_org), 'work_artifact_signature_in_use');
  if not exists (select 1 from public.documents where id = '26140000-0000-0000-0000-0000000000a2')
    or not exists (select 1 from public.documents where id = '26140000-0000-0000-0000-000000000051')
  then raise exception 'a refused discard deleted its document'; end if;

  v_path := public.discard_work_artifact_signature_upload(v_employee, v_org,
    '26140000-0000-0000-0000-0000000000a1');
  if v_path is distinct from v_org || '/a1/unterschrift.png'
    or exists (select 1 from public.documents where id = '26140000-0000-0000-0000-0000000000a1')
    or exists (select 1 from public.document_links where document_id = '26140000-0000-0000-0000-0000000000a1')
    or exists (select 1 from public.work_artifact_signature_uploads
      where document_id = '26140000-0000-0000-0000-0000000000a1')
    or not exists (select 1 from public.document_audit_events
      where event_type = 'permanently_deleted' and actor_id = v_employee
        and event_payload->>'documentId' = '26140000-0000-0000-0000-0000000000a1'
        and event_payload->>'reason' = 'discarded_signature_upload')
  then raise exception 'the discard did not delete the reserved upload with its audit event'; end if;
end;
$$;

-- The uploader's access ends between the server's check and the write: nothing is deleted.
do $$
begin
  perform public.reserve_work_artifact_signature_upload('26140000-0000-0000-0000-000000000002',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-000000000072',
    '26140000-0000-0000-0000-0000000000a4');
  perform public.finalize_document_upload('26140000-0000-0000-0000-000000000002',
    '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-0000000000a4', null,
    '26140000-0000-0000-0000-000000000010/a4/unterschrift.png', 'unterschrift.png', 'unterschrift (2).png',
    'photo', 'image/png', 20, 'job', '26140000-0000-0000-0000-000000000022');
end;
$$;
reset role;
insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at)
select record.organization_id, record.id, 'suspended', now() from public.employee_records record
where record.organization_id = '26140000-0000-0000-0000-000000000010'
  and record.user_id = '26140000-0000-0000-0000-000000000002'
on conflict (employee_record_id) do update set state = 'suspended', state_effective_at = now();
set local role service_role;
do $$
begin
  perform pg_temp.expect_refusal('discard by a suspended uploader', $sql$
    select public.discard_work_artifact_signature_upload('26140000-0000-0000-0000-000000000002',
      '26140000-0000-0000-0000-000000000010', '26140000-0000-0000-0000-0000000000a4')
  $sql$, 'work_artifact_signature_not_discardable');
  if not exists (select 1 from public.documents where id = '26140000-0000-0000-0000-0000000000a4')
  then raise exception 'a suspended uploader deleted their signature'; end if;
end;
$$;
reset role;
update public.personnel_access_lifecycles set state = 'active' where employee_record_id = (
  select id from public.employee_records where organization_id = '26140000-0000-0000-0000-000000000010'
    and user_id = '26140000-0000-0000-0000-000000000002');
set local role service_role;

-- Only the service role executes the write functions; their helpers nobody.
do $$
declare
  v_function text;
  v_role text;
begin
  foreach v_function in array array[
    'public.finalize_document_upload(uuid, uuid, uuid, uuid, text, text, text, text, text, bigint, text, uuid)',
    'public.finalize_document_version_upload(uuid, uuid, uuid, integer, text, text, text, bigint)',
    'public.delete_document_folder(uuid, uuid, uuid)',
    'public.move_document_folder(uuid, uuid, uuid, uuid)',
    'public.reserve_work_artifact_signature_upload(uuid, uuid, uuid, uuid)',
    'public.discard_work_artifact_signature_upload(uuid, uuid, uuid)',
    'public.update_document_links(uuid, uuid, uuid, uuid[], uuid[], uuid[], uuid[], uuid[], uuid[], uuid[], uuid[])',
    'public.copy_document_folder(uuid, uuid, uuid, uuid, jsonb, jsonb)',
    'public.rename_document(uuid, uuid, uuid, text)',
    'public.update_document_category(uuid, uuid, uuid, text)',
    'public.move_document(uuid, uuid, uuid, uuid, text)',
    'public.copy_document(uuid, uuid, uuid, uuid, uuid, text, text)',
    'public.copy_document_file(uuid, uuid, uuid, text, uuid, uuid, text, text)',
    'public.create_document_folder(uuid, uuid, uuid, text)',
    'public.trash_document(uuid, uuid, uuid)',
    'public.restore_document(uuid, uuid, uuid, text)',
    'public.permanently_delete_document(uuid, uuid, uuid)',
    'public.finalize_work_artifact_export(uuid, uuid, uuid, uuid, uuid, uuid, bigint, uuid, text, text)',
    'public.export_work_artifact(uuid, uuid, uuid, uuid, uuid, uuid, bigint, uuid, text, text, bigint, text, text)'
  ] loop
    if not has_function_privilege('service_role', v_function, 'execute') then
      raise exception '% lost its service_role grant', v_function;
    end if;
    foreach v_role in array array['public', 'anon', 'authenticated'] loop
      if (v_role = 'public' and exists (
          select 1 from pg_proc proc, aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) acl
          where proc.oid = v_function::regprocedure and acl.grantee = 0 and acl.privilege_type = 'EXECUTE'))
        or (v_role is distinct from 'public' and has_function_privilege(v_role, v_function, 'execute'))
      then
        raise exception '% is executable by %', v_function, v_role;
      end if;
    end loop;
  end loop;
  foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
    if has_table_privilege(v_role, 'public.work_artifact_signature_uploads', 'insert, update, delete')
      or (v_role is distinct from 'service_role'
        and has_table_privilege(v_role, 'public.work_artifact_signature_uploads', 'select'))
    then raise exception 'the signature upload reservations are reachable by %', v_role; end if;
  end loop;
  foreach v_function in array array[
    'app_private.lock_active_document(uuid, uuid, uuid)',
    'app_private.lock_document_folders(uuid)',
    'app_private.live_document_folder_tree(uuid, uuid)',
    'app_private.assert_work_artifact_export_allowed(uuid, uuid, uuid, uuid)'
  ] loop
    if has_function_privilege('service_role', v_function, 'execute')
      or has_function_privilege('authenticated', v_function, 'execute')
    then raise exception '% is executable by a client or the service role', v_function; end if;
  end loop;
end;
$$;

rollback;
