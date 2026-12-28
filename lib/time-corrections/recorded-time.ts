import 'server-only';
import type { AdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { getCanonicalEntriesOfUsers } from '@/lib/time-tracking/canonical-entries';
import type { RunningActivity } from '@/lib/time-tracking/segments';
import { toTimeEntries, type TimeEntry } from '@/lib/time-tracking/types';
import { loadApprovedCorrectionProjection } from './approved-projection';
import type { TimeCorrectionApplicationProjection, TimeCorrectionFact } from './types';

// The recorded time that new time is checked against, before it is filed and again before it is
// approved: a Zeitkorrektur (timeline-server.ts) and time entered by hand (manual-entry-staging.ts,
// review-actions.ts in lib/time-tracking).

/**
 * How far ahead of the server's clock new time may lie: a device whose clock runs fast still corrects
 * "until now". The clock accepts the same for a captured event (`c_clock_skew_tolerance` of
 * transition_time_activity).
 */
const CLOCK_SKEW_TOLERANCE_MS = 5 * 60_000;

const newestAcceptedTime = () => Date.now() + CLOCK_SKEW_TOLERANCE_MS;

export function keepsRecordedTime(before: readonly TimeCorrectionFact[], fact: TimeCorrectionFact): boolean {
  return before.some(
    ({ entryType, timestamp }) =>
      entryType === fact.entryType && Date.parse(timestamp) === Date.parse(fact.timestamp),
  );
}

/** Whether a correction sets a time that is still to come. A recorded one that it only keeps is no such time. */
export function setsFutureTime(
  before: readonly TimeCorrectionFact[],
  proposed: readonly TimeCorrectionFact[],
): boolean {
  const newest = newestAcceptedTime();
  return proposed.some((fact) => Date.parse(fact.timestamp) > newest && !keepsRecordedTime(before, fact));
}

export type RecordedTime = {
  /** Hand-entered, older and live entries, before any correction. */
  entries: TimeEntry[];
  applications: TimeCorrectionApplicationProjection[];
  /** The live segments without an end; `entries` holds them as if they ended at `endRunningAt`. */
  running: ReadonlyMap<string, RunningActivity>;
};

/** The people's recorded time in the window; null when a read fails, which is never taken for no time. */
export async function readRecordedTimeWindow(
  admin: AdminClient,
  scope: {
    organizationId: string;
    userIds: string[];
    from: string;
    applicationsFrom?: string;
    to: string;
    /**
     * Where time that still runs ends. By default the newest accepted time, so that a check accepts
     * nothing that its end would break.
     */
    endRunningAt?: Date;
  },
): Promise<RecordedTime | null> {
  const { organizationId, userIds, from, to } = scope;
  const applicationWindow = { ...scope, from: scope.applicationsFrom ?? from };
  const [legacy, canonical, applications] = await Promise.all([
    // One user sits in exactly one batch, so each user's entries keep their timestamp order.
    readInBatches(userIds, (batch) =>
      readCompleteRows(
        (offset, end) =>
          admin
            .from('time_entries')
            .select('*')
            .eq('organization_id', organizationId)
            .in('user_id', [...batch])
            .gte('timestamp', from)
            .lte('timestamp', to)
            .order('timestamp')
            .order('created_at')
            .order('id')
            .range(offset, end),
        LIST_ROW_CAP,
      ),
    ),
    getCanonicalEntriesOfUsers(admin, {
      organizationId,
      userIds,
      from,
      to,
      endRunningAt: scope.endRunningAt ?? new Date(newestAcceptedTime()),
    }),
    // eslint-disable-next-line no-restricted-syntax -- the null is refused together with the two other reads on the next line
    loadApprovedCorrectionProjection(admin, applicationWindow).catch(() => null),
  ]);
  if (legacy.error || !canonical || !applications) return null;
  return {
    entries: [...toTimeEntries(legacy.data), ...canonical.entries],
    applications,
    running: canonical.runningSegments,
  };
}
