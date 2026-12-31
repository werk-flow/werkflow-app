import 'server-only';

import type { Database } from '@werkflow/database-types';
import { isFieldWorkDocument } from '@/lib/documents/field-access';
import type { ActionFailure } from '@/lib/action-result';
import { loggedRead, logReadErrors } from '@/lib/data/read-request-cache';
import type { AuthContext } from '@/lib/jobs/auth';
import type { AdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows, type CompleteRead } from '@/lib/supabase/query-batches';

import { isHiddenCoworkerDraft, redactWorkArtifactActionForField } from './field-visibility';
import { mayWriteTarget } from './target-access';
import type {
  WorkArtifactActionRow,
  WorkArtifactActionType,
  StoredWorkArtifactRevisionRow,
  WorkArtifactDetail,
  WorkArtifactRevisionRow,
  WorkArtifactRow,
  WorkArtifactTarget,
} from './types';

// The steps of getWorkArtifactDetail in actions.ts, which authenticates the
// caller and authorizes the target before it reads the detail rows.

type RevisionJoin = { work_artifact_revisions: unknown; revision_id: string };
type MeasurementLine = WorkArtifactDetail['measurementLines'][number] & RevisionJoin;

const FIELD_DISCLOSING_ARTIFACT_ACTIONS = new Set<WorkArtifactActionType>([
  'review_requested',
  'internal_approved',
  'internal_rejected',
  'correction_requested',
  'customer_acknowledged',
  'customer_refused',
  'customer_reserved',
  'signature_captured',
  'voided',
]);

/** An Arbeitsnachweis with what decides who may open it, all from one read. */
type OpenedArtifact = {
  artifact: WorkArtifactRow;
  target: WorkArtifactTarget;
  /** The caller may write the work it belongs to, by the rule of `authorizeWorkArtifactTarget`. */
  mayWrite: boolean;
  currentRevision: Pick<WorkArtifactRevisionRow, 'visibility' | 'created_by'> | null;
};

/**
 * The measurement lines of every revision. Each revision keeps up to 200 of
 * its own, so six saves of a long Aufmaß pass one page.
 */
