import type { ActionResult } from '@/lib/action-result';
import { logReadErrors } from '@/lib/data/read-request-cache';
import 'server-only';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { correctionSource } from './entry-source';
import { applyCorrectionFacts, openFactOf } from './projection';
import { readRecordedTimeWindow, setsFutureTime } from './recorded-time';
import { breakThatEnds } from './shift-end';
import { correctionTimelineWindow, validateCorrectionTimeline } from './timeline-validation';
import {
  isTimeCorrectionSnapshot,
  type TimeCorrectionFact,
  type TimeCorrectionSnapshot,
  type TimeCorrectionSource,
} from './types';

type TimelineCheck = ActionResult<{ revision: number }>;

export type CorrectionCandidate = {
  before: TimeCorrectionSnapshot;
  proposed: TimeCorrectionSnapshot;
  sources: TimeCorrectionSource[];
};

/** A transport retry must reach the RPC's authoritative idempotency check without revalidating an already applied result. */
export async function correctionOperationExists(
  organizationId: string,
  actorId: string,
  operationId: string,
): Promise<boolean> {
  const { data, error } = await createSupabaseAdminClient()
    .from('time_correction_events')
    .select('id')
    .eq('organization_id', organizationId)
    .eq('actor_id', actorId)
    .eq('operation_id', operationId)
    .maybeSingle();
  if (error) throw new Error('Correction operation lookup failed.');
  return Boolean(data);
}

/** Called after subject/responsibility authorization. Never return this organization history to a client. */
export async function readCorrectionTimelineRevision(organizationId: string): Promise<TimelineCheck> {
  const revision = await createSupabaseAdminClient()
    .from('time_timeline_revisions')
    .select('revision')
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (revision.error) {
    logReadErrors('readCorrectionTimelineRevision: read failed', revision.error);
    return { success: false, error: 'correction_timeline_unavailable' };
  }
  return { success: true, revision: revision.data?.revision ?? 0 };
}

/**
 * Where the last activity of a source ends when a break beside it holds that end (`breakThatEnds`), with
 * the corrections of that break approved so far. Null when the activity has an end of its own or runs.
 * Refused when an approved correction replaced the source.
 */
export async function readEndAtBreak(
  organizationId: string,
  source: TimeCorrectionSource,
  facts: readonly TimeCorrectionFact[],
): Promise<ActionResult<{ end: string | null }>> {
  const window = correctionTimelineWindow(facts);
  if (!window) return { success: true, end: null };
  const recorded = await readRecordedTimeWindow(createSupabaseAdminClient(), { organizationId, ...window });
  if (!recorded) return { success: false, error: 'correction_timeline_unavailable' };
  // A correction that gave their time to somebody else brings that person's entries along.
  const entries = applyCorrectionFacts(recorded.entries, recorded.applications, organizationId).filter(
    ({ status, userId }) => status === 'approved' && window.userIds.includes(userId),
  );
  const last = entries.findLast((entry) => correctionSource(entry)?.id === source.id);
  // Another approved correction holds this time now.
  if (!last) return { success: false, error: 'time_correction_stale_source' };
  return { success: true, end: breakThatEnds(entries, last)?.timestamp ?? null };
}

