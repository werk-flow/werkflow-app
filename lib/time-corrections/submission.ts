import 'server-only';
import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { logReadFailure } from '@/lib/data/read-request-cache';
import { authorizeResponsibilityForTarget } from '@/lib/responsibilities/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Json } from '@werkflow/database-types';
import { readInBatches } from '@/lib/supabase/query-batches';
import { recordingTimeLimit } from '@/lib/time-tracking/action-schemas';
import { keepsRecordedTime } from './recorded-time';
import { proposeCalendarCorrection } from './calendar-proposal';
import {
  CROSSES_MIDNIGHT,
  endShiftBeforeLastPart,
  isActivityContextMissing,
  mergeApplicationCorrection,
  mergeCorrectionProposal,
  mergeLiveEdit,
  movesStartOfRunningBreak,
  splitSource,
} from './merge-proposal';
import { createSegmentCorrectionSnapshot } from './segment-snapshot';
import { readEndAtBreak } from './timeline-server';
import { exceedsLongestOpenTime, splitCorrectionFactsAtMidnight } from './timeline-validation';
import {
  loadEmployeeIdentities,
  loadSourceContext,
  type EmployeeIdentity,
  type SourceContext,
  type SourceRefusal,
} from './source-context';
import {
  isSameSourceVersion,
  type TimeCorrectionFact,
  type TimeCorrectionSnapshot,
  type TimeCorrectionSource,
} from './types';
import { validateCorrectionShape, type SubmitTimeCorrectionInput } from './validation';

// The rules `submitTimeCorrection` applies between its authorization and the
// database call: the shape, the responsibility, the sources and the proposal.

type ProposedFactInput = SubmitTimeCorrectionInput['proposedFacts'][number];

type SourceInputs = Array<SubmitTimeCorrectionInput['source']>;

async function buildProposedSnapshot(input: {
  organizationId: string;
  before: TimeCorrectionSnapshot;
  proposedFacts: ProposedFactInput[];
}): Promise<TimeCorrectionSnapshot | 'source_not_found' | 'load_failed'> {
  const identities = await loadEmployeeIdentities(
    input.organizationId,
    input.proposedFacts.map((fact) => fact.employeeRecordId),
  );
  if (identities === 'load_failed') return identities;
  if (identities === 'missing') return 'source_not_found';
  const jobIds = [...new Set(input.proposedFacts.flatMap((fact) => (fact.jobId ? [fact.jobId] : [])))];
  const { data: jobs, error: jobError } = await readInBatches(jobIds, (batch) =>
    createSupabaseAdminClient()
      // tenant-scope: by-id-then-verified — a job of another organization refuses the whole proposal below
      .from('jobs')
      .select('id, organization_id')
      .in('id', [...batch]),
  );
  if (jobError) {
    logReadFailure('buildProposedSnapshot: jobs failed', jobError);
    return 'load_failed';
  }
  if (jobs.some((job) => job.organization_id !== input.organizationId)) return 'source_not_found';
  // Time keeps naming a job that was deleted, so its correction may name that job too.
  const allowedJobIds = new Set([
    ...jobs.map((job) => job.id),
    ...input.before.facts.flatMap((fact) => (fact.jobId ? [fact.jobId.toLowerCase()] : [])),
  ]);
  if (jobIds.some((jobId) => !allowedJobIds.has(jobId.toLowerCase()))) return 'source_not_found';
  const facts = input.proposedFacts.map((fact): TimeCorrectionFact => {
    const identity = identities.get(fact.employeeRecordId.toLowerCase());
    if (!identity) throw new Error('time_correction_employee_missing');
    return {
      factId: fact.factId,
      employeeRecordId: identity.id,
      userId: identity.userId,
      entryType: fact.entryType,
      timestamp: new Date(fact.timestamp).toISOString(),
      jobId: fact.jobId ?? null,
      activityKind: fact.activityKind ?? null,
      ...(fact.activity ? { activity: fact.activity } : {}),
      isManual: true,
    };
  });
  return { schemaVersion: 1, facts };
}

function hasValidChronology(snapshot: TimeCorrectionSnapshot): boolean {
  return snapshot.facts.every((fact, index) => {
    const timestamp = Date.parse(fact.timestamp);
    if (!Number.isFinite(timestamp)) return false;
    const previous = snapshot.facts[index - 1];
    return !previous || timestamp >= Date.parse(previous.timestamp);
  });
}

