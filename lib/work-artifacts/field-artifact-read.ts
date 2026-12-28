import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { logReadErrors, loggedRead } from '@/lib/data/read-request-cache';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import type { FieldArtifact } from '@werkflow/contracts/field-artifact';
import { CUSTOMER_DECISION_TYPES, isCustomerDecisionType } from './customer-decision';
import { mayShowAttachment, readArtifactForDetail } from './detail';
import { isExportableRevision } from './field-visibility';
import type { WorkArtifactRevisionRow } from './types';

type Content = FieldArtifact['content'];

/** Only fields of the saved kind belong to the comparison. A kind switch can leave other columns populated. */
async function readContent(admin: AdminClient, revision: WorkArtifactRevisionRow): Promise<Content | null> {
  const { kind, id, organization_id: orgId } = revision;
  if (kind === 'site_diary')
    return {
      kind,
      workDate: revision.work_date,
      progress: revision.progress,
      peoplePresent: revision.people_present,
      weatherConditions: revision.weather_conditions,
      siteConditions: revision.site_conditions,
      deliveries: revision.deliveries,
      impediments: revision.impediments,
      decisions: revision.decisions,
      notableEvents: revision.notable_events,
    };
  if (kind === 'work_report')
    return {
      kind,
      visitStartedAt: revision.visit_started_at,
      visitEndedAt: revision.visit_ended_at,
      performedWork: revision.performed_work,
      outstandingWork: revision.outstanding_work,
      materialsSummary: revision.materials_summary,
      nextVisitAt: revision.next_visit_at,
    };
  if (kind === 'measurement') {
    const lines = await loggedRead(
      'readFieldArtifact: measurement failed',
      readCompleteRows(
        (from, to) =>
          admin
            .from('work_artifact_measurement_lines')
            .select('description, location, quantity, unit, note')
            .eq('organization_id', orgId)
            .eq('revision_id', id)
            .order('line_number')
            .order('id')
            .range(from, to),
        LIST_ROW_CAP,
      ),
    );
    if (lines.error) return null;
    return {
      kind,
      measurementDate: revision.measurement_date,
      measurementLocation: revision.measurement_location,
      measurementNotes: revision.measurement_notes,
      measurementLines: lines.data.map(({ description, location, quantity, unit, note }) => ({
        description,
        location,
        quantity,
        unit,
        note,
      })),
    };
  }
  return readDetailContent(admin, orgId, id, kind);
}

async function readDetailContent(
  admin: AdminClient,
  orgId: string,
  revisionId: string,
  kind: 'defect' | 'change_work',
): Promise<Content | null> {
  if (kind === 'defect') {
    const { data, error } = await loggedRead(
      'readFieldArtifact: defect failed',
      admin
        .from('work_artifact_defect_details')
        .select('*')
        .eq('organization_id', orgId)
        .eq('revision_id', revisionId)
        .single(),
    );
    if (error) return null;
    return {
      kind,
      defectDescription: data.description,
      defectLocation: data.location,
      defectSeverity: data.severity,
      defectState: data.state,
      responsibilityContext: data.responsibility_context,
      dueDate: data.due_date,
      proposedResolution: data.proposed_resolution,
      resolutionSummary: data.resolution_summary,
    };
  }
  const { data, error } = await loggedRead(
    'readFieldArtifact: change failed',
    admin
      .from('work_artifact_change_details')
      .select('*')
      .eq('organization_id', orgId)
      .eq('revision_id', revisionId)
      .single(),
  );
  if (error) return null;
  return {
    kind,
    changeDescription: data.change_description,
    changeReason: data.change_reason,
    requestedByContext: data.requested_by_context,
    expectedLaborMinutes: data.expected_labor_minutes,
    actualLaborMinutes: data.actual_labor_minutes,
    expectedMaterialSummary: data.expected_material_summary,
    actualMaterialSummary: data.actual_material_summary,
    authorizationState: data.authorization_state,
    authorizedBy: data.authorized_by,
    authorizationChannel: data.authorization_channel,
    authorizedOn: data.authorized_on,
    priceBasis: data.price_basis,
    scheduleImpact: data.schedule_impact,
  };
}