export async function checkCorrectionTimeline(
  organizationId: string,
  candidates: readonly CorrectionCandidate[],
  expectedRevision?: number,
): Promise<TimelineCheck> {
  const revision = await readCorrectionTimelineRevision(organizationId);
  if (!revision.success) return revision;
  if (expectedRevision !== undefined && expectedRevision !== revision.revision)
    return { success: false, error: 'time_correction_timeline_changed' };
  const factsOf = ({ before, proposed }: CorrectionCandidate) => [...before.facts, ...proposed.facts];
  const window = correctionTimelineWindow(candidates.flatMap(factsOf));
  // A correction that names no time cannot be checked, and no reader would find it.
  if (!window || candidates.some((candidate) => factsOf(candidate).length === 0))
    return { success: false, error: 'correction_timeline_conflict' };
  if (candidates.some(({ before, proposed }) => setsFutureTime(before.facts, proposed.facts)))
    return { success: false, error: 'future_timestamp' };
  const { affectedDays, from, to, userIds } = window;
  const recorded = await readRecordedTimeWindow(createSupabaseAdminClient(), {
    organizationId,
    userIds,
    from,
    to,
  });
  if (!recorded) return { success: false, error: 'correction_timeline_unavailable' };
  // On first send, a replaced source can still have its original version. Projecting it again
  // would put the proposal beside its replacement and report an overlap.
  if (expectedRevision !== undefined) {
    const sources = candidates.flatMap((candidate) => candidate.sources);
    for (const application of recorded.applications) {
      for (const applied of application.sources) {
        if (sources.some(({ kind, id }) => kind === applied.kind && id === applied.id))
          return { success: false, error: 'time_correction_stale_source' };
      }
    }
  }
  const candidateId = (index: number) => `candidate-${index}`;
  const refusal = validateCorrectionTimeline({
    organizationId,
    affectedDays,
    entries: recorded.entries,
    applications: recorded.applications,
    candidates: candidates.map((candidate, index) => ({
      applicationId: candidateId(index),
      requestId: candidateId(index),
      appliedAt: new Date().toISOString(),
      appliedBy: '',
      sourceFingerprint: '',
      snapshot: candidate.proposed,
      before: candidate.before,
      sources: candidate.sources,
    })),
    running: recorded.running,
    correctedOpenTime: new Set(
      candidates.flatMap(({ before }, index) => (openFactOf(before.facts) ? [candidateId(index)] : [])),
    ),
  });
  return refusal ? { success: false, error: refusal } : revision;
}

/** Reload the exact revisions about to be approved, and validate a batch as one composed change. */
export async function checkCorrectionReviewTimeline(
  organizationId: string,
  requests: readonly { requestId: string; expectedRevision: number }[],
): Promise<TimelineCheck> {
  const admin = createSupabaseAdminClient();
  const requestIds = requests.map((request) => request.requestId);
  // A request keeps few revisions, so reading them by request id and keeping the
  // expected one in memory replaces two round trips per request with two batched reads.
  const [revisions, sources] = await Promise.all([
    readInBatches(requestIds, (batch) =>
      readCompleteRows(
        (from, to) =>
          admin
            .from('time_correction_request_revisions')
            .select('request_id, revision, before_snapshot, proposed_snapshot')
            .eq('organization_id', organizationId)
            .in('request_id', [...batch])
            .order('request_id')
            .order('revision')
            .range(from, to),
        LIST_ROW_CAP,
      ),
    ),
    readInBatches(requestIds, (batch) =>
      readCompleteRows(
        (from, to) =>
          admin
            .from('time_correction_request_sources')
            .select('*')
            .eq('organization_id', organizationId)
            .in('request_id', [...batch])
            .order('request_id')
            .order('revision')
            .order('ordinal')
            .range(from, to),
        LIST_ROW_CAP,
      ),
    ),
  ]);
  if (revisions.error || sources.error) return { success: false, error: 'correction_timeline_unavailable' };
  const candidates: CorrectionCandidate[] = [];
  for (const request of requests) {
    const revision = revisions.data.find(
      (row) => row.request_id === request.requestId && row.revision === request.expectedRevision,
    );
    if (
      !revision ||
      !isTimeCorrectionSnapshot(revision.before_snapshot) ||
      !isTimeCorrectionSnapshot(revision.proposed_snapshot)
    )
      return { success: false, error: 'correction_timeline_unavailable' };
    const sourceRows = sources.data.filter(
      (source) => source.request_id === request.requestId && source.revision === request.expectedRevision,
    );
    if (
      sourceRows.some(
        (source) =>
          !(
            source.time_entry_id ??
            source.time_segment_id ??
            source.time_session_id ??
            source.correction_application_id
          ),
      )
    )
      return { success: false, error: 'correction_timeline_unavailable' };
    candidates.push({
      before: revision.before_snapshot,
      proposed: revision.proposed_snapshot,
      sources: sourceRows.flatMap((source) => {
        const id =
          source.time_entry_id ??
          source.time_segment_id ??
          source.time_session_id ??
          source.correction_application_id;
        return id ? [{ kind: source.source_kind, id, version: source.source_version }] : [];
      }),
    });
  }
  return checkCorrectionTimeline(organizationId, candidates);
}
