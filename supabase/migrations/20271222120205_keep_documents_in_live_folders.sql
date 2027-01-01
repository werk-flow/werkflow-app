-- Keep documents in live folders (werk-flow/werkflow-planning#1527).
-- Lock live folders by ascending id before document ids, document rows and
-- names. Arrivals hold FOR SHARE on their target. Folder moves and deletions
-- take FOR UPDATE, then read the tree again after any wait. This also waits for
-- the foreign keys' KEY SHARE of a copy or a new subfolder. The cost: a rename
-- that holds a document before its audit insert reaches the folder can deadlock
-- with that folder's deletion, and PostgreSQL then refuses one of the two.
-- Permanent deletion and upload still take lock_document_id before writing the
-- document.
-- These writes wait, so each asks app_private.effective_member_role first: it
-- holds the actor's membership and access until commit.
-- Tier 2 checks in document_writes.sql and document_names_concurrency.sql.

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
  v_role public.org_role;
begin
  if (p_link_kind is null) <> (p_link_target_id is null)
    or p_link_kind not in (
      'job', 'project', 'client', 'employee', 'request', 'equipment', 'service_case', 'maintenance_coverage'
    )
  then
    raise exception 'invalid_target';
  end if;
  v_role := app_private.effective_member_role(p_organization_id, p_actor_id);
  if v_role is null then
    raise exception 'not_a_member';
  end if;
  if v_role not in ('admin', 'buero')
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
    for share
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

-- Keep p_display_name for older callers. Number the locked name only if taken.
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
  v_document public.documents;
  v_updated public.documents;
  v_constraint text;
begin
  if coalesce(app_private.effective_member_role(p_organization_id, p_actor_id) not in ('admin', 'buero'), true) then
    raise exception 'not_authorized';
  end if;
  if p_folder_id is not null and not exists (
    select 1 from public.document_folders folder
    where folder.id = p_folder_id and folder.organization_id = p_organization_id
      and folder.deleted_at is null
    for share
  ) then
    raise exception 'folder_not_found';
  end if;
  v_document := app_private.lock_active_document(p_actor_id, p_organization_id, p_document_id);
  if exists (
    select 1 from public.personnel_documents protected
    where protected.organization_id = p_organization_id and protected.document_id = p_document_id
  ) then
    raise exception 'protected_document_boundary';
  end if;
  if v_document.folder_id is not distinct from p_folder_id then
    raise exception 'invalid_target';
  end if;
  loop
    begin
      update public.documents document set
        folder_id = p_folder_id,
        display_name = app_private.free_document_name(p_organization_id, p_folder_id, v_document.display_name)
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
  v_original_folder_id uuid;
  v_folder_id uuid;
  v_display_name text;
  v_constraint text;
  v_role public.org_role := app_private.effective_member_role(p_organization_id, p_actor_id);
begin
  if coalesce(v_role not in ('admin', 'buero'), true) then
    raise exception 'not_authorized';
  end if;
  -- The first read only locates the folder. Recheck that choice under the
  -- document lock in case another restore, move and deletion intervened.
  select document.folder_id into v_original_folder_id from public.documents document
  where document.id = p_document_id and document.organization_id = p_organization_id
    and document.deleted_at is not null;
  select folder.id into v_folder_id from public.document_folders folder
  where folder.id = v_original_folder_id and folder.organization_id = p_organization_id
    and folder.deleted_at is null
  for share;
  select * into v_document from public.documents document
  where document.id = p_document_id and document.organization_id = p_organization_id
    and document.deleted_at is not null and document.folder_id is not distinct from v_original_folder_id
  for update;
  if not found then
    raise exception 'document_not_found';
  end if;
  if exists (
    select 1 from public.personnel_documents protected
    where protected.document_id = p_document_id and protected.organization_id = p_organization_id
      and protected.access_class <> 'personnel_standard'
  ) and v_role <> 'admin' then
    raise exception 'not_authorized';
  end if;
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

-- Both tree writes lock the same rows in the same order. A subtree chosen
-- before waiting for a move could include the wrong children. FOR UPDATE also
-- waits for a copy or a new subfolder: their foreign key holds KEY SHARE on
-- the folder, which the weaker FOR NO KEY UPDATE lets pass.
create function app_private.lock_document_folders(p_organization_id uuid)
returns uuid[]
language sql
security invoker
set search_path to ''
as $$
  select array(
    select folder.id from public.document_folders folder
    where folder.organization_id = p_organization_id and folder.deleted_at is null
    order by folder.id
    for update
  );
$$;

revoke all on function app_private.lock_document_folders(uuid) from public, anon, authenticated, service_role;

create or replace function public.delete_document_folder(
  p_actor_id uuid,
  p_organization_id uuid,
  p_folder_id uuid
)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_locked uuid[];
  v_folder_ids uuid[];
  v_deleted_count integer;
begin
  if coalesce(app_private.effective_member_role(p_organization_id, p_actor_id) not in ('admin', 'buero'), true) then
    raise exception 'not_authorized';
  end if;
  v_locked := app_private.lock_document_folders(p_organization_id);
  if p_folder_id is null or p_folder_id <> all(v_locked) then
    raise exception 'folder_not_found';
  end if;

  -- UNION drops repeated rows, so a parent cycle left by two concurrent moves ends the walk.
  with recursive tree(id) as (
    select p_folder_id
    union
    select child.id from public.document_folders child
    join tree on child.parent_folder_id = tree.id
    where child.organization_id = p_organization_id and child.deleted_at is null
  )
  select array_agg(tree.id) into v_folder_ids from tree;

  -- A child inserted during the lock scan was never locked. Refuse the
  -- deletion rather than trash a folder that can still receive documents.
  if not (v_folder_ids <@ v_locked) then
    raise exception 'delete_failed';
  end if;

  perform 1 from public.documents document
  where document.organization_id = p_organization_id and document.folder_id = any(v_folder_ids)
    and document.deleted_at is null
  order by document.id
  for no key update;

  with deleted as (
    update public.documents document set
      deleted_at = now(), deleted_by = p_actor_id, delete_reason = 'folder_deleted'
    where document.organization_id = p_organization_id
      and document.folder_id = any(v_folder_ids)
      and document.deleted_at is null
    returning document.id, document.storage_path
  )
  insert into public.document_audit_events (
    organization_id, document_id, folder_id, actor_id, event_type, event_payload
  )
  select p_organization_id, deleted.id, p_folder_id, p_actor_id, 'deleted',
    jsonb_build_object('reason', 'folder_deleted', 'storagePath', deleted.storage_path)
  from deleted;
  get diagnostics v_deleted_count = row_count;

  update public.document_folders folder set deleted_at = now()
  where folder.organization_id = p_organization_id and folder.id = any(v_folder_ids);
  return v_deleted_count;
end;
$$;

create function public.move_document_folder(
  p_actor_id uuid,
  p_organization_id uuid,
  p_folder_id uuid,
  p_parent_folder_id uuid
)
returns public.document_folders
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_locked uuid[];
  v_folder public.document_folders;
begin
  if coalesce(app_private.effective_member_role(p_organization_id, p_actor_id) not in ('admin', 'buero'), true) then
    raise exception 'not_authorized';
  end if;
  v_locked := app_private.lock_document_folders(p_organization_id);
  if p_folder_id is null or p_folder_id <> all(v_locked)
    or (p_parent_folder_id is not null and p_parent_folder_id <> all(v_locked))
  then
    raise exception 'folder_not_found';
  end if;

  select * into v_folder from public.document_folders folder
  where folder.organization_id = p_organization_id and folder.id = p_folder_id;
  if v_folder.parent_folder_id is not distinct from p_parent_folder_id then
    raise exception 'invalid_target';
  end if;
  -- Start at the target itself. UNION also terminates on an existing cycle.
  if exists (
    with recursive ancestors(id) as (
      select p_parent_folder_id
      union
      select folder.parent_folder_id from public.document_folders folder
      join ancestors on ancestors.id = folder.id
      where folder.organization_id = p_organization_id and folder.parent_folder_id is not null
    )
    select 1 from ancestors where id = p_folder_id
  ) then
    raise exception 'invalid_target';
  end if;

  update public.document_folders folder set parent_folder_id = p_parent_folder_id
  where folder.organization_id = p_organization_id and folder.id = p_folder_id
  returning * into v_folder;
  return v_folder;
end;
$$;

revoke all on function public.move_document_folder(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.move_document_folder(uuid, uuid, uuid, uuid) to service_role;
