import type { WorkArtifactActionRow, WorkArtifactRevisionRow, WorkArtifactRow } from './types';

/** Only the author and the office read an internal draft, even after it is voided. */
export function isHiddenCoworkerDraft(
  viewer: { userId: string; isManagerOrAbove: boolean },
  artifact: Pick<WorkArtifactRow, 'status' | 'voided_as_draft'>,
  currentRevision: Pick<WorkArtifactRevisionRow, 'visibility' | 'created_by'>,
): boolean {
  return (
    !viewer.isManagerOrAbove &&
    (artifact.status === 'draft' || artifact.voided_as_draft) &&
    currentRevision.visibility === 'internal_only' &&
    currentRevision.created_by !== viewer.userId
  );
}

/**
 * An export becomes a report document that every reader of the job or project
 * opens, so only a customer-facing revision is exported. The database refuses
 * an internal one too.
 */
export function isExportableRevision(revision: Pick<WorkArtifactRevisionRow, 'visibility'>): boolean {
  return revision.visibility === 'customer_facing';
}

export function redactWorkArtifactActionForField(
  action: WorkArtifactActionRow,
  viewerId: string,
): WorkArtifactActionRow {
  const ownsAction = action.created_by === viewerId;

  return {
    action_type: action.action_type,
    artifact_id: action.artifact_id,
    capture_method: ownsAction ? action.capture_method : null,
    comment: action.comment,
    created_at: action.created_at,
    created_by: action.created_by,
    id: action.id,
    organization_id: action.organization_id,
    reason: action.reason,
    responsibility_snapshot: null,
    revision_id: action.revision_id,
    signature_document_id: ownsAction ? action.signature_document_id : null,
    signer_company_context: ownsAction ? action.signer_company_context : null,
    signer_name: ownsAction ? action.signer_name : null,
    signer_relationship: ownsAction ? action.signer_relationship : null,
    signer_role: ownsAction ? action.signer_role : null,
    witness_context: ownsAction ? action.witness_context : null,
    wording_snapshot: ownsAction ? action.wording_snapshot : null,
  };
}
