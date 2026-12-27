import {
  submittedEntries,
  type InteractiveCalendarSession,
  type PendingSession,
  type TimeEntry,
  type TimeEntryRow,
} from './types';
import {
  calculateCalendarWorkBlocks,
  createSessionFromCalendarBlock,
  isMadeUpDayEnd,
} from './calendar-blocks';
import type { OrganizationTimeTrackingSettings } from './settings';
import { formatBerlinLocalDate } from '@werkflow/domain/berlin';

/**
 * Pending time entries reach the database in one insert per manual submission
 * (`addManualEntry`), so the rows of one session share a user, a local day and
 * a creation instant. Grouping walks each such submission in timestamp order:
 * a clock-in opens a session, breaks attach to the open session (from
 * submissions made while the action still took breaks) and a clock-out closes
 * it. Rows that never pair stay single-entry sessions.
 *
 * Pairing is never by creation time: rows of one bulk insert share it, and
 * pairing them would weld unrelated rows into bogus multi-day sessions.
 */
export type PendingEntryGroup = {
  /** Id of the row that opened the session (the clock-in when there is one). */
  id: string;
  userId: string;
  /** Local day of the session for display. */
  date: string;
  createdAt: string;
  clockIn: TimeEntryRow | null;
  clockOut: TimeEntryRow | null;
  /** Every row of the session, breaks included, in timestamp order. */
  entries: TimeEntryRow[];
};

const SUBMISSION_WINDOW_MS = 5000;

function splitSubmissions(rows: TimeEntryRow[]): TimeEntryRow[][] {
  const byCreation = [...rows].sort((left, right) => left.created_at.localeCompare(right.created_at));
  const submissions: TimeEntryRow[][] = [];
  let current: TimeEntryRow[] = [];
  let previousCreated = Number.NEGATIVE_INFINITY;
  for (const row of byCreation) {
    const created = new Date(row.created_at).getTime();
    if (current.length > 0 && created - previousCreated > SUBMISSION_WINDOW_MS) {
      submissions.push(current);
      current = [];
    }
    current.push(row);
    previousCreated = created;
  }
  if (current.length > 0) submissions.push(current);
  return submissions;
}

function walkSubmission(rows: TimeEntryRow[], userId: string, date: string): PendingEntryGroup[] {
  const groups: PendingEntryGroup[] = [];
  let open: PendingEntryGroup | null = null;
  const single = (row: TimeEntryRow): PendingEntryGroup => ({
    id: row.id,
    userId,
    date,
    createdAt: row.created_at,
    clockIn: row.entry_type === 'clock_in' ? row : null,
    clockOut: row.entry_type === 'clock_out' ? row : null,
    entries: [row],
  });
  for (const row of [...rows].sort((left, right) => left.timestamp.localeCompare(right.timestamp))) {
    if (row.entry_type === 'clock_in') {
      if (open) groups.push(open);
      open = single(row);
      continue;
    }
    if (!open) {
      groups.push(single(row));
      continue;
    }
    open.entries.push(row);
    if (row.entry_type === 'clock_out') {
      open.clockOut = row;
      groups.push(open);
      open = null;
    }
  }
  if (open) groups.push(open);
  return groups;
}

export function groupPendingEntries(rows: TimeEntryRow[]): PendingEntryGroup[] {
  const byUserAndDay = new Map<string, TimeEntryRow[]>();
  for (const row of rows) {
    const key = `${row.user_id}:${formatBerlinLocalDate(new Date(row.timestamp))}`;
    byUserAndDay.set(key, [...(byUserAndDay.get(key) ?? []), row]);
  }
  const groups: PendingEntryGroup[] = [];
  for (const dayRows of byUserAndDay.values()) {
    const first = dayRows[0];
    if (!first) continue;
    const date = formatBerlinLocalDate(new Date(first.timestamp));
    for (const submission of splitSubmissions(dayRows)) {
      groups.push(...walkSubmission(submission, first.user_id, date));
    }
  }
  return groups.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

// A clock-in can close the preceding block but belongs only to its own. A shared break end belongs to both.
function belongsToBlock(entry: TimeEntry, start: TimeEntry | null): boolean {
  return !isMadeUpDayEnd(entry) && (entry.entryType !== 'clock_in' || entry.id === start?.id);
}

/** A decision covers the submission. Each edit covers one of its calendar blocks. */
export function approvalBlocks(
  session: PendingSession,
  day: TimeEntry[],
  settings: OrganizationTimeTrackingSettings,
): InteractiveCalendarSession[] {
  const submitted = new Set(session.entryIds);
  const blocks = calculateCalendarWorkBlocks(day).filter((block) =>
    block.sourceEntries.some((entry) => submitted.has(entry.id) && belongsToBlock(entry, block.startEntry)),
  );
  if (!blocks.length && submitted.size === 1) {
    const { clockIn, clockOut } = session;
    return [
      {
        clockIn,
        clockOut,
        sourceEntries: submittedEntries(session),
        durationMinutes: null,
        jobId: clockIn?.jobId ?? clockOut?.jobId ?? null,
        isOrphan: true,
      },
    ];
  }
  return blocks.map((block) => createSessionFromCalendarBlock(block, undefined, settings));
}

/** A substitute without day access sees the block, never the next job, reviewers or nested correction sources. */
export function limitedApprovalBlock(block: InteractiveCalendarSession): InteractiveCalendarSession {
  const { clockIn, clockOut, jobId, calendarBlockId, sharedBreakEndId } = block;
  const visible = (entry: TimeEntry): TimeEntry => ({
    id: entry.id,
    userId: entry.userId,
    organizationId: entry.organizationId,
    entryType: entry.entryType,
    timestamp: entry.timestamp,
    isManual: entry.isManual,
    jobId: entry.jobId === jobId ? jobId : null,
    status: entry.status,
    reviewedBy: null,
    reviewedAt: null,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  });
  const boundary = clockOut && !belongsToBlock(clockOut, clockIn) ? clockOut : null;
  return {
    clockIn: clockIn && visible(clockIn),
    clockOut: clockOut && !boundary ? visible(clockOut) : null,
    ...(boundary && { boundaryAt: boundary.timestamp }),
    sourceEntries: (block.sourceEntries ?? []).filter((entry) => belongsToBlock(entry, clockIn)).map(visible),
    breaks: (block.breaks ?? []).map(({ breakStart, breakEnd }) => ({
      breakStart: visible(breakStart),
      breakEnd: breakEnd && visible(breakEnd),
    })),
    jobId,
    durationMinutes: block.durationMinutes,
    isOrphan: Boolean(block.isOrphan),
    breakPolicy: block.breakPolicy,
    ...(calendarBlockId && { calendarBlockId }),
    ...(sharedBreakEndId && { sharedBreakEndId }),
    ...(block.isOnBreakBlock && { isOnBreakBlock: true }),
  };
}
