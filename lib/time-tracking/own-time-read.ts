import 'server-only';

import { createHash } from 'node:crypto';
import type { OwnTime, OwnTimeRange } from '@werkflow/contracts/own-time';
import type { ActionResult } from '@/lib/action-result';
import { getLocalDayEnd, getLocalDayStart } from '@werkflow/domain/berlin';
import type { ActionContext } from '@/lib/org/action-context';
import { readOwnTimeAccountOverview, type TimeAccountOverview } from '@/lib/time-accounts/overview-queries';
import { entryCorrectionSource } from '@/lib/time-corrections/entry-source';
import { type ClosedTimePeriod, isEntryInClosedPeriod } from './closed-period-dates';
import { readClosedTimePeriods } from './closed-period-reads';
import { readTimeEntriesWindow } from './entry-window-read';
import type { TimeEntry } from './types';

// The caller's own time for the phone (GET /api/field-sync/v1/time): the
// entries of a Berlin date range as the employee's Verlauf reads them, and the
// Zeitkonto as its page reads it, through the same readers. Admin and Büro
// read only their own time here too.

/** The instants from the start of `from` to the end of `to` in Berlin; null when a date has no Berlin day. */
function berlinWindow(range: OwnTimeRange): { fromTimestamp: number; toTimestamp: number } | null {
  // A Berlin date's noon in UTC lies on that Berlin date in every season.
  const onBerlinDate = (date: string): Date => new Date(`${date}T12:00:00.000Z`);
  try {
    return {
      fromTimestamp: getLocalDayStart(onBerlinDate(range.from)).getTime(),
      toTimestamp: getLocalDayEnd(onBerlinDate(range.to)).getTime(),
    };
  } catch {
    // The time zone data resolves no midnight for such a date: the range is invalid, never a retry.
    return null;
  }
}

function toOwnEntry(
  entry: TimeEntry,
  closedPeriods: readonly ClosedTimePeriod[],
): OwnTime['entries'][number] {
  return {
    id: entry.id,
    entryType: entry.entryType,
    activityKind: entry.activityKind ?? null,
    timestamp: entry.timestamp,
    jobId: entry.jobId,
    status: entry.status,
    isManual: entry.isManual,
    pendingCorrection:
      entry.pendingCorrectionRequestId && entry.pendingCorrectionKind
        ? { requestId: entry.pendingCorrectionRequestId, kind: entry.pendingCorrectionKind }
        : null,
    inClosedPeriod: isEntryInClosedPeriod(entry, closedPeriods),
    correctionSource: entryCorrectionSource(entry),
  };
}

function toOwnTimeAccount(overview: TimeAccountOverview): OwnTime['timeAccount'] {
  return {
    account: overview.account
      ? { currentBalanceMinutes: overview.account.currentBalanceMinutes, openedOn: overview.account.openedOn }
      : null,
    periods: overview.periods,
    hasMorePeriods: overview.hasMorePeriods,
    events: overview.events,
    hasMoreEvents: overview.hasMoreEvents,
  };
}

/**
 * The caller's own entries from the start of `from` to the end of `to` in
 * Berlin, each marked when a closed period holds its day, and their own
 * Zeitkonto. A range without Berlin days is `invalid_range`; a source that
 * cannot be read fails the whole read.
 */
export async function readOwnTime(
  context: ActionContext,
  range: OwnTimeRange,
): Promise<ActionResult<{ time: OwnTime }, 'invalid_range' | 'read_failed'>> {
  const window = berlinWindow(range);
  if (!window) return { success: false, error: 'invalid_range' };
  const [entries, closedPeriods, timeAccount] = await Promise.all([
    readTimeEntriesWindow(context, { ...window, userId: context.userId }),
    readClosedTimePeriods(context),
    readOwnTimeAccountOverview(context),
  ]);
  if (!entries.success || !closedPeriods.success || !timeAccount.success)
    return { success: false, error: 'read_failed' };
  const content = {
    userId: context.userId,
    organizationId: context.orgId,
    from: range.from,
    to: range.to,
    entries: entries.entries.map((entry) => toOwnEntry(entry, closedPeriods.periods)),
    timeAccount: toOwnTimeAccount(timeAccount.data),
  };
  // Read time is outside the version, so unchanged content can answer 304.
  const version = createHash('sha256').update(JSON.stringify(content)).digest('base64url');
  return { success: true, time: { version, confirmedAt: new Date().toISOString(), ...content } };
}