function readMeasurementLines(
  admin: AdminClient,
  orgId: string,
  artifactId: string,
): CompleteRead<MeasurementLine> {
  return readCompleteRows(
    (from, to) =>
      admin
        .from('work_artifact_measurement_lines')
        .select('*, work_artifact_revisions!inner(artifact_id)')
        .eq('organization_id', orgId)
        .eq('work_artifact_revisions.artifact_id', artifactId)
        .order('line_number')
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
}

type ArtifactDetailRows = {
  revisions: StoredWorkArtifactRevisionRow[];
  actions: WorkArtifactActionRow[];
  lines: MeasurementLine[];
  defects: Array<WorkArtifactDetail['defectDetails'][number] & RevisionJoin>;
  changes: Array<WorkArtifactDetail['changeDetails'][number] & RevisionJoin>;
  documents: Attachment[];
  sources: Array<WorkArtifactDetail['sources'][number] & RevisionJoin>;
};

/** The files linked to every revision. */
function readRevisionDocuments(
  admin: AdminClient,
  orgId: string,
  artifactId: string,
): CompleteRead<Attachment> {
  return readCompleteRows(
    (from, to) =>
      admin
        .from('work_artifact_revision_documents')
        .select(
          '*, work_artifact_revisions!inner(artifact_id), ordinary_documents(id, organization_id, deleted_at, category, retention_class, uploaded_by, inventory_goods_receipt_originals(document_id))',
        )
        .eq('organization_id', orgId)
        .eq('work_artifact_revisions.artifact_id', artifactId)
        .order('created_at')
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
}

/** The times and materials linked to every revision. */
function readRevisionSourceRows(
  admin: AdminClient,
  orgId: string,
  artifactId: string,
): CompleteRead<ArtifactDetailRows['sources'][number]> {
  return readCompleteRows(
    (from, to) =>
      admin
        .from('work_artifact_revision_sources')
        .select('*, work_artifact_revisions!inner(artifact_id)')
        .eq('organization_id', orgId)
        .eq('work_artifact_revisions.artifact_id', artifactId)
        .order('created_at')
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
}

/**
 * Every row of one Arbeitsnachweis: its revisions, steps, measurement lines,
 * defect and change details, files and sources. Nothing limits how often a
 * person saves or links, so each read runs to its end.
 * A failed read is logged and answers null.
 */
export async function readArtifactDetailRows(
  admin: AdminClient,
  orgId: string,
  artifactId: string,
): Promise<ArtifactDetailRows | null> {
  const [revisions, actions, lines, defects, changes, documents, sources] = await Promise.all([
    readCompleteRows(
      (from, to) =>
        admin
          .from('work_artifact_revisions')
          .select('*')
          .eq('organization_id', orgId)
          .eq('artifact_id', artifactId)
          .order('revision_number', { ascending: false })
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
    readCompleteRows(
      (from, to) =>
        admin
          .from('work_artifact_actions')
          .select('*')
          .eq('organization_id', orgId)
          .eq('artifact_id', artifactId)
          .order('created_at', { ascending: false })
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
    readMeasurementLines(admin, orgId, artifactId),
    readCompleteRows(
      (from, to) =>
        admin
          .from('work_artifact_defect_details')
          .select('*, work_artifact_revisions!inner(artifact_id)')
          .eq('organization_id', orgId)
          .eq('work_artifact_revisions.artifact_id', artifactId)
          .order('revision_id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
    readCompleteRows(
      (from, to) =>
        admin
          .from('work_artifact_change_details')
          .select('*, work_artifact_revisions!inner(artifact_id)')
          .eq('organization_id', orgId)
          .eq('work_artifact_revisions.artifact_id', artifactId)
          .order('revision_id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
    readRevisionDocuments(admin, orgId, artifactId),
    readRevisionSourceRows(admin, orgId, artifactId),
  ]);
  const errors = [revisions, actions, lines, defects, changes, documents, sources].map(({ error }) => error);
  if (errors.some(Boolean)) {
    logReadErrors('getWorkArtifactDetail: read failed', ...errors);
    return null;
  }
  return {
    revisions: revisions.data,
    actions: actions.data,
    lines: lines.data,
    defects: defects.data,
    changes: changes.data,
    documents: documents.data,
    sources: sources.data,
  };
}

/** The artifact in the caller's organization, the job or project it belongs to and the caller's access to that. */
export async function readArtifactForDetail(
  admin: AdminClient,
  context: AuthContext,
  artifactId: string,
): Promise<({ success: true } & OpenedArtifact) | ActionFailure> {
  const { orgId, userId } = context;
  const { data, error } = await loggedRead(
    'getWorkArtifactDetail: work_artifacts read failed',
    admin
      .from('work_artifacts')
      .select(
        `*,
        currentRevision:work_artifact_revisions!work_artifacts_current_revision_fkey(visibility, created_by),
        job:jobs(assigned:job_assignments(id)),
        project:projects(assigned:jobs(id, job_assignments!inner(id)))`,
      )
      .eq('id', artifactId)
      .eq('organization_id', orgId)
      .eq('job.organization_id', orgId)
      .eq('job.assigned.organization_id', orgId)
      .eq('job.assigned.user_id', userId)
      .eq('project.organization_id', orgId)
      .eq('project.assigned.organization_id', orgId)
      .eq('project.assigned.job_assignments.user_id', userId)
      .limit(1, { referencedTable: 'project.assigned' })
      .maybeSingle(),
  );
  if (error) return { success: false, error: 'work_artifact_load_failed' };
  if (!data) return { success: false, error: 'work_artifact_not_found' };
  const { currentRevision, job, project, ...artifact } = data;
  const target = artifactTargetOf(artifact);
  if (!target) return { success: false, error: 'work_artifact_not_found' };
  const mayWrite = mayWriteTarget(context, target.targetType === 'job' ? job : project);
  return { success: true, artifact, target, mayWrite, currentRevision };
}

/** The job or project an artifact belongs to. */
export function artifactTargetOf(
  artifact: Pick<WorkArtifactRow, 'job_id' | 'project_id'>,
): WorkArtifactTarget | null {
  if (artifact.job_id) return { targetType: 'job', targetId: artifact.job_id };
  if (artifact.project_id) return { targetType: 'project', targetId: artifact.project_id };
  return null;
}

/** Refuses a field worker a coworker's internal draft; a revision that was not read is never a refusal. */
export function refuseHiddenCoworkerDraft(
  context: AuthContext,
  { artifact, currentRevision }: OpenedArtifact,
): ActionFailure | null {
  if (context.isManagerOrAbove || artifact.status !== 'draft' || !artifact.current_revision_id) return null;
  if (!currentRevision) return { success: false, error: 'work_artifact_load_failed' };
  return isHiddenCoworkerDraft(context, artifact, currentRevision)
    ? { success: false, error: 'not_authorized' }
    : null;
}

function withoutRevisionJoin<Row extends RevisionJoin>(rows: Row[]): Omit<Row, 'work_artifact_revisions'>[] {
  return rows.map((row) => {
    const copy: Omit<Row, 'work_artifact_revisions'> & { work_artifact_revisions?: unknown } = { ...row };
    delete copy.work_artifact_revisions;
    return copy;
  });
}

/** A stored revision without the draft attach's device marker, which never leaves the server. */
export function pageRevision(stored: StoredWorkArtifactRevisionRow): WorkArtifactRevisionRow {
  const copy: WorkArtifactRevisionRow & { draft_changed_at?: string | null } = { ...stored };
  delete copy.draft_changed_at;
  return copy;
}

type Attachment = WorkArtifactDetail['documents'][number] &
  RevisionJoin & {
    ordinary_documents:
      | (Pick<
          Database['public']['Views']['ordinary_documents']['Row'],
          'id' | 'organization_id' | 'deleted_at' | 'category' | 'uploaded_by' | 'retention_class'
        > & { inventory_goods_receipt_originals: unknown })
      | null;
  };

type AttachmentAudience = 'viewer' | 'shared-report';

/** Shared reports never use the uploader's exception, even for an office caller. */
export function mayShowAttachment(
  context: AuthContext,
  audience: AttachmentAudience,
  documentId: string,
  doc: Attachment['ordinary_documents'],
): boolean {
  if (audience === 'viewer' && context.isManagerOrAbove) return true;
  if (!doc || doc.organization_id !== context.orgId || doc.deleted_at !== null) return false;
  const { id, category, uploaded_by, retention_class, inventory_goods_receipt_originals } = doc;
  if (id !== documentId || !category || !uploaded_by) return false;
  return isFieldWorkDocument(
    { id, category, uploaded_by, retention_class },
    audience === 'viewer' ? context.userId : null,
    inventory_goods_receipt_originals,
  );
}

function visibleAttachments(context: AuthContext, audience: AttachmentAudience, rows: Attachment[]) {
  return rows.flatMap(({ ordinary_documents: doc, ...relation }) =>
    mayShowAttachment(context, audience, relation.document_id, doc) ? [relation] : [],
  );
}

/** The detail a caller may see: a field worker sees own, disclosed and customer-facing revisions. */
export function toVisibleArtifactDetail(
  context: AuthContext,
  artifact: WorkArtifactRow,
  rows: ArtifactDetailRows & { audience: AttachmentAudience },
): Omit<WorkArtifactDetail, 'canReview' | 'leadReadOnly'> {
  const disclosedRevisionIds = new Set(
    rows.actions
      .filter((action) => FIELD_DISCLOSING_ARTIFACT_ACTIONS.has(action.action_type))
      .map((action) => action.revision_id),
  );
  const revisions = rows.revisions.map(pageRevision);
  const visibleRevisions = context.isManagerOrAbove
    ? revisions
    : revisions.filter(
        (revision) =>
          revision.visibility !== 'internal_only' ||
          revision.created_by === context.userId ||
          disclosedRevisionIds.has(revision.id),
      );
  const visibleRevisionIds = new Set(visibleRevisions.map((revision) => revision.id));
  const visibleActions = rows.actions.filter(
    (action) => context.isManagerOrAbove || visibleRevisionIds.has(action.revision_id),
  );
  const visibleRows = <Row extends RevisionJoin>(joined: Row[]): Omit<Row, 'work_artifact_revisions'>[] =>
    withoutRevisionJoin(
      context.isManagerOrAbove ? joined : joined.filter((row) => visibleRevisionIds.has(row.revision_id)),
    );
  return {
    ...artifact,
    revisions: visibleRevisions.map((revision) =>
      revision.corrects_revision_id && !visibleRevisionIds.has(revision.corrects_revision_id)
        ? { ...revision, corrects_revision_id: null }
        : revision,
    ),
    actions: context.isManagerOrAbove
      ? visibleActions
      : visibleActions.map((action) => redactWorkArtifactActionForField(action, context.userId)),
    measurementLines: visibleRows(rows.lines),
    defectDetails: visibleRows(rows.defects),
    changeDetails: visibleRows(rows.changes),
    documents: visibleRows(visibleAttachments(context, rows.audience, rows.documents)),
    sources: visibleRows(rows.sources),
  };
}
