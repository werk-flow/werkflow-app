import { expect, test } from 'bun:test';
import { resolveBerlinWallTime } from '@werkflow/domain/berlin';
import type { TimeEntry, TimeEntryStatus, TimeEntryType, TimeSegmentKind } from '@/lib/time-tracking/types';
import { approvedTimeOfJob } from './billing-time';

// A billing step bills each person's approved time and travel on a job: only
// closed, approved activities of the job, work and call-out as time, travel as
// travel, summed and rounded once to thousandths of an hour.

const organizationId = '95500000-0000-4000-8000-000000000001';
const lena = '95500000-0000-4000-8000-000000000002';
const paul = '95500000-0000-4000-8000-000000000003';
const job = '95500000-0000-4000-8000-000000000004';
const otherJob = '95500000-0000-4000-8000-000000000005';
const NOW = berlin('2026-11-20T18:00');

function berlin(localDateTime: string): Date {
  const resolved = resolveBerlinWallTime(localDateTime);
  if (!resolved) throw new Error(`Not a Berlin wall time: ${localDateTime}`);
  return resolved.instant;
}

let sequence = 0;
function entry(
  userId: string,
  entryType: TimeEntryType,
  localDateTime: string,
  extra: { jobId?: string | null; status?: TimeEntryStatus; activityKind?: TimeSegmentKind } = {},
): TimeEntry {
  sequence += 1;
  const timestamp = berlin(localDateTime).toISOString();
  return {
    id: `95500000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
    userId,
    organizationId,
    entryType,
    timestamp,
    isManual: false,
    jobId: extra.jobId === undefined ? job : extra.jobId,
    status: extra.status ?? 'approved',
    reviewedBy: null,
    reviewedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    activityKind: extra.activityKind,
  };
}

test('approved work, call-out and travel on the job bill per person, in hours with three decimals', () => {
  const entries = [
    // Lena drives 0:20 to the job, works 07:21–09:30, takes a break, works 10:00–12:00.
    entry(lena, 'clock_in', '2026-11-19T07:00', { activityKind: 'travel' }),
    entry(lena, 'clock_out', '2026-11-19T07:20', { activityKind: 'travel' }),
    entry(lena, 'clock_in', '2026-11-19T07:21'),
    entry(lena, 'break_start', '2026-11-19T09:30', { jobId: null }),
    entry(lena, 'break_end', '2026-11-19T10:00', { jobId: null }),
    entry(lena, 'clock_in', '2026-11-19T10:00'),
    entry(lena, 'clock_out', '2026-11-19T12:00'),
    // A call-out at night bills as time.
    entry(lena, 'clock_in', '2026-11-19T22:00', { activityKind: 'callout' }),
    entry(lena, 'clock_out', '2026-11-19T23:07', { activityKind: 'callout' }),
    // Standby and another job bill nothing here.
    entry(paul, 'clock_in', '2026-11-19T08:00', { activityKind: 'standby' }),
    entry(paul, 'clock_out', '2026-11-19T09:00', { activityKind: 'standby' }),
    entry(paul, 'clock_in', '2026-11-19T09:00', { jobId: otherJob }),
    entry(paul, 'clock_out', '2026-11-19T10:00', { jobId: otherJob }),
  ];
  expect(approvedTimeOfJob(job, entries, NOW)).toEqual([
    { kind: 'travel', jobId: job, userId: lena, thousandths: 333 },
    // 2:09 + 2:00 + 1:07 = 5:16, 5.2666… h.
    { kind: 'time', jobId: job, userId: lena, thousandths: 5267 },
  ]);
});

test('pending, rejected, running and unclosed time bills nothing until it is approved and closed', () => {
  const entries = [
    // Paul's manual day waits for approval.
    entry(paul, 'clock_in', '2026-11-19T07:00', { status: 'pending' }),
    entry(paul, 'clock_out', '2026-11-19T09:00', { status: 'pending' }),
    // Paul's corrected end waits for approval: the activity counts as pending.
    entry(paul, 'clock_in', '2026-11-19T10:00'),
    entry(paul, 'clock_out', '2026-11-19T11:00', { status: 'pending' }),
    // Lena's rejected time and an earlier day without its end.
    entry(lena, 'clock_in', '2026-11-18T07:00', { status: 'rejected' }),
    entry(lena, 'clock_out', '2026-11-18T08:00', { status: 'rejected' }),
    entry(lena, 'clock_in', '2026-11-18T09:00'),
    // Lena works right now.
    entry(lena, 'clock_in', '2026-11-20T16:00'),
  ];
  expect(approvedTimeOfJob(job, entries, NOW)).toEqual([]);
});

test('a day slice of a recorded activity still open after midnight bills nothing until the activity ends', () => {
  // Lena's night call-out from 22:00 is still running: the job read closes yesterday's slice at midnight.
  const segment = '95500000-0000-4000-8000-000000000099';
  const slice = (id: string, entryType: TimeEntryType, localDateTime: string): TimeEntry => ({
    ...entry(lena, entryType, localDateTime, { activityKind: 'callout' }),
    id,
    canonicalSegmentId: segment,
  });
  const entries = [
    slice(`${segment}:0:start`, 'clock_in', '2026-11-19T22:00'),
    slice(`${segment}:0:end`, 'clock_out', '2026-11-20T00:00'),
    slice(`${segment}:1:start`, 'clock_in', '2026-11-20T00:00'),
  ];
  expect(approvedTimeOfJob(job, entries, NOW, new Set([segment]))).toEqual([]);
  // Once it has a recorded end, the read no longer names it open, and both slices bill.
  expect(
    approvedTimeOfJob(job, [...entries, slice(`${segment}:1:end`, 'clock_out', '2026-11-20T01:00')], NOW),
  ).toEqual([{ kind: 'time', jobId: job, userId: lena, thousandths: 3000 }]);
});