/** The refusal of a submission's shape, decided before any read; null when the shape fits. */
export function submissionShapeError(input: SubmitTimeCorrectionInput): string | null {
  // Only a reassignment proposes time for another person. Any other fact for
  // someone else is refused here, before the timeline check could answer
  // about that person's recorded time.
  if (
    input.kind !== 'reassign' &&
    input.proposedFacts.some(
      (fact) => fact.employeeRecordId.toLowerCase() !== input.subjectEmployeeRecordId.toLowerCase(),
    )
  ) {
    return 'invalid_shape';
  }
  // Added travel, standby or internal time without its details would count
  // with no credit rule; a forgotten day's timeline carries them.
  if (
    (input.kind === 'add' || input.kind === 'missed_clock') &&
    input.proposedFacts.some(isActivityContextMissing)
  ) {
    return 'activity_context_required';
  }
  if (
    input.calendarAdjustment &&
    (input.source !== null || input.proposedFacts.length !== 0 || !['edit', 'reassign'].includes(input.kind))
  ) {
    return 'invalid_shape';
  }
  // A correction of an approved correction names the fact whose interval it changes.
  if (input.source?.kind === 'correction_application' && !input.source.factId) return 'invalid_shape';
  if (input.calendarAdjustment) {
    const targets = new Set(input.calendarAdjustment.map((boundary) => boundary.employeeRecordId));
    if (targets.size !== 1 || (input.kind === 'edit') !== targets.has(input.subjectEmployeeRecordId)) {
      return 'invalid_shape';
    }
  }
  return validateCorrectionShape({
    kind: input.kind,
    hasSource: Boolean(input.source || input.calendarAdjustment),
    proposedFactCount: input.calendarAdjustment?.length ?? input.proposedFacts.length,
  });
}

/**
 * The responsibility a submission for another person rests on, recorded with
 * the request; an own submission records none.
 */
export async function submissionResponsibility(
  organizationId: string,
  actorUserId: string,
  subject: EmployeeIdentity,
): Promise<{ success: true; snapshot: { [key: string]: Json | undefined } } | ActionFailure> {
  if (subject.userId === actorUserId) return { success: true, snapshot: {} };
  const authorization = await authorizeResponsibilityForTarget({
    organizationId,
    responsibility: 'time_approval',
    actorUserId,
    targetUserId: subject.userId,
    targetRole: subject.role,
  });
  if (!authorization.success) {
    return { success: false, error: authorization.error };
  }
  return {
    success: true,
    snapshot: {
      holderEmployeeRecordId: authorization.holder.employeeRecordId,
      source: authorization.holder.source,
      configurationId: authorization.effective.configurationId,
      resolvedAt: new Date().toISOString(),
    },
  };
}

/** The sources a submission names: each calendar boundary's source once, in a stable order. */
export function submissionSourceInputs(input: SubmitTimeCorrectionInput): SourceInputs {
  return input.calendarAdjustment
    ? [
        ...new Map(
          input.calendarAdjustment.map((boundary) => [
            `${boundary.source.kind}:${boundary.source.id}`,
            boundary.source,
          ]),
        ).entries(),
      ]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([, source]) => source)
    : [input.source];
}

/** The context of every source, or the refusal of the first that has none. */
export async function loadSubmissionContexts(
  organizationId: string,
  subject: EmployeeIdentity,
  sourceInputs: SourceInputs,
): Promise<{ success: true; contexts: SourceContext[] } | ActionFailure<SourceRefusal>> {
  const contexts = await Promise.all(
    sourceInputs.map((source) => loadSourceContext({ organizationId, subject, source })),
  );
  const refusals = contexts.filter((context) => typeof context === 'string');
  if (refusals.length) {
    // A failed read outranks a missing source: the source may well exist.
    const error = refusals.includes('correction_timeline_unavailable')
      ? 'correction_timeline_unavailable'
      : 'source_not_found';
    return { success: false, error };
  }
  return { success: true, contexts: contexts.filter((context) => typeof context !== 'string') };
}

/** The sources a submission names, in the version loaded for it. */
export const namedSources = (contexts: readonly SourceContext[]): TimeCorrectionSource[] =>
  contexts.flatMap((context) => (context.source ? [context.source] : []));

