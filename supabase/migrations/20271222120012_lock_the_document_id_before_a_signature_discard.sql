-- A discard and a duplicate registration of the same upload take turns on the document id, so
-- a discarded signature never comes back. The function also rechecks its actor, as every
-- privileged function does. Its signature, grants and refusals stay.
create or replace function public.discard_work_artifact_signature_upload(
  p_actor_id uuid,
  p_organization_id uuid,
  p_document_id uuid
)
returns text
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_upload public.work_artifact_signature_uploads;
  v_document public.documents;
begin
  -- Holds the actor's access until commit: a suspension waits or is seen here.
  if app_private.effective_member_role(p_organization_id, p_actor_id) is null then
    raise exception 'work_artifact_signature_not_discardable';
  end if;
  -- A registration takes this lock before it reads the deletion audit. Without it, a duplicate
  -- registration that read before this commit writes the document again afterwards.
  perform app_private.lock_document_id(p_document_id);
  select * into v_upload from public.work_artifact_signature_uploads upload
  where upload.document_id = p_document_id and upload.organization_id = p_organization_id
    and upload.created_by = p_actor_id
  for update;
  if not found then
    raise exception 'work_artifact_signature_not_discardable';
  end if;
  select * into v_document from public.documents document
  where document.id = p_document_id and document.organization_id = p_organization_id
  for update;
  if found then
    -- A signature upload has exactly its uploaded file.
    if v_document.uploaded_by is distinct from p_actor_id
      or exists (select 1 from public.document_versions version where version.document_id = p_document_id)
    then
      raise exception 'work_artifact_signature_not_discardable';
    end if;
    -- Checked under the row lock: a signature action that references the
    -- document either committed before and is seen here, or waits and then
    -- fails on its foreign key.
    if exists (
      select 1 from public.work_artifact_revision_documents relation
      where relation.document_id = p_document_id
    ) or exists (
      select 1 from public.work_artifact_actions action where action.signature_document_id = p_document_id
    ) then
      raise exception 'work_artifact_signature_in_use';
    end if;
    delete from public.documents document
    where document.id = p_document_id and document.organization_id = p_organization_id;
    insert into public.document_audit_events (
      organization_id, folder_id, actor_id, event_type, event_payload
    ) values (
      p_organization_id, v_document.folder_id, p_actor_id, 'permanently_deleted',
      jsonb_build_object(
        'documentId', p_document_id, 'displayName', v_document.display_name,
        'storagePaths', jsonb_build_array(v_document.storage_path), 'reason', 'discarded_signature_upload',
        'artifactId', v_upload.artifact_id
      )
    );
  end if;
  delete from public.work_artifact_signature_uploads upload where upload.document_id = p_document_id;
  return v_document.storage_path;
end;
$$;