async function readSharedEvidence(
  admin: AdminClient,
  context: ActionContext,
  revisionId: string,
): Promise<FieldArtifact['attachments'] | null> {
  const links = await loggedRead(
    'readFieldArtifact: attachments failed',
    readCompleteRows(
      (from, to) =>
        admin
          .from('work_artifact_revision_documents')
          .select(
            'document_id, relation, ordinary_documents(id, display_name, organization_id, deleted_at, category, retention_class, uploaded_by, inventory_goods_receipt_originals(document_id))',
          )
          .eq('organization_id', context.orgId)
          .eq('revision_id', revisionId)
          .in('relation', ['supporting_evidence', 'closure_proof'])
          .order('created_at')
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
  );
  if (links.error) return null;
  return links.data.flatMap((link) => {
    const { ordinary_documents: doc, relation: kind } = link;
    if (!doc || !mayShowAttachment(context, 'shared-report', link.document_id, doc)) return [];
    return kind === 'supporting_evidence' || kind === 'closure_proof'
      ? [{ documentId: link.document_id, name: doc.display_name, kind }]
      : [];
  });
}

/** Every role needs the assignment. The web's office and project lead exceptions do not apply. */
export async function readFieldArtifact(
  context: ActionContext,
  jobId: string,
  artifactId: string,
): Promise<ActionResult<{ artifact: FieldArtifact }, 'forbidden' | 'office_changed' | 'unavailable'>> {
  const admin = createSupabaseAdminClient();
  const opened = await readArtifactForDetail(admin, { ...context, isManagerOrAbove: false }, artifactId);
  if (!opened.success) {
    const error = opened.error === 'work_artifact_not_found' ? 'forbidden' : 'unavailable';
    return { success: false, error };
  }
  const { artifact, currentRevision, mayWrite } = opened;
  const revisionId = artifact.current_revision_id;
  if (!mayWrite || artifact.job_id !== jobId || !revisionId) return { success: false, error: 'forbidden' };
  if (!currentRevision) return { success: false, error: 'unavailable' };
  if (!isExportableRevision(currentRevision)) return { success: false, error: 'forbidden' };
  if (artifact.status === 'voided') return { success: false, error: 'office_changed' };

  const [revision, answer, attachments] = await Promise.all([
    admin
      .from('work_artifact_revisions')
      .select('*')
      .eq('organization_id', context.orgId)
      .eq('artifact_id', artifactId)
      .eq('id', revisionId)
      .single(),
    admin
      .from('work_artifact_actions')
      .select('action_type')
      .eq('organization_id', context.orgId)
      .eq('artifact_id', artifactId)
      .eq('revision_id', revisionId)
      .in('action_type', CUSTOMER_DECISION_TYPES)
      // Older revisions can hold several decisions. The web detail shows the newest.
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle(),
    readSharedEvidence(admin, context, revisionId),
  ]);
  if (revision.error || answer.error || !attachments) {
    logReadErrors('readFieldArtifact: revision or decision failed', revision.error, answer.error);
    return { success: false, error: 'unavailable' };
  }
  const row = revision.data;
  const decision = answer.data?.action_type ?? null;
  if (decision && !isCustomerDecisionType(decision)) return { success: false, error: 'unavailable' };
  const content = await readContent(admin, row);
  if (!content) return { success: false, error: 'unavailable' };
  return {
    success: true,
    artifact: {
      artifactId,
      revisionId,
      revisionNumber: row.revision_number,
      title: row.title,
      capturedAt: row.captured_at,
      summary: row.summary,
      customerStatement: row.customer_statement,
      requiresCustomerResponse: row.requires_customer_response,
      requiresSignature: row.requires_signature,
      content,
      attachments,
      decision,
    },
  };
}