/**
 * A calendar adjustment of legacy entries covers one whole approved session:
 * it runs from a clock-in to a clock-out, every entry inside it is a source,
 * and no session before it is still open. False when it does not, or when a
 * read fails; true when no legacy entry is a source.
 */
async function coversWholeLegacySession(input: {
  organizationId: string;
  userId: string;
  sourceInputs: SourceInputs;
  before: TimeCorrectionSnapshot;
}): Promise<boolean> {
  const legacySources = input.sourceInputs.filter((source) => source?.kind === 'legacy_entry');
  if (!legacySources.length) return true;
  const first = input.before.facts[0];
  const last = input.before.facts.at(-1);
  if (
    legacySources.length !== input.sourceInputs.length ||
    !first ||
    !last ||
    first.entryType !== 'clock_in' ||
    last.entryType !== 'clock_out'
  ) {
    return false;
  }
  const admin = createSupabaseAdminClient();
  const [inside, preceding] = await Promise.all([
    admin
      .from('time_entries')
      .select('id, status')
      .eq('organization_id', input.organizationId)
      .eq('user_id', input.userId)
      .gte('timestamp', first.timestamp)
      .lte('timestamp', last.timestamp)
      .limit(legacySources.length + 1),
    admin
      .from('time_entries')
      .select('entry_type')
      .eq('organization_id', input.organizationId)
      .eq('user_id', input.userId)
      .lt('timestamp', first.timestamp)
      .order('timestamp', { ascending: false })
      .limit(1),
  ]);
  const sourceIds = new Set(legacySources.map((source) => source?.id));
  return !(
    inside.error ||
    preceding.error ||
    inside.data?.length !== sourceIds.size ||
    inside.data.some((entry) => !sourceIds.has(entry.id) || entry.status !== 'approved') ||
    (preceding.data?.[0] && preceding.data[0].entry_type !== 'clock_out')
  );
}

/**
 * What the deletion of a live segment that ends a shift changes (`endShiftBeforeLastPart`): the
 * shift's segments as sources, their facts and the shift with its new end. Null for any other
 * submission, whose sources are the ones it names.
 */
function proposeShiftEnd(
  { kind, operationId }: SubmitTimeCorrectionInput,
  { userId }: EmployeeIdentity,
  [context, ...others]: readonly SourceContext[],
) {
  const { source: named, session } = context ?? {};
  if (kind !== 'delete' || others.length || !named || !session) return null;
  const segments = session.map(({ segment }) => segment);
  const upToNamed = session.slice(0, session.findIndex(({ source }) => source.id === named.id) + 1);
  const ended = endShiftBeforeLastPart(
    upToNamed.map(({ source, segment }) => ({
      source,
      facts: createSegmentCorrectionSnapshot(segment, segments, userId).facts,
    })),
    operationId,
  );
  return ended ? { ...ended, sources: ended.changed.map(({ source }) => source) } : null;
}

/**
 * Whether a change of one activity needs to know the end that a break beside it may hold: its source
 * then stores none. A first change of a job or activity takes the whole source and needs no end.
 */
function needsEndAtBreak(
  { kind, source }: SubmitTimeCorrectionInput,
  { facts }: TimeCorrectionSnapshot,
): boolean {
  const changesActivity =
    kind === 'split' ||
    (source?.kind === 'correction_application' && (kind === 'reclassify' || kind === 'reallocate'));
  return changesActivity && source?.kind !== 'legacy_entry' && facts.at(-1)?.entryType !== 'clock_out';
}

/**
 * The proposed facts merged into the source's: a calendar adjustment already
 * holds every fact, a correction of an approved correction changes the one
 * interval it names, any other kind merges into the whole source.
 */
