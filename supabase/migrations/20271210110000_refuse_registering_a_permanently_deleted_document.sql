-- A document id registers at most once, also after its permanent deletion
-- (werk-flow/werkflow-planning#835). A phone resends a photo's registration
-- until it hears an answer, and the server's check for an earlier
-- registration ran apart from the write: a resend that checked before a
-- first send committed, and that registered only after an Admin permanently
-- deleted that photo, registered the deleted photo again. Now the
-- registration and the deletion of one document id take one lock, and the
-- registration refuses an id whose permanent deletion committed, in the same
-- transaction as its insert.

-- The permanent deletions of one organization, by document id: every
-- registration reads it.
create index document_audit_events_permanently_deleted_document_idx
  on public.document_audit_events (organization_id, (event_payload ->> 'documentId'))
  where event_type = 'permanently_deleted';

-- Orders the registration and the permanent deletion of one document id. Only
-- the definer functions below call it, so no role executes it.
create function app_private.lock_document_id(p_document_id uuid)
returns void
language sql
volatile
security invoker
set search_path to ''
as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('document_id:' || p_document_id::text, 0));
$$;

revoke all on function app_private.lock_document_id(uuid) from public, anon, authenticated, service_role;

-- Refuses an id whose permanent deletion committed with `already_finalized`,
-- the answer for an id a registration took: the id was registered once. The
-- deletion takes the same lock, so it either committed before this check and
-- is seen here, or waits until this registration ended. Otherwise as in
-- 20261108120001_keep_filed_documents_for_their_retention_period.sql.
create or replace function public.finalize_document_upload(
  p_actor_id uuid,
  p_organization_id uuid,
  p_document_id uuid,
  p_folder_id uuid,
  p_storage_path text,
  p_original_file_name text,
  p_display_name text,
  p_category text,
  p_mime_type text,
  p_size_bytes bigint,
  p_link_kind text,
  p_link_target_id uuid
)
returns public.documents
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_document public.documents;
  v_constraint text;
  v_job_id uuid := case when p_link_kind = 'job' then p_link_target_id end;
  v_project_id uuid := case when p_link_kind = 'project' then p_link_target_id end;
  v_client_id uuid := case when p_link_kind = 'client' then p_link_target_id end;
  v_employee_id uuid := case when p_link_kind = 'employee' then p_link_target_id end;
  v_request_id uuid := case when p_link_kind = 'request' then p_link_target_id end;
  v_equipment_id uuid := case when p_link_kind = 'equipment' then p_link_target_id end;
  v_service_case_id uuid := case when p_link_kind = 'service_case' then p_link_target_id end;
  v_coverage_id uuid := case when p_link_kind = 'maintenance_coverage' then p_link_target_id end;
  v_target_payload jsonb;
