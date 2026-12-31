import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { readCompleteRows, LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import 'server-only';

import { getLocalDayEnd } from '@werkflow/domain/berlin';
import { readJobDocuments } from '@/lib/documents/job-read';
import { readJobMaterialLines } from '@/lib/inventory/job-material-read';
import { getJobContext } from '@/lib/inventory/job-project-access';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { readCurrentClockState } from '@/lib/time-tracking/current-clock-state';
import { readTimeEntriesForJob } from '@/lib/time-tracking/job-entry-read';
import { readWorkArtifacts } from '@/lib/work-artifacts/list-read';
import { readWorkLifecycleSnapshot } from '@/lib/work-lifecycle/snapshot-read';
import { getWorkNextAction } from '@/lib/work-lifecycle/types';
import {
  FIELD_WORK_PACK_LIST_LIMIT,
  type FieldWorkPack,
  boundWorkPackList,
} from '@werkflow/contracts/work-pack';
import { createHash } from 'node:crypto';
import { projectFieldWorkPackJob } from './field-work-pack';
import { getHydratedInstructionItems } from './instruction-list-read';
import { readJobById } from './job-detail-reads';

type WorkPackSources = {
  instructionItemsResult: Awaited<ReturnType<typeof getHydratedInstructionItems>>;
  documentsResult: Awaited<ReturnType<typeof readJobDocuments>>;
  materialLinesResult: Awaited<ReturnType<typeof readJobMaterialLines>>;
  lifecycleResult: Awaited<ReturnType<typeof readWorkLifecycleSnapshot>>;
  artifactsResult: Awaited<ReturnType<typeof readWorkArtifacts>>;
  timeResult: Awaited<ReturnType<typeof readTimeEntriesForJob>>;
};

/** The web page and the v1 read share these sources and their existing access checks. */
export async function readFieldWorkPackSources(
  context: ActionContext,
  jobId: string,
  bearerSafe = false,
): Promise<ActionResult<WorkPackSources>> {
  const admin = createSupabaseAdminClient();
  const access = await getJobContext(context, jobId);
  if (!access.success) return access;
  const [
    instructionItemsResult,
    documentsResult,
    materialLinesResult,
    lifecycleResult,
    artifactsResult,
    timeResult,
  ] = await Promise.all([
    getHydratedInstructionItems(admin, context.orgId, { column: 'job_id', id: jobId }),
    readJobDocuments(context, jobId),
    readJobMaterialLines(context, jobId),
    readWorkLifecycleSnapshot(
      context,
      { targetType: 'job', targetId: jobId },
      bearerSafe ? context : undefined,
    ),
    readWorkArtifacts(context, { targetType: 'job', targetId: jobId }),
    readTimeEntriesForJob(context, jobId),
  ]);
  const data = {
    instructionItemsResult,
    documentsResult,
    materialLinesResult,
    lifecycleResult,
    artifactsResult,
    timeResult,
  };
  return { success: true, ...data } satisfies ActionResult<typeof data>;
}

/**
 * The job the open session counts on, also through a break: the activity to go on with is the one the
 * clock names, so the phone and its packs follow one rule.
 */
async function readSessionJob(
  context: ActionContext,
  sessionId: string,
): Promise<ActionResult<{ jobId: string | null }>> {
  const { data: segment, error } = await createSupabaseAdminClient()
    .from('time_segments')
    .select('kind, job_id')
    .eq('organization_id', context.orgId)
    .eq('session_id', sessionId)
    .is('ended_at', null)
    .maybeSingle();
  if (error) return { success: false, error: 'fetch_failed' };
  if (segment?.kind !== 'break') return { success: true, jobId: segment?.job_id ?? null };
  const clock = await readCurrentClockState(context);
  return clock.success ? { success: true, jobId: clock.state.resumeActivity?.jobId ?? null } : clock;
}

async function readWorkPackValidUntil(
  context: ActionContext,
  jobId: string,
  now: Date,
): Promise<string | null> {
  const admin = createSupabaseAdminClient();
  const sessionRead = await admin
    .from('time_sessions')
    .select('id, started_at')
    .eq('organization_id', context.orgId)
    .eq('user_id', context.userId)
    .eq('status', 'open')
    .maybeSingle();
  if (sessionRead.error) return null;
  const session = sessionRead.data;
  const sessionJob = session && (await readSessionJob(context, session.id));
  if (sessionJob?.success === false) return null;
  const midnight = getLocalDayEnd(now).getTime() + 1;
  const sessionEnd =
    session && sessionJob?.jobId === jobId ? Date.parse(session.started_at) + 86_400_000 : midnight;
  return new Date(Math.max(midnight, sessionEnd)).toISOString();
}

async function readOwnWorkPackMaterial(context: ActionContext, jobId: string) {
  const admin = createSupabaseAdminClient();
  const [takes, uses] = await Promise.all([
    readCompleteRows(
      (from, to) =>
        admin
          .from('inventory_movements')
          .select('job_material_line_id, movement_type, quantity_delta')
          .eq('organization_id', context.orgId)
          .eq('job_id', jobId)
          .eq('actor_id', context.userId)
          .in('movement_type', ['job_take', 'job_return'])
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
    readCompleteRows(
      (from, to) =>
        admin
          .from('job_material_use_events')
          .select('job_material_line_id, quantity')
          .eq('organization_id', context.orgId)
          .eq('job_id', jobId)
          .eq('actor_id', context.userId)
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
  ]);
  return { takes, uses };
}

function projectWorkPackMaterial(
  material: Extract<WorkPackSources['materialLinesResult'], { success: true }>,
  bookings: Awaited<ReturnType<typeof readOwnWorkPackMaterial>>,
): FieldWorkPack['materialLines'] {
  const { takes, uses } = bookings;
  const quantities = new Map<string, { taken: number; used: number; returned: number }>();
  function forLine(id: string) {
    let total = quantities.get(id);
    if (!total) {
      total = { taken: 0, used: 0, returned: 0 };
      quantities.set(id, total);
    }
    return total;
  }
  for (const event of takes.data) {
    if (event.job_material_line_id === null) continue;
    const total = forLine(event.job_material_line_id);
    if (event.movement_type === 'job_take') total.taken -= event.quantity_delta;
    if (event.movement_type === 'job_return') total.returned += event.quantity_delta;
  }
  for (const event of uses.data) forLine(event.job_material_line_id).used += event.quantity;
  return {
    items: material.lines.slice(0, FIELD_WORK_PACK_LIST_LIMIT).map((line) => ({
      id: line.id,
      itemId: line.itemId,
      name: line.itemName,
      unit: line.unit,
      plannedQuantity: line.plannedQuantity,
      takenQuantity: quantities.get(line.id)?.taken ?? 0,
      usedQuantity: quantities.get(line.id)?.used ?? 0,
      returnedQuantity: quantities.get(line.id)?.returned ?? 0,
      jobTakenQuantity: line.takenQuantity,
      jobUsedQuantity: line.usedQuantity,
      jobReturnedQuantity: line.returnedQuantity,
      preferredLocation:
        line.preferredLocationId && line.preferredLocationName !== null
          ? { id: line.preferredLocationId, name: line.preferredLocationName }
          : null,
    })),
    overflow: material.lines.length > FIELD_WORK_PACK_LIST_LIMIT,
  };
}

type CompleteWorkPackSources = {
  instructions: Extract<WorkPackSources['instructionItemsResult'], { success: true }>;
  documents: Extract<WorkPackSources['documentsResult'], { success: true }>;
  material: Extract<WorkPackSources['materialLinesResult'], { success: true }>;
  lifecycle: Extract<WorkPackSources['lifecycleResult'], { success: true }>;
  evidence: Extract<WorkPackSources['artifactsResult'], { success: true }>;
  time: Extract<WorkPackSources['timeResult'], { success: true }>;
};
function projectWorkPackLists(
  sources: CompleteWorkPackSources,
  userId: string,
  bookings: Awaited<ReturnType<typeof readOwnWorkPackMaterial>>,
): Pick<FieldWorkPack, 'instructions' | 'documents' | 'evidence' | 'materialLines' | 'ownTime' | 'blockers'> {
  const { instructions, documents, material, lifecycle, evidence, time } = sources;
  return {
    instructions: boundWorkPackList(
      instructions.items.map((item) => ({
        id: item.id,
        content: item.content,
        itemKind: item.itemKind,
        groupLabel: item.groupLabel,
        notes: item.notes,
        requirementState: item.requirementState,
        isCompleted: item.isCompleted,
        completionVersion: item.completionVersion,
      })),
    ),
    documents: boundWorkPackList(
      documents.documents.map((document) => ({ id: document.id, name: document.displayName })),
    ),
    evidence: boundWorkPackList(
      evidence.artifacts.map((artifact) => ({
        id: artifact.id,
        revisionId: artifact.currentRevision.id,
        kind: artifact.kind,
        status: artifact.status,
        title: artifact.currentRevision.title,
      })),
    ),
    materialLines: projectWorkPackMaterial(material, bookings),
    ownTime: boundWorkPackList(
      time.entries
        .filter((entry) => entry.userId === userId)
        .map((entry) => ({
          id: entry.id,
          entryType: entry.entryType,
          timestamp: entry.timestamp,
          jobId: entry.jobId,
        })),
    ),
    blockers: boundWorkPackList(
      lifecycle.snapshot.blockers
        .filter((blocker) => blocker.state === 'open')
        .map((blocker) => ({
          id: blocker.id,
          kind: blocker.kind,
          reason: blocker.reason,
          details: blocker.details,
          nextReviewDate: blocker.next_review_date,
        })),
    ),
  };
}

function fieldWorkPackReadFailure(error: string): ActionFailure<'forbidden' | 'unavailable'> {
  return {
    success: false,
    error: ['job_not_found', 'not_authorized'].includes(error) ? 'forbidden' : 'unavailable',
  };
}

/** A verified caller reads only the field projection, including when their role is office. */
export async function readFieldWorkPack(
  context: ActionContext,
  jobId: string,
  now = new Date(),
): Promise<ActionResult<{ pack: FieldWorkPack }, 'forbidden' | 'unavailable'>> {
  const fieldContext = { ...context, isManagerOrAbove: false };
  const jobRead = await readJobById(fieldContext, jobId, 'readFieldWorkPack');
  if (!jobRead.success) return fieldWorkPackReadFailure(jobRead.error);
  const sources = await readFieldWorkPackSources(fieldContext, jobId, true);
  if (!sources.success) return fieldWorkPackReadFailure(sources.error);
  const {
    instructionItemsResult: instructions,
    documentsResult: documents,
    materialLinesResult: material,
    lifecycleResult: lifecycle,
    artifactsResult: evidence,
    timeResult: time,
  } = sources;
  if (!instructions.success) return fieldWorkPackReadFailure(instructions.error);
  if (!documents.success) return fieldWorkPackReadFailure(documents.error);
  if (!material.success) return fieldWorkPackReadFailure(material.error);
  if (!lifecycle.success) return fieldWorkPackReadFailure(lifecycle.error);
  if (!evidence.success) return fieldWorkPackReadFailure(evidence.error);
  if (!time.success) return fieldWorkPackReadFailure(time.error);
  const [validUntil, bookings] = await Promise.all([
    readWorkPackValidUntil(context, jobId, now),
    readOwnWorkPackMaterial(context, jobId),
  ]);
  if (!validUntil || bookings.takes.error || bookings.uses.error)
    return { success: false, error: 'unavailable' };
  const content = {
    userId: context.userId,
    organizationId: context.orgId,
    validUntil,
    job: projectFieldWorkPackJob(jobRead.job),
    executionState: lifecycle.snapshot.executionState,
    executionVersion: lifecycle.snapshot.executionVersion,
    nextAction: getWorkNextAction(lifecycle.snapshot, false),
    ...projectWorkPackLists(
      { instructions, documents, material, lifecycle, evidence, time },
      context.userId,
      bookings,
    ),
  };
  // Read time is deliberately outside the version, so unchanged content can answer 304.
  const version = createHash('sha256').update(JSON.stringify(content)).digest('base64url');
  return { success: true, pack: { ...content, version, confirmedAt: now.toISOString() } };
}