async function mergeProposal(
  submission: SubmitTimeCorrectionInput,
  before: TimeCorrectionSnapshot,
  proposed: TimeCorrectionSnapshot,
  source: TimeCorrectionSource | undefined,
): Promise<ActionResult<{ snapshot: TimeCorrectionSnapshot }>> {
  if (submission.calendarAdjustment) return { success: true, snapshot: proposed };
  const read =
    source && needsEndAtBreak(submission, before)
      ? await readEndAtBreak(submission.organizationId, source, before.facts)
      : { success: true as const, end: null };
  if (!read.success) return read;
  const { end } = read;
  if (submission.source?.kind === 'correction_application') {
    return mergeApplicationCorrection({
      kind: submission.kind,
      before,
      proposed,
      factId: submission.source.factId,
      newFactIdPrefix: submission.operationId,
      end,
    });
  }
  if (submission.kind === 'split') return splitSource(before, proposed, end, submission.operationId);
  if (submission.kind === 'edit') {
    const edited = mergeLiveEdit(before, proposed, submission.source?.originalTimestamp);
    return edited.success && movesStartOfRunningBreak(before.facts, edited.snapshot.facts)
      ? CROSSES_MIDNIGHT
      : edited;
  }
  const snapshot = mergeCorrectionProposal(submission.kind, before, proposed);
  return snapshot ? { success: true, snapshot } : { success: false, error: 'activity_context_required' };
}

/**
 * The before and proposed snapshots of a submission and the sources they
 * rest on: a calendar adjustment replaces its sources' boundaries, a deletion
 * of the last part of a live shift ends that shift, any other kind merges its
 * proposed facts into the sources' facts.
 */
export async function proposeSubmission(input: {
  submission: SubmitTimeCorrectionInput;
  subject: EmployeeIdentity;
  sourceInputs: SourceInputs;
  contexts: SourceContext[];
}): Promise<
  | {
      success: true;
      before: TimeCorrectionSnapshot;
      proposed: TimeCorrectionSnapshot;
      sources: TimeCorrectionSource[];
    }
  | ActionFailure
> {
  const { submission, contexts } = input;
  // A proposal built on another version of its source than the one loaded now
  // is stale. The database rechecks the loaded version under the source's lock.
  const readVersion = submission.source?.version;
  if (
    readVersion !== undefined &&
    contexts.some((context) => context.source && !isSameSourceVersion(readVersion, context.source.version))
  ) {
    return { success: false, error: 'time_correction_stale_source' };
  }
  const shiftEnd = proposeShiftEnd(submission, input.subject, contexts);
  let before: TimeCorrectionSnapshot = {
    schemaVersion: 1,
    facts: shiftEnd?.before ?? contexts.flatMap((context) => context.snapshot.facts),
  };
  let proposedFacts: ProposedFactInput[] = submission.proposedFacts;
  if (submission.calendarAdjustment) {
    const proposal = proposeCalendarCorrection({ contexts, boundaries: submission.calendarAdjustment });
    if (!proposal.success) return proposal;
    proposedFacts = proposal.snapshot.facts;
    before = proposal.before;
    const wholeSession = await coversWholeLegacySession({
      organizationId: submission.organizationId,
      userId: input.subject.userId,
      sourceInputs: input.sourceInputs,
      before,
    });
    if (!wholeSession) return { success: false, error: 'calendar_incomplete_source' };
  }
  const proposedSnapshot = await buildProposedSnapshot({
    organizationId: submission.organizationId,
    before,
    proposedFacts,
  });
  // A read that did not complete is a retry; only an absent or foreign record or job is `source_not_found`.
  if (typeof proposedSnapshot === 'string') return { success: false, error: proposedSnapshot };
  const sources = shiftEnd?.sources ?? namedSources(contexts);
  const merged = shiftEnd
    ? { success: true as const, snapshot: { schemaVersion: 1 as const, facts: shiftEnd.proposed } }
    : await mergeProposal(submission, before, proposedSnapshot, sources[0]);
  if (!merged.success) return merged;
  if (!hasValidChronology(merged.snapshot)) {
    return { success: false, error: 'invalid_time_order' };
  }
  // A deletion can turn a recorded break boundary into a clock-in or clock-out without setting a time.
  if (submission.kind !== 'delete') {
    const tooOld = recordingTimeLimit();
    if (
      merged.snapshot.facts.some((fact) => tooOld(fact.timestamp) && !keepsRecordedTime(before.facts, fact))
    )
      return { success: false, error: 'recorded_time_too_old' };
  }
  if (exceedsLongestOpenTime(merged.snapshot.facts)) {
    return { success: false, error: 'correction_open_time_too_long' };
  }
  const proposed: TimeCorrectionSnapshot = {
    ...merged.snapshot,
    facts: splitCorrectionFactsAtMidnight(merged.snapshot.facts),
  };
  return { success: true, before, proposed, sources };
}
