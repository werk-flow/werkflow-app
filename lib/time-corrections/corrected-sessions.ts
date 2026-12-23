import 'server-only';
import { type CanonicalSegment, projectedTransitionEntries } from '@/lib/time-tracking/canonical-entries';
import { toTimeActivitySelection } from '@/lib/time-tracking/segments';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { correctedEntriesInWindow } from './projection';
import type { TimeCorrectionApplicationProjection } from './types';

/**
 * Live sessions with approved corrections as clock entries, for a reader that counts live time by
 * segment. A corrected segment stores only its own boundaries: work before a break is one clock-in,
 * and the break that follows ends it. So a session with a corrected segment is read whole: all its
 * segments become the entries the week shows, the corrections replace those of the corrected ones,
 * and each corrected boundary meets its neighbours. Every kept entry names its segment
 * (`canonicalSegmentId`) and carries the segment's activity with its details.
 *
 * `entries` holds these sessions, the older entries and the correction facts in one time order, the
 * window's end excluded. `uncorrected` holds the segments of all other sessions, unchanged.
 * `segments` must reach over whole days of the window: a part left out leaves its session open.
 */
export function readCorrectedSessions<Segment extends CanonicalSegment>(input: {
  segments: readonly Segment[];
  olderEntries: readonly TimeEntry[];
  applications: readonly TimeCorrectionApplicationProjection[];
  organizationId: string;
  userByEmployee: ReadonlyMap<string, string>;
  window: { from: Date; to: Date; now: Date };
}): { entries: TimeEntry[]; uncorrected: Segment[] } {
  const { segments, applications, window } = input;
  const correctedSegmentIds = new Set(
    applications.flatMap(({ sources }) =>
      sources.flatMap(({ kind, id }) => (kind === 'canonical_segment' ? [id] : [])),
    ),
  );
  const correctedSessionIds = new Set(
    segments.flatMap(({ segment }) => (correctedSegmentIds.has(segment.id) ? [segment.sessionId] : [])),
  );
  const { corrected = [], uncorrected = [] } = Object.groupBy(segments, ({ segment }) =>
    correctedSessionIds.has(segment.sessionId) ? 'corrected' : 'uncorrected',
  );
  const activityBySegment = new Map(
    corrected.map(({ segment }) => [segment.id, toTimeActivitySelection(segment)]),
  );
  const live = projectedTransitionEntries(corrected, input.userByEmployee, window).map((entry) => ({
    ...entry,
    activitySelection: activityBySegment.get(entry.canonicalSegmentId ?? ''),
  }));
  const entries = correctedEntriesInWindow(
    [...input.olderEntries, ...live],
    applications,
    input.organizationId,
    { fromMs: window.from.getTime(), toMs: window.to.getTime() - 1 },
  );
  return { entries, uncorrected };
}
