-- The web signature pad always uploads Unterschrift.png under the document id and creator.
-- Reserve the document and its staging cleanup together. Keep the existing signature and grants.
-- Tier 2: supabase/tests/document_writes.sql and the work-artifact action boundary.
create or replace function public.reserve_work_artifact_signature_upload(
  p_actor_id uuid,
  p_organization_id uuid,
  p_artifact_id uuid,
  p_document_id uuid
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_artifact public.work_artifacts;
begin
  select * into v_artifact from public.work_artifacts artifact
  where artifact.id = p_artifact_id and artifact.organization_id = p_organization_id;
  if not found then
    raise exception 'work_artifact_not_found';
  end if;
  if v_artifact.status = 'voided' then
    raise exception 'work_artifact_is_voided';
  end if;
  if not app_private.can_access_work_artifact_target(
    p_organization_id, v_artifact.job_id, v_artifact.project_id, p_actor_id
  ) then
    raise exception 'work_artifact_not_authorized';
  end if;
  if exists (select 1 from public.documents document where document.id = p_document_id)
    or exists (
      select 1 from public.work_artifact_signature_uploads upload where upload.document_id = p_document_id
    )
  then
    raise exception 'work_artifact_signature_upload_taken';
  end if;
  insert into public.work_artifact_signature_uploads (document_id, organization_id, artifact_id, created_by)
  values (p_document_id, p_organization_id, p_artifact_id, p_actor_id);

  perform public.queue_storage_purge(p_organization_id, array[
    p_organization_id || '/staging/' || p_document_id || '/' || p_actor_id || '/Unterschrift.png'
  ]);
end;
$$;

-- The phone signs the creator's job photo key for this exact revision.
-- Tier 2: supabase/tests/work_artifact_customer_decision_operations.sql.
create or replace function public.reserve_work_artifact_revision_signature_upload(
  p_actor_id uuid,
  p_organization_id uuid,
  p_artifact_id uuid,
  p_revision_id uuid,
  p_document_id uuid
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_artifact public.work_artifacts;
  v_upload public.work_artifact_signature_uploads;
begin
  if p_actor_id is null or p_organization_id is null or p_artifact_id is null
    or p_revision_id is null or p_document_id is null
  then raise exception 'invalid_input'; end if;
  if not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id) then
    raise exception 'work_artifact_not_authorized';
  end if;
  -- Held against a decision or a new revision until the reservation commits.
  select * into v_artifact from public.work_artifacts artifact
  where artifact.id = p_artifact_id and artifact.organization_id = p_organization_id
  for share;
  if not found then raise exception 'work_artifact_not_found'; end if;
  perform app_private.check_work_artifact_customer_revision(
    p_organization_id, p_actor_id, v_artifact, p_revision_id
  );

  -- The registration's lock of the id: a registration either committed before
  -- and is seen below, or waits until this reservation committed and its
  -- link meets the reservation.
  perform app_private.lock_document_id(p_document_id);

  -- A renewal takes the same path as a first reservation. A refusal below
  -- rolls back the deadline too, including a conflicting claim on the id.
  perform public.queue_storage_purge(p_organization_id, array[
    p_organization_id || '/staging/' || p_document_id || '/' || p_actor_id || '/~foto'
  ]);

  select * into v_upload from public.work_artifact_signature_uploads upload
  where upload.document_id = p_document_id
  for update;
  if found then
    if v_upload.organization_id = p_organization_id and v_upload.artifact_id = p_artifact_id
      and v_upload.revision_id is not distinct from p_revision_id and v_upload.created_by = p_actor_id
    then return; end if;
    raise exception 'work_artifact_signature_upload_taken';
  end if;
  if exists (select 1 from public.documents document where document.id = p_document_id) then
    raise exception 'work_artifact_signature_upload_taken';
  end if;
  insert into public.work_artifact_signature_uploads (
    document_id, organization_id, artifact_id, revision_id, created_by
  ) values (p_document_id, p_organization_id, p_artifact_id, p_revision_id, p_actor_id)
  on conflict (document_id) do nothing;
  if found then return; end if;
  -- A concurrent first reservation of the id committed meanwhile: the same
  -- person's for the same revision is this one.
  select * into v_upload from public.work_artifact_signature_uploads upload
  where upload.document_id = p_document_id;
  if v_upload.organization_id = p_organization_id and v_upload.artifact_id = p_artifact_id
    and v_upload.revision_id is not distinct from p_revision_id and v_upload.created_by = p_actor_id
  then return; end if;
  raise exception 'work_artifact_signature_upload_taken';
end;
$$;
