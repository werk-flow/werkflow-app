-- A copy describes the file it holds, and a new folder has a live parent
-- (werk-flow/werkflow-planning#1527). The app copies the stored file before it
-- writes the row. It now sends the path it copied, and a copy whose source has
-- another file by then is refused with version_conflict.
-- The lock order is that of 20271222120205: the actor's access, live folders
-- by ascending id, documents by ascending id, names. Each row is read after
-- its lock. Folder deletions and moves take FOR UPDATE on every live folder,
-- so FOR SHARE on one folder holds the whole tree until commit.
-- Tier 2 checks in document_writes.sql and document_names_concurrency.sql.

-- p_source_storage_path is the path of the copied file. Without it, as
-- copy_document calls, nothing is compared. Refusals: not_authorized,
-- folder_not_found, document_not_found, protected_document_boundary,
-- version_conflict.
create function public.copy_document_file(
  p_actor_id uuid,
  p_organization_id uuid,
  p_source_document_id uuid,
  p_source_storage_path text,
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
  v_source public.documents;
  v_copy public.documents;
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
  v_source := app_private.lock_active_document(p_actor_id, p_organization_id, p_source_document_id);
  if exists (
    select 1 from public.personnel_documents protected
    where protected.organization_id = p_organization_id
      and protected.document_id = p_source_document_id
  ) then
    raise exception 'protected_document_boundary';
  end if;
  if p_source_storage_path is not null and p_source_storage_path <> v_source.storage_path then
    raise exception 'version_conflict';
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

-- Only the build before this release calls it. A later migration drops it.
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
begin
  return public.copy_document_file(
    p_actor_id, p_organization_id, p_source_document_id, null, p_document_id, p_folder_id,
    p_storage_path, p_display_name
  );
end;
$$;

-- The live folder and its live descendants, or an empty array.
create function app_private.live_document_folder_tree(p_organization_id uuid, p_folder_id uuid)
returns uuid[]
language sql
stable
security invoker
set search_path to ''
as $$
  -- UNION drops repeated rows, so a parent cycle left by two concurrent moves ends the walk.
  with recursive tree(id) as (
    select root.id from public.document_folders root
    where root.id = p_folder_id and root.organization_id = p_organization_id and root.deleted_at is null
    union
    select child.id from public.document_folders child
    join tree on child.parent_folder_id = tree.id
    where child.organization_id = p_organization_id and child.deleted_at is null
  )
  select array(select tree.id from tree);
$$;

-- Creates a planned copy of a folder tree and of its documents, with their
-- audit events, and returns the copied root folder. p_folders lists
-- {id, parentFolderId, name} with the root first and every parent before its
-- children; p_documents lists {id, sourceDocumentId, sourceStoragePath,
-- folderId, storagePath, displayName}. sourceStoragePath is the path of the
-- copied file; an entry without it is not compared. A source document outside
-- the copied tree is not found, so neither is a protected one: it has no
-- folder. Refusals: not_authorized, folder_not_found, invalid_target,
-- document_not_found, version_conflict; a taken name fails on the unique name
-- index.
create or replace function public.copy_document_folder(
  p_actor_id uuid,
  p_organization_id uuid,
  p_source_folder_id uuid,
  p_target_parent_folder_id uuid,
  p_folders jsonb,
  p_documents jsonb
)
returns public.document_folders
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_folder record;
  v_root public.document_folders;
  v_planned_ids uuid[] := '{}';
  v_source_folder_ids uuid[];
  v_document_count integer := jsonb_array_length(coalesce(p_documents, '[]'));
begin
  if coalesce(app_private.effective_member_role(p_organization_id, p_actor_id) not in ('admin', 'buero'), true) then
    raise exception 'not_authorized';
  end if;
  v_source_folder_ids := app_private.live_document_folder_tree(p_organization_id, p_source_folder_id);
  perform 1 from public.document_folders folder
  where folder.organization_id = p_organization_id and folder.deleted_at is null
    and (folder.id = any (v_source_folder_ids) or folder.id = p_target_parent_folder_id)
  order by folder.id
  for share;
  -- A move or deletion may have committed during the wait. None can now.
  v_source_folder_ids := app_private.live_document_folder_tree(p_organization_id, p_source_folder_id);
  if cardinality(v_source_folder_ids) = 0 or (p_target_parent_folder_id is not null and not exists (
    select 1 from public.document_folders folder
    where folder.id = p_target_parent_folder_id and folder.organization_id = p_organization_id
      and folder.deleted_at is null
  )) then
    raise exception 'folder_not_found';
  end if;
  if p_target_parent_folder_id = any (v_source_folder_ids) then
    raise exception 'invalid_target';
  end if;
  if jsonb_typeof(p_folders) is distinct from 'array' or jsonb_array_length(p_folders) = 0
    or jsonb_typeof(coalesce(p_documents, '[]')) <> 'array'
  then
    raise exception 'invalid_target';
  end if;
  perform 1 from public.documents source
  where source.organization_id = p_organization_id and source.id in (
    select planned."sourceDocumentId"
    from jsonb_to_recordset(coalesce(p_documents, '[]')) planned("sourceDocumentId" uuid)
  )
  order by source.id
  for share;
  -- A document that moved while the app read the tree can be planned twice.
  if (
    select count(distinct source.id)
    from jsonb_to_recordset(coalesce(p_documents, '[]')) planned("sourceDocumentId" uuid)
    join public.documents source on source.id = planned."sourceDocumentId"
    where source.organization_id = p_organization_id and source.deleted_at is null
      and source.folder_id = any (v_source_folder_ids)
  ) <> v_document_count then
    raise exception 'document_not_found';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(coalesce(p_documents, '[]'))
      planned("sourceDocumentId" uuid, "sourceStoragePath" text)
    join public.documents source on source.id = planned."sourceDocumentId"
    where source.organization_id = p_organization_id and source.storage_path <> planned."sourceStoragePath"
  ) then
    raise exception 'version_conflict';
  end if;

  for v_folder in
    select planned.id, planned.parent_folder_id, planned.name, planned.position
    from rows from (jsonb_to_recordset(p_folders) as (id uuid, "parentFolderId" uuid, name text))
      with ordinality as planned(id, parent_folder_id, name, position)
    order by planned.position
  loop
    -- The root hangs below the target; every other folder below a folder of this copy.
    if (v_folder.position = 1 and v_folder.parent_folder_id is distinct from p_target_parent_folder_id)
      or (v_folder.position > 1 and v_folder.parent_folder_id <> all (v_planned_ids))
    then
      raise exception 'invalid_target';
    end if;
    insert into public.document_folders (id, organization_id, parent_folder_id, name, created_by)
    values (v_folder.id, p_organization_id, v_folder.parent_folder_id, v_folder.name, p_actor_id);
    v_planned_ids := v_planned_ids || v_folder.id;
  end loop;
  if exists (
    select 1 from jsonb_to_recordset(coalesce(p_documents, '[]')) planned("folderId" uuid)
    where planned."folderId" <> all (v_planned_ids)
  ) then
    raise exception 'invalid_target';
  end if;

  with copied as (
    insert into public.documents (
      id, organization_id, folder_id, storage_bucket, storage_path, original_file_name,
      display_name, category, mime_type, size_bytes, uploaded_by, copied_from_document_id, metadata
    )
    select planned.id, p_organization_id, planned."folderId", source.storage_bucket,
      planned."storagePath", source.original_file_name, planned."displayName", source.category,
      source.mime_type, source.size_bytes, p_actor_id, source.id, source.metadata
    from jsonb_to_recordset(coalesce(p_documents, '[]'))
      as planned(id uuid, "sourceDocumentId" uuid, "folderId" uuid, "storagePath" text, "displayName" text)
    join public.documents source
      on source.id = planned."sourceDocumentId" and source.organization_id = p_organization_id
    returning documents.id, documents.folder_id, documents.storage_path, documents.copied_from_document_id
  )
  insert into public.document_audit_events (
    organization_id, document_id, folder_id, actor_id, event_type, event_payload
  )
  select p_organization_id, copied.id, copied.folder_id, p_actor_id, 'copied',
    jsonb_build_object(
      'copiedFromDocumentId', copied.copied_from_document_id,
      'copiedFromFolderId', p_source_folder_id,
      'sourceStoragePath', source.storage_path,
      'storagePath', copied.storage_path
    )
  from copied
  join public.documents source on source.id = copied.copied_from_document_id;

  select * into v_root from public.document_folders folder where folder.id = v_planned_ids[1];
  insert into public.document_audit_events (
    organization_id, folder_id, actor_id, event_type, event_payload
  ) values (
    p_organization_id, v_root.id, p_actor_id, 'copied',
    jsonb_build_object(
      'copiedFromFolderId', p_source_folder_id,
      'toParentFolderId', p_target_parent_folder_id,
      'copiedFolderCount', cardinality(v_planned_ids),
      'copiedDocumentCount', v_document_count
    )
  );
  return v_root;
end;
$$;

-- Refusals: not_authorized, folder_not_found.
create function public.create_document_folder(
  p_actor_id uuid,
  p_organization_id uuid,
  p_parent_folder_id uuid,
  p_name text
)
returns public.document_folders
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_folder public.document_folders;
begin
  if coalesce(app_private.effective_member_role(p_organization_id, p_actor_id) not in ('admin', 'buero'), true) then
    raise exception 'not_authorized';
  end if;
  if p_parent_folder_id is not null and not exists (
    select 1 from public.document_folders folder
    where folder.id = p_parent_folder_id and folder.organization_id = p_organization_id
      and folder.deleted_at is null
    for share
  ) then
    raise exception 'folder_not_found';
  end if;
  insert into public.document_folders (organization_id, parent_folder_id, name, created_by)
  values (p_organization_id, p_parent_folder_id, p_name, p_actor_id)
  returning * into v_folder;
  return v_folder;
end;
$$;

-- Keep p_display_name for older callers. Number the locked name only if taken.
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
        display_name = app_private.free_document_name(p_organization_id, v_folder_id, v_document.display_name),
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

revoke all on function app_private.live_document_folder_tree(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.copy_document_file(uuid, uuid, uuid, text, uuid, uuid, text, text)
  from public, anon, authenticated;
revoke all on function public.create_document_folder(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.copy_document_file(uuid, uuid, uuid, text, uuid, uuid, text, text) to service_role;
grant execute on function public.create_document_folder(uuid, uuid, uuid, text) to service_role;
