-- A document whose name is taken gets a number in the write itself
-- (werk-flow/werkflow-planning#1303). A live document's name is unique in its
-- folder, or without a folder. The app read every name of the folder to find
-- a free one: above 10,000 documents that read failed, counted as "no name is
-- taken", and every upload with a taken name was refused, as was the second
-- of two uploads that both read the name as free. A protected personnel
-- document was never numbered, so a second "Arbeitsvertrag.pdf" was refused
-- at any size. Now the functions below take the wished name and store the
-- name that was free when they wrote. A name the previous release numbered
-- already is a wished name like any other.

-- Whether a live document of the folder, or without a folder, has the name.
-- One exact match on documents_unique_active_folder_name_idx. Only the
-- definer functions below reach it, so no role executes it.
create function app_private.is_document_name_taken(p_organization_id uuid, p_folder_id uuid, p_name text)
returns boolean
language sql
stable
security invoker
set search_path to ''
as $$
  select exists (
    select 1 from public.documents document
    where document.organization_id = p_organization_id
      and coalesce(document.folder_id, '00000000-0000-0000-0000-000000000000'::uuid)
        = coalesce(p_folder_id, '00000000-0000-0000-0000-000000000000'::uuid)
      and lower(btrim(document.display_name)) = lower(btrim(p_name))
      and document.deleted_at is null
  );
$$;

revoke all on function app_private.is_document_name_taken(uuid, uuid, text)
  from public, anon, authenticated, service_role;

-- The wished name, or a free `name (n)` whose predecessor is taken. A file
-- name keeps its extension after the number: the part from its last dot,
-- unless that dot starts or ends the name. The search doubles the number
-- until one is free and then halves the gap, so a name used thousands of
-- times costs about thirty lookups. It returns only a name: it never says
-- which document holds the wished one. Only the definer functions below
-- reach it, so no role executes it.
create function app_private.free_document_name(p_organization_id uuid, p_folder_id uuid, p_name text)
returns text
language plpgsql
stable
security invoker
set search_path to ''
as $$
declare
  v_name constant text := btrim(p_name);
  v_extension constant text := coalesce(substring(v_name from '^.+(\.[^.]+)$'), '');
  v_base constant text := left(v_name, char_length(v_name) - char_length(v_extension));
  -- numeric, because names that use the powers of two as numbers would double
  -- a bigint past its range.
  v_taken numeric := 0;
  v_free numeric := 1;
  v_middle numeric;
begin
  if not app_private.is_document_name_taken(p_organization_id, p_folder_id, v_name) then
    return v_name;
  end if;
  while app_private.is_document_name_taken(
    p_organization_id, p_folder_id, v_base || ' (' || v_free || ')' || v_extension
  ) loop
    v_taken := v_free;
    v_free := v_free * 2;
  end loop;
  while v_free - v_taken > 1 loop
    v_middle := div(v_taken + v_free, 2);
    if app_private.is_document_name_taken(
      p_organization_id, p_folder_id, v_base || ' (' || v_middle || ')' || v_extension
    ) then
      v_taken := v_middle;
    else
      v_free := v_middle;
    end if;
  end loop;
  return v_base || ' (' || v_free || ')' || v_extension;
end;
$$;

revoke all on function app_private.free_document_name(uuid, uuid, text)
  from public, anon, authenticated, service_role;

-- The five functions keep their signature, grants and refusals. Each stores
-- the free name and looks again only when another document took it meanwhile.
-- Lock order: a function locks its document first, by id or by row (a copy
-- locks its source), and only then waits for a name at the unique index. The
-- lookups take no lock.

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

  loop
    begin
      insert into public.documents (
        id, organization_id, folder_id, storage_path, original_file_name, display_name,
        category, mime_type, size_bytes, uploaded_by, retention_class
      ) values (
        p_document_id, p_organization_id, p_folder_id, p_storage_path, p_original_file_name,
        app_private.free_document_name(p_organization_id, p_folder_id, p_display_name),
        p_category, p_mime_type, p_size_bytes, p_actor_id,
        case when p_category in ('invoice', 'offer', 'contract') then 'ten_years'::public.document_retention_class end
      )
      returning * into v_document;
      exit;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      -- A concurrent finalize of the same upload committed first and owns the object.
      if v_constraint in ('documents_pkey', 'documents_storage_path_key') then
        raise exception 'already_finalized';
      end if;
      -- Another document took the name since the lookup: the next turn looks again.
      if v_constraint is distinct from 'documents_unique_active_folder_name_idx' then
        raise exception 'create_failed';
      end if;
    end;
  end loop;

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

create or replace function public.move_document(
  p_actor_id uuid,
  p_organization_id uuid,
  p_document_id uuid,
  p_folder_id uuid,
  p_display_name text
)
returns public.documents
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_document public.documents := app_private.lock_active_document(p_actor_id, p_organization_id, p_document_id);
  v_updated public.documents;
  v_constraint text;
begin
  if exists (
    select 1 from public.personnel_documents protected
    where protected.organization_id = p_organization_id and protected.document_id = p_document_id
  ) then
    raise exception 'protected_document_boundary';
  end if;
  if v_document.folder_id is not distinct from p_folder_id then
    raise exception 'invalid_target';
  end if;
  if p_folder_id is not null and not exists (
    select 1 from public.document_folders folder
    where folder.id = p_folder_id and folder.organization_id = p_organization_id
      and folder.deleted_at is null
  ) then
    raise exception 'folder_not_found';
  end if;
  loop
    begin
      update public.documents document set
        folder_id = p_folder_id,
        display_name = app_private.free_document_name(p_organization_id, p_folder_id, p_display_name)
      where document.id = p_document_id and document.organization_id = p_organization_id
      returning * into v_updated;
      exit;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint is distinct from 'documents_unique_active_folder_name_idx' then raise; end if;
    end;
  end loop;
  insert into public.document_audit_events (
    organization_id, document_id, folder_id, actor_id, event_type, event_payload
  ) values (
    p_organization_id, p_document_id, p_folder_id, p_actor_id, 'moved',
    jsonb_build_object(
      'fromFolderId', v_document.folder_id, 'toFolderId', p_folder_id,
      'displayNameChanged', v_document.display_name <> v_updated.display_name
    )
  );
  return v_updated;
end;
$$;

create or replace function public.copy_document(
  p_actor_id uuid,
  p_organization_id uuid,
  p_source_document_id uuid,
  p_document_id uuid,
  p_folder_id uuid,
  p_storage_path text,
  p_display_name text
)
returns public.documents
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_source public.documents := app_private.lock_active_document(
    p_actor_id, p_organization_id, p_source_document_id
  );
  v_copy public.documents;
  v_constraint text;
begin
  if exists (
    select 1 from public.personnel_documents protected
    where protected.organization_id = p_organization_id
      and protected.document_id = p_source_document_id
  ) then
    raise exception 'protected_document_boundary';
  end if;
  if p_folder_id is not null and not exists (
    select 1 from public.document_folders folder
    where folder.id = p_folder_id and folder.organization_id = p_organization_id
      and folder.deleted_at is null
  ) then
    raise exception 'folder_not_found';
  end if;
  loop
    begin
      insert into public.documents (
        id, organization_id, folder_id, storage_bucket, storage_path, original_file_name, display_name,
        category, mime_type, size_bytes, uploaded_by, copied_from_document_id, metadata
      ) values (
        p_document_id, p_organization_id, p_folder_id, v_source.storage_bucket, p_storage_path,
        v_source.original_file_name,
        app_private.free_document_name(p_organization_id, p_folder_id, p_display_name),
        v_source.category, v_source.mime_type, v_source.size_bytes, p_actor_id, v_source.id, v_source.metadata
      )
      returning * into v_copy;
      exit;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint is distinct from 'documents_unique_active_folder_name_idx' then raise; end if;
    end;
  end loop;
  insert into public.document_audit_events (
    organization_id, document_id, folder_id, actor_id, event_type, event_payload
  ) values (
    p_organization_id, p_document_id, p_folder_id, p_actor_id, 'copied',
    jsonb_build_object(
      'copiedFromDocumentId', v_source.id, 'sourceStoragePath', v_source.storage_path,
      'storagePath', v_copy.storage_path
    )
  );
  return v_copy;
end;
$$;

create or replace function public.restore_document(
  p_actor_id uuid,
  p_organization_id uuid,
  p_document_id uuid,
  p_display_name text
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_document public.documents;
  v_folder_id uuid;
  v_display_name text;
  v_constraint text;
begin
  if not app_private.is_document_manager(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;
  select * into v_document from public.documents document
  where document.id = p_document_id and document.organization_id = p_organization_id
    and document.deleted_at is not null
  for update;
  if not found then
    raise exception 'document_not_found';
  end if;
  if exists (
    select 1 from public.personnel_documents protected
    where protected.document_id = p_document_id and protected.organization_id = p_organization_id
      and protected.access_class <> 'personnel_standard'
  ) and not app_private.p1_24_is_admin(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;
  select folder.id into v_folder_id from public.document_folders folder
  where folder.id = v_document.folder_id and folder.organization_id = p_organization_id
    and folder.deleted_at is null;
  loop
    begin
      update public.documents document set
        folder_id = v_folder_id,
        display_name = app_private.free_document_name(p_organization_id, v_folder_id, p_display_name),
        deleted_at = null, deleted_by = null, delete_reason = null
      where document.id = p_document_id and document.organization_id = p_organization_id
      returning document.display_name into v_display_name;
      exit;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint is distinct from 'documents_unique_active_folder_name_idx' then raise; end if;
    end;
  end loop;
  insert into public.document_audit_events (
    organization_id, document_id, folder_id, actor_id, event_type, event_payload
  ) values (
    p_organization_id, p_document_id, v_folder_id, p_actor_id, 'restored',
    jsonb_build_object(
      'deletedAt', v_document.deleted_at, 'deletedBy', v_document.deleted_by,
      'deleteReason', v_document.delete_reason, 'originalFolderId', v_document.folder_id,
      'restoredToRoot', v_document.folder_id is not null and v_folder_id is null,
      'displayNameChanged', v_document.display_name <> v_display_name
    )
  );
end;
$$;

create or replace function public.finalize_personnel_document_metadata_base(
  p_actor_id uuid,
  p_organization_id uuid,
  p_employee_record_id uuid,
  p_document_id uuid,
  p_storage_bucket text,
  p_storage_path text,
  p_original_file_name text,
  p_display_name text,
  p_category text,
  p_mime_type text,
  p_size_bytes bigint,
  p_document_type text,
  p_access_class public.personnel_document_access_class,
  p_evidence_state public.personnel_document_evidence_state,
  p_valid_until date,
  p_operation_id uuid,
  p_request_hash text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  personnel_document_id uuid;
  result_id uuid;
  self_health_upload boolean;
  v_display_name text;
  v_constraint text;
begin
  -- A repeat that arrives before the first call committed waits here, and then
  -- finds the operation and answers it as a replay
  -- (werk-flow/werkflow-planning#1213). finalize_document_upload and a
  -- permanent deletion take the same lock.
  perform app_private.lock_document_id(p_document_id);
  result_id := app_private.p1_24_assert_replay(p_organization_id, p_operation_id, p_request_hash);
  if result_id is not null then return result_id; end if;
  self_health_upload := p_access_class = 'health_evidence'
    and app_private.p1_24_is_self(p_organization_id, p_employee_record_id, p_actor_id, true);
  if not self_health_upload and (
    not app_private.p1_24_is_manager(p_organization_id, p_actor_id)
    or (p_access_class <> 'personnel_standard' and not app_private.p1_24_is_admin(p_organization_id, p_actor_id))
  )
  then raise exception 'forbidden'; end if;
  if not exists (select 1 from public.employee_records employee where employee.id = p_employee_record_id and employee.organization_id = p_organization_id)
     or p_size_bytes <= 0 or nullif(btrim(p_storage_path), '') is null
     or nullif(btrim(p_original_file_name), '') is null or nullif(btrim(p_display_name), '') is null
     or nullif(btrim(p_document_type), '') is null
  then raise exception 'invalid_document'; end if;
  loop
    begin
      insert into public.documents(
        id, organization_id, storage_bucket, storage_path, original_file_name,
        display_name, category, mime_type, size_bytes, uploaded_by
      ) values (
        p_document_id, p_organization_id, p_storage_bucket, p_storage_path,
        p_original_file_name, app_private.free_document_name(p_organization_id, null, p_display_name),
        p_category, p_mime_type, p_size_bytes, p_actor_id
      ) returning display_name into v_display_name;
      exit;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint is distinct from 'documents_unique_active_folder_name_idx' then raise; end if;
    end;
  end loop;
  insert into public.personnel_documents(
    organization_id, employee_record_id, document_id, document_type,
    access_class, evidence_state, valid_until, classified_by, updated_by
  ) values (
    p_organization_id, p_employee_record_id, p_document_id, btrim(p_document_type),
    p_access_class, p_evidence_state, p_valid_until, p_actor_id, p_actor_id
  ) returning id into personnel_document_id;
  if self_health_upload then
    insert into public.personnel_document_releases(
      organization_id, personnel_document_id, employee_record_id,
      document_version_number, released_by, operation_id, request_hash
    ) values (
      p_organization_id, personnel_document_id, p_employee_record_id,
      1, p_actor_id, p_operation_id, p_request_hash
    );
  end if;
  insert into public.document_audit_events(
    organization_id, document_id, actor_id, event_type, event_payload
  ) values (
    p_organization_id, p_document_id, p_actor_id, 'uploaded',
    jsonb_build_object(
      'displayName', v_display_name, 'originalFileName', p_original_file_name,
      'category', p_category, 'sizeBytes', p_size_bytes, 'mimeType', p_mime_type,
      'employeeRecordId', p_employee_record_id, 'protected', true
    )
  ), (
    p_organization_id, p_document_id, p_actor_id, 'personnel_classified',
    jsonb_build_object(
      'personnelDocumentId', personnel_document_id, 'employeeRecordId', p_employee_record_id,
      'documentType', btrim(p_document_type), 'accessClass', p_access_class,
      'evidenceState', p_evidence_state, 'validUntil', p_valid_until, 'version', 1
    )
  );
  insert into public.employee_record_events(
    organization_id, employee_record_id, event_type, event_payload, created_by
  ) values (
    p_organization_id, p_employee_record_id, 'personnel_document_uploaded',
    jsonb_build_object('personnelDocumentId', personnel_document_id, 'documentId', p_document_id),
    p_actor_id
  );
  perform app_private.p1_24_record_operation(
    p_organization_id, p_operation_id, p_request_hash,
    'finalize_personnel_document', p_document_id, p_actor_id
  );
  return p_document_id;
end;
$$;
