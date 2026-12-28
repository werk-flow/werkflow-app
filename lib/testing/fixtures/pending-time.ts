import { recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import type { PendingTime } from '@/lib/time-corrections/provisional-summary';
import type { TimeCorrectionSnapshot } from '@/lib/time-corrections/types';
import type { TimeEntry } from '@/lib/time-tracking/types';

export const fullWindow = {
  fromMs: Number.NEGATIVE_INFINITY,
  toMs: Number.POSITIVE_INFINITY,
};

export type Waiting = { beforeSnapshot: TimeCorrectionSnapshot; proposedSnapshot: TimeCorrectionSnapshot };

/** An entry by hand or an accepted one, as `recordedEntry` takes it. */
export type Entered = Pick<TimeEntry, 'entryType' | 'timestamp'> & Partial<Pick<TimeEntry, 'activityKind'>>;

/**
 * One person's time that waits. What each correction changes stands recorded as an approved
 * correction of its own, so a test gives only the facts before and after.
 */
export function pendingTime(
  userId: string,
  corrections: readonly Waiting[],
  entries: { submissions?: readonly (readonly Entered[])[]; accepted?: readonly Entered[] } = {},
): PendingTime {
  const entered = (list: readonly Entered[], id: string, status: TimeEntry['status']) =>
    list.map(({ entryType, timestamp, activityKind }, index) =>
      recordedEntry(`${id}-${index}`, entryType, Date.parse(timestamp), { userId, status, activityKind }),
    );
  const submissions = (entries.submissions ?? []).map((list, index) =>
    entered(list, `submission-${index}`, 'pending'),
  );
  const changed = corrections.map((snapshots, index) => ({
    ...snapshots,
    sources: snapshots.beforeSnapshot.facts.length
      ? [{ kind: 'correction_application' as const, id: `recorded-${index}`, version: 'version' }]
      : [],
  }));
  return {
    organizationId: 'org',
    window: fullWindow,
    userId,
    corrections: changed.map(({ sources, beforeSnapshot, proposedSnapshot }, index) => ({
      id: `request-${index}`,
      sources,
      revision: {
        revision: 1,
        reason: 'Vergessen',
        beforeSnapshot,
        proposedSnapshot,
        createdBy: userId,
        createdAt: '2026-12-01T08:00:00.000Z',
      },
    })),
    submissions,
    recorded: {
      entries: [...entered(entries.accepted ?? [], 'accepted', 'approved'), ...submissions.flat()],
      applications: changed.flatMap(({ sources, beforeSnapshot }) =>
        sources.map(({ id }) => ({
          applicationId: id,
          requestId: id,
          appliedAt: '2026-11-30T08:00:00.000Z',
          appliedBy: 'office',
          sourceFingerprint: 'version',
          snapshot: beforeSnapshot,
          sources: [],
        })),
      ),
    },
  };
}