begin
  if (p_link_kind is null) <> (p_link_target_id is null)
    or p_link_kind not in (
      'job', 'project', 'client', 'employee', 'request', 'equipment', 'service_case', 'maintenance_coverage'
    )
  then
    raise exception 'invalid_target';
  end if;
  if not exists (
    select 1 from public.organization_members member
    where member.organization_id = p_organization_id and member.user_id = p_actor_id
  ) then
    raise exception 'not_a_member';
  end if;
  if not app_private.is_document_manager(p_organization_id, p_actor_id)
    and not (
      p_link_kind = 'job' and p_folder_id is null and exists (
        select 1 from public.job_assignments assignment
        where assignment.organization_id = p_organization_id
          and assignment.job_id = p_link_target_id
          and assignment.user_id = p_actor_id
      )
    )
  then
    raise exception 'not_authorized';
  end if;
  if p_folder_id is not null and not exists (
    select 1 from public.document_folders folder
    where folder.id = p_folder_id and folder.organization_id = p_organization_id
      and folder.deleted_at is null
  ) then
    raise exception 'folder_not_found';
  end if;
  perform app_private.lock_document_id(p_document_id);
  if exists (
    select 1 from public.document_audit_events deletion
    where deletion.organization_id = p_organization_id and deletion.event_type = 'permanently_deleted'
      and deletion.event_payload ->> 'documentId' = p_document_id::text
  ) then
    raise exception 'already_finalized';
  end if;

  begin
    insert into public.documents (
      id, organization_id, folder_id, storage_path, original_file_name, display_name,
      category, mime_type, size_bytes, uploaded_by, retention_class
    ) values (
      p_document_id, p_organization_id, p_folder_id, p_storage_path, p_original_file_name,
      p_display_name, p_category, p_mime_type, p_size_bytes, p_actor_id,
      case when p_category in ('invoice', 'offer', 'contract') then 'ten_years'::public.document_retention_class end
    )
    returning * into v_document;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    -- A concurrent finalize of the same upload committed first and owns the object.
    if v_constraint in ('documents_pkey', 'documents_storage_path_key') then
      raise exception 'already_finalized';
    end if;
    raise exception 'create_failed';
  end;

  if p_link_kind is not null then
    begin
      insert into public.document_links (
        organization_id, document_id, job_id, project_id, client_id, employee_id, request_id,
        equipment_id, service_case_id, maintenance_coverage_id, created_by
      ) values (
        p_organization_id, p_document_id, v_job_id, v_project_id, v_client_id, v_employee_id,
        v_request_id, v_equipment_id, v_service_case_id, v_coverage_id, p_actor_id
      );
    exception when others then
      raise exception 'link_failed';
    end;
  end if;

  v_target_payload := jsonb_build_object(
    'jobId', v_job_id, 'projectId', v_project_id, 'clientId', v_client_id,
    'employeeId', v_employee_id, 'requestId', v_request_id, 'equipmentId', v_equipment_id,
    'serviceCaseId', v_service_case_id, 'maintenanceCoverageId', v_coverage_id
  );
  insert into public.document_audit_events (
    organization_id, document_id, folder_id, actor_id, event_type, event_payload
  ) values (
    p_organization_id, p_document_id, p_folder_id, p_actor_id, 'uploaded',
    jsonb_build_object(
      'displayName', v_document.display_name, 'originalFileName', v_document.original_file_name,
      'category', v_document.category, 'sizeBytes', v_document.size_bytes,
      'mimeType', v_document.mime_type
    ) || v_target_payload
  );
  if p_link_kind is not null then
    insert into public.document_audit_events (
      organization_id, document_id, actor_id, event_type, event_payload
    ) values (p_organization_id, p_document_id, p_actor_id, 'linked', v_target_payload);
  end if;
  return v_document;
end;
$$;

-- Takes the registration's lock of the id first. Otherwise as in
-- 20261108210001_keep_deleted_file_bytes_past_the_backup_window.sql.
create or replace function public.permanently_delete_document(
  p_actor_id uuid,
  p_organization_id uuid,
  p_document_id uuid
)
returns text[]
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_document public.documents;
  v_storage_paths text[];
begin
  if not app_private.is_document_manager(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;
  perform app_private.lock_document_id(p_document_id);
  select * into v_document from public.documents document
  where document.id = p_document_id and document.organization_id = p_organization_id
    and document.deleted_at is not null
  for update;
  if not found then
    raise exception 'document_not_found';
  end if;
  if exists (
    select 1 from public.document_links link
    where link.organization_id = p_organization_id and link.document_id = p_document_id
      and link.equipment_id is not null
  ) then
    raise exception 'document_has_equipment_history';
  end if;
  v_storage_paths := array[v_document.storage_path] || array(
    select version.storage_path from public.document_versions version
    where version.organization_id = p_organization_id and version.document_id = p_document_id
    order by version.version_number
  );
  delete from public.documents document
  where document.id = p_document_id and document.organization_id = p_organization_id;
  insert into public.document_audit_events (
    organization_id, folder_id, actor_id, event_type, event_payload
  ) values (
    p_organization_id, v_document.folder_id, p_actor_id, 'permanently_deleted',
    jsonb_build_object(
      'documentId', p_document_id, 'displayName', v_document.display_name,
      'storagePaths', to_jsonb(v_storage_paths)
    )
  );
  perform public.queue_storage_purge(p_organization_id, v_storage_paths);
  return v_storage_paths;
end;
$$;
