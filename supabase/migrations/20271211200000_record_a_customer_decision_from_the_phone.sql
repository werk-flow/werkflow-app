-- The customer's decision and signature taken on site, possibly without
-- signal, arrive as one `work_artifact.customer_decision` field sync operation
-- (decision record 0010, werk-flow/werkflow-planning#718). The operation names
-- the exact revision the customer saw. Revisions are immutable, so the id
-- binds the content: nothing is ever attached to other content.
--
-- 1. A signature upload of the phone is reserved for one revision:
--    work_artifact_signature_uploads gains a nullable revision_id, and
--    reserve_work_artifact_revision_signature_upload writes it. A renewed
--    ticket of the same person for the same revision finds its reservation.
--    The web's reservation (20261028190000) stays unchanged and leaves the
--    column null.
-- 2. record_work_artifact_customer_decision_operation runs as its caller,
--    `service_role`, like the other functions that claim a retry key: it
--    checks the actor, claims the operation id with
--    app_private.claim_write_attempt and calls one security definer step. The
--    step checks the actor again, locks the artifact, and refuses before any
--    write: a revision of another artifact, a voided artifact, a later
--    revision, an internal revision, a revision that holds a decision, and a
--    signature the caller did not upload and reserve for this revision. It
--    then records through the web's record_work_artifact_customer_decision
--    (20261126090000) with the version it locked, so the decision and the
--    signature stay one write with every check that function makes.
--
-- 3. A signature action on any path refuses a document a phone reserved for
--    another revision, Arbeitsnachweis or person, and the document's first
--    link must name that Arbeitsnachweis's job.
--
-- Expand-only: a new nullable column, new functions and a trigger that binds
-- only reservations this release writes; no deployed call changes.

alter table public.work_artifact_signature_uploads add column revision_id uuid;
-- Every existing row's revision_id is null, so nothing needs validating.
-- @destructive: after release cce2b5d1aa230c29121a73a74f5102d9c96cfabc: the key binds only the new column, which that release never writes
alter table public.work_artifact_signature_uploads
  add constraint work_artifact_signature_uploads_revision_id_fkey
  foreign key (revision_id) references public.work_artifact_revisions (id) on delete cascade not valid;
create index work_artifact_signature_uploads_revision_id_idx
  on public.work_artifact_signature_uploads (revision_id);

-- The refusals of a revision the caller may not decide on, shared by the
-- reservation and the decision step. Raises work_artifact_not_found (no such
-- revision of the artifact in the organization), work_artifact_not_authorized,
-- work_artifact_customer_action_requires_customer_visibility,
-- work_artifact_is_voided, work_artifact_action_requires_current_revision or
-- work_artifact_customer_decision_recorded. The caller holds the artifact row.
create function app_private.check_work_artifact_customer_revision(
  p_organization_id uuid,
  p_actor_id uuid,
  p_artifact public.work_artifacts,
  p_revision_id uuid
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_revision public.work_artifact_revisions;
begin
  if p_artifact.organization_id is distinct from p_organization_id then
    raise exception 'work_artifact_not_found';
  end if;
  select * into v_revision from public.work_artifact_revisions revision
  where revision.id = p_revision_id and revision.artifact_id = p_artifact.id
    and revision.organization_id = p_organization_id;
  if not found then raise exception 'work_artifact_not_found'; end if;
  if not app_private.can_access_work_artifact_target(
    p_organization_id, p_artifact.job_id, p_artifact.project_id, p_actor_id
  ) then raise exception 'work_artifact_not_authorized'; end if;
  -- Before any state: an internal revision, such as another person's draft,
  -- tells nothing about whether it was voided or replaced.
  if v_revision.visibility <> 'customer_facing' then
    raise exception 'work_artifact_customer_action_requires_customer_visibility';
  end if;
  if p_artifact.status = 'voided' then raise exception 'work_artifact_is_voided'; end if;
  if p_artifact.current_revision_id is distinct from p_revision_id then
    raise exception 'work_artifact_action_requires_current_revision';
  end if;
  if exists (
    select 1 from public.work_artifact_actions action
    where action.revision_id = p_revision_id
      and action.action_type in ('customer_acknowledged', 'customer_refused', 'customer_reserved')
  ) then raise exception 'work_artifact_customer_decision_recorded'; end if;
end;
$$;

-- Only the definer functions below call it, so no role executes it.
revoke all on function app_private.check_work_artifact_customer_revision(
  uuid, uuid, public.work_artifacts, uuid
) from public, anon, authenticated, service_role;

-- Reserves the device-made document id of a phone signature for one revision
-- the actor may record the customer's decision on. A repeat by the same
-- person for the same revision returns, so a renewed ticket keeps its id.
-- Refusals: the revision refusals above, and
-- work_artifact_signature_upload_taken (the id names a document, or another
-- reservation: of another person, artifact or revision).
create function public.reserve_work_artifact_revision_signature_upload(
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

revoke all on function public.reserve_work_artifact_revision_signature_upload(uuid, uuid, uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.reserve_work_artifact_revision_signature_upload(uuid, uuid, uuid, uuid, uuid)
  to service_role;

-- A phone signature binds to its revision on every path: a signature action,
-- from the web or the phone, refuses a document a phone reserved for another
-- revision, Arbeitsnachweis or person (work_artifact_signature_not_reserved).
-- A web reservation leaves revision_id null and keeps its behavior.
create function app_private.guard_revision_signature_reservation()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if new.action_type = 'signature_captured' and exists (
    select 1 from public.work_artifact_signature_uploads upload
    where upload.document_id = new.signature_document_id and upload.revision_id is not null
      and (upload.organization_id <> new.organization_id or upload.artifact_id <> new.artifact_id
        or upload.revision_id <> new.revision_id or upload.created_by is distinct from new.created_by)
  ) then raise exception 'work_artifact_signature_not_reserved'; end if;
  return new;
end;
$$;

revoke all on function app_private.guard_revision_signature_reservation() from public, anon, authenticated;

create trigger work_artifact_actions_revision_signature_reservation
before insert on public.work_artifact_actions
for each row execute function app_private.guard_revision_signature_reservation();

-- A phone signature registers on its Arbeitsnachweis's job only: the link its
-- registration writes, before the upload's audit event, names that artifact's
-- job, so a registration against another job of the same person never makes
-- the signature readable there. Links an office edits later stay as they are.
create function app_private.guard_revision_signature_first_link()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if exists (
    select 1 from public.work_artifact_signature_uploads upload
    join public.work_artifacts artifact on artifact.id = upload.artifact_id
    where upload.document_id = new.document_id and upload.revision_id is not null
      and new.job_id is distinct from artifact.job_id
  ) and not exists (
    select 1 from public.document_audit_events event
    where event.document_id = new.document_id and event.event_type = 'uploaded'
  ) then raise exception 'work_artifact_signature_not_reserved'; end if;
  return new;
end;
$$;

revoke all on function app_private.guard_revision_signature_first_link() from public, anon, authenticated;

create trigger document_links_revision_signature_first_link
before insert on public.document_links
for each row execute function app_private.guard_revision_signature_first_link();

-- The step behind the operation's claim. A resend of the operation answers
-- the recorded decision, by its actor in its organization, also after the
-- revision moved on or the person lost the job: the decision arrived. An id
-- another call used, for the decision on the first claim or for the
-- signature, is work_artifact_action_idempotency_conflict. A new
-- decision passes the revision refusals, then the signature's: the caller's
-- own upload reserved for this revision (work_artifact_signature_not_reserved),
-- registered and not deleted (work_artifact_signature_upload_missing while it
-- was never registered, work_artifact_signature_deleted once deleted).
create function app_private.record_work_artifact_customer_decision_operation(
  p_organization_id uuid,
  p_actor_id uuid,
  p_operation_id uuid,
  p_first_attempt boolean,
  p_artifact_id uuid,
  p_revision_id uuid,
  p_decision public.work_artifact_action_type,
  p_reason text,
  p_customer_context jsonb,
  p_signature_action_id uuid,
  p_signature_document_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_artifact public.work_artifacts;
  v_existing public.work_artifact_actions;
  v_document public.documents;
begin
  if p_organization_id is null or p_actor_id is null or p_operation_id is null
    or p_artifact_id is null or p_revision_id is null
  then raise exception 'invalid_input'; end if;
  if not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id) then
    raise exception 'work_artifact_not_authorized';
  end if;
  select * into v_artifact from public.work_artifacts artifact
  where artifact.id = p_artifact_id and artifact.organization_id = p_organization_id
  for update;
  if not found then raise exception 'work_artifact_not_found'; end if;

  select * into v_existing from public.work_artifact_actions action where action.id = p_operation_id;
  if found then
    -- Only an earlier send of this operation answers: a first claim finds an
    -- action another path wrote under the id.
    if p_first_attempt or v_existing.organization_id <> p_organization_id or v_existing.created_by is distinct from p_actor_id
      or v_existing.artifact_id <> p_artifact_id or v_existing.revision_id <> p_revision_id
      or v_existing.action_type <> p_decision
    then raise exception 'work_artifact_action_idempotency_conflict'; end if;
    return jsonb_build_object('actionId', p_operation_id, 'version', v_artifact.version,
      'status', v_artifact.status, 'duplicate', true);
  end if;

  perform app_private.check_work_artifact_customer_revision(
    p_organization_id, p_actor_id, v_artifact, p_revision_id
  );
  -- A new decision never answers through an action another call wrote.
  if exists (select 1 from public.work_artifact_actions action where action.id = p_signature_action_id) then
    raise exception 'work_artifact_action_idempotency_conflict';
  end if;
  if p_signature_document_id is not null then
    if not exists (
      select 1 from public.work_artifact_signature_uploads upload
      where upload.document_id = p_signature_document_id and upload.organization_id = p_organization_id
        and upload.artifact_id = p_artifact_id and upload.revision_id = p_revision_id
        and upload.created_by = p_actor_id
    ) then raise exception 'work_artifact_signature_not_reserved'; end if;
    -- Held until the decision commits: an office trash of the signature waits,
    -- and one that committed first is seen below.
    select * into v_document from public.documents document
    where document.id = p_signature_document_id and document.organization_id = p_organization_id
    for share;
    if not found then
      if exists (
        select 1 from public.document_audit_events event
        where event.organization_id = p_organization_id and event.event_type = 'permanently_deleted'
          and event.event_payload ->> 'documentId' = p_signature_document_id::text
      ) then raise exception 'work_artifact_signature_deleted'; end if;
      raise exception 'work_artifact_signature_upload_missing';
    end if;
    if v_document.deleted_at is not null then raise exception 'work_artifact_signature_deleted'; end if;
    if v_document.uploaded_by is distinct from p_actor_id then
      raise exception 'work_artifact_signature_not_reserved';
    end if;
  end if;

  return public.record_work_artifact_customer_decision(
    p_organization_id, p_actor_id, p_artifact_id, p_revision_id, v_artifact.version,
    p_operation_id, p_decision, p_reason, p_customer_context,
    p_signature_action_id, p_signature_document_id
  );
end;
$$;

revoke all on function app_private.record_work_artifact_customer_decision_operation(
  uuid, uuid, uuid, boolean, uuid, uuid, public.work_artifact_action_type, text, jsonb, uuid, uuid
) from public, anon, authenticated;
grant execute on function app_private.record_work_artifact_customer_decision_operation(
  uuid, uuid, uuid, boolean, uuid, uuid, public.work_artifact_action_type, text, jsonb, uuid, uuid
) to service_role;

-- One operation id answers one decision. A concurrent send under it waits at
-- the claim for the first to commit. The claimed request leaves out what the
-- server writes itself, the wording snapshot and the capture method, so a
-- resend after a release that changed them still answers replayed.
create function public.record_work_artifact_customer_decision_operation(
  p_organization_id uuid,
  p_actor_id uuid,
  p_operation_id uuid,
  p_artifact_id uuid,
  p_revision_id uuid,
  p_decision public.work_artifact_action_type,
  p_reason text,
  p_customer_context jsonb,
  p_signature_action_id uuid,
  p_signature_document_id uuid
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_first_attempt boolean;
begin
  if p_organization_id is null or p_actor_id is null or p_operation_id is null
    or jsonb_typeof(p_customer_context) is distinct from 'object'
  then raise exception 'invalid_input'; end if;
  if not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id) then
    raise exception 'work_artifact_not_authorized';
  end if;

  v_first_attempt := app_private.claim_write_attempt(
    p_organization_id, p_actor_id, p_operation_id, 'record_work_artifact_customer_decision_operation',
    jsonb_build_object(
      'artifactId', p_artifact_id,
      'revisionId', p_revision_id,
      'decision', p_decision,
      'reason', p_reason,
      'signer', p_customer_context - 'wordingSnapshot' - 'captureMethod',
      'signatureActionId', p_signature_action_id,
      'signatureDocumentId', p_signature_document_id
    )
  );

  return app_private.record_work_artifact_customer_decision_operation(
    p_organization_id, p_actor_id, p_operation_id, v_first_attempt, p_artifact_id, p_revision_id,
    p_decision, p_reason, p_customer_context, p_signature_action_id, p_signature_document_id
  );
end;
$$;

revoke all on function public.record_work_artifact_customer_decision_operation(
  uuid, uuid, uuid, uuid, uuid, public.work_artifact_action_type, text, jsonb, uuid, uuid
) from public, anon, authenticated;
grant execute on function public.record_work_artifact_customer_decision_operation(
  uuid, uuid, uuid, uuid, uuid, public.work_artifact_action_type, text, jsonb, uuid, uuid
) to service_role;
