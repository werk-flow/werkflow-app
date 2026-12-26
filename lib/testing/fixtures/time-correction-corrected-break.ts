// A live-recorded break that a Zeitkorrektur made work or a call-out (werk-flow/werkflow-planning#1241),
// in the world of `running-time-correction-world.ts`. Prints as JSON for each shift what the week, the
// Zeitkonto, the clock, the calendar and the job count, what a further correction does with the
// displayed entries, a month closed before the hour counted, and a day from before live capture.
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { pairActivityIntervals } from '@werkflow/domain/activity-intervals';
import { formatBerlinLocalDateTime } from '@werkflow/domain/berlin';
import { calendarCorrectionBoundaries } from '@/lib/time-corrections/calendar-draft';
import { entryCorrectionTarget } from '@/lib/time-corrections/entry-source';
import { calculateCalendarWorkBlocks } from '@/lib/time-tracking/calendar-blocks';
import type { TimeEntry, TimeEntryStatus, TimeEntryType } from '@/lib/time-tracking/types';
import { calculateWorkSessions } from '@/lib/time-tracking/work-sessions';
import { ORGANIZATION_A } from './action-boundary-world';
import {
  approveLatest,
  as,
  at,
  boundary,
  clock,
  clockOuts,
  correct,
  correctListed,
  goTo,
  jobId,
  minutes,
  newId,
  now,
  onTheWeb,
  readClock,
  rowsOf,
  startCase,
  text,
  weekEntries,
  workerId,
  workerRecordId,
  world,
  type Row,
} from './running-time-correction-world';

const { buildTimePeriodPreparation } = await import('@/lib/time-accounts/period-preparation');
const { getBerlinInstant } = await import('@/lib/time-accounts/period-sources');
const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');
const { getTimeEntriesForJob } = await import('@/lib/time-tracking/entry-read-actions');
const { approvedTimeOfJob } = await import('@/lib/orders/billing-time');
const { saveEntryBlock } = await import('@/lib/time-tracking/entry-block-actions');
const { reviewEntries } = await import('@/lib/time-tracking/review-actions');

/** `save_time_entry_block` and `review_time_entries` beside the functions of the shared world. */
const sharedFunctions = world.rpc;
world.rpc = async (call) => {
  const { p_changes: changes, p_entry_ids: reviewed } = call.args;
  if (call.name === 'save_time_entry_block' && Array.isArray(changes))
    changes.forEach((change: Row) => {
      const row = rowsOf('time_entries').find(({ id }) => id === change.id);
      assert.ok(row);
      row.timestamp = change.timestamp;
    });
  else if (call.name === 'review_time_entries' && Array.isArray(reviewed))
    for (const row of rowsOf('time_entries').filter(({ id }) => reviewed.includes(id)))
      row.status = call.args.p_decision;
  else return sharedFunctions(call);
  return { data: 1, error: null };
};

const wallTime = (value: string) => formatBerlinLocalDateTime(value).slice(11, 16);
const sum = (values: ReadonlyArray<number | null>) =>
  values.reduce<number>((total, value) => total + (value ?? 0), 0);

/** Makes the shift's part `index` that began at `from` another activity; the office approves it. */
async function breakWas(time: string, index: number, from: string, activityKind: 'work' | 'callout') {
  goTo(time);
  as('employee');
  const source = { kind: 'canonical_segment' as const, id: text(rowsOf('time_segments')[index]?.id) };
  const proposedFacts = [boundary('break_start', from, { activityKind })];
  const answer = await onTheWeb({ kind: 'reclassify', source, proposedFacts });
  return answer === 'accepted' ? approveLatest() : answer;
}

const CALLOUT = { kind: 'callout', allocationKind: 'unallocated', jobId: null } as const;

async function shift(...parts: [string, 'work' | 'work on the job' | 'break' | 'callout'][]): Promise<void> {
  for (const [index, [time, kind]] of parts.entries())
    await clock(time, index ? 'switch' : 'start', kind === 'callout' ? CALLOUT : kind);
}

/** 08:00 work, 12:00 break, 13:00 work on the job, 14:00 end; the break was `activityKind`. */
async function inTheMiddle(activityKind: 'work' | 'callout' = 'work') {
  await shift(['08:00', 'work'], ['12:00', 'break'], ['13:00', 'work on the job']);
  await clock('14:00', 'end');
  return breakWas('15:00', 1, '12:00', activityKind);
}

const withTwoBreaks = async () => {
  await shift(
    ['08:00', 'work'],
    ['09:00', 'break'],
    ['09:30', 'work'],
    ['12:00', 'break'],
    ['12:30', 'work'],
  );
  await clock('14:00', 'end');
};

const cases: Record<string, () => Promise<unknown>> = {
  'in the middle': () => inTheMiddle(),
  'in the middle, as a call-out': () => inTheMiddle('callout'),
  'between two parts of the job': async () => {
    await shift(['08:00', 'work on the job'], ['12:00', 'break'], ['13:00', 'work on the job']);
    await clock('14:00', 'end');
    return breakWas('15:00', 1, '12:00', 'work');
  },
  'at the end': async () => {
    await shift(['08:00', 'work'], ['12:00', 'break']);
    await clock('13:00', 'end');
    return breakWas('15:00', 1, '12:00', 'work');
  },
  'at the start': async () => {
    await shift(['08:00', 'break'], ['09:00', 'work']);
    await clock('13:00', 'end');
    return breakWas('15:00', 0, '08:00', 'work');
  },
  'one of two': async () => {
    await withTwoBreaks();
    return breakWas('15:00', 1, '09:00', 'work');
  },
  'both of two': async () => {
    await withTwoBreaks();
    await breakWas('15:00', 1, '09:00', 'work');
    return breakWas('15:10', 3, '12:00', 'callout');
  },
  'over midnight': async () => {
    await shift(['20:00', 'work'], ['23:00', 'break'], ['25:00', 'work']);
    await clock('26:00', 'end');
    return breakWas('27:00', 1, '23:00', 'work');
  },
  'while it ran, then work': async () => {
    await shift(['08:00', 'work'], ['12:00', 'break']);
    const answer = await breakWas('12:20', 1, '12:00', 'work');
    await clock('13:00', 'switch', 'work on the job');
    await clock('14:00', 'end');
    return answer;
  },
  'while it ran, then the end': async () => {
    await shift(['08:00', 'work'], ['12:00', 'break']);
    const answer = await breakWas('12:20', 1, '12:00', 'work');
    await clock('13:00', 'end');
    return answer;
  },
  'while it ran, then a real break': async () => {
    await shift(['08:00', 'work'], ['12:00', 'break']);
    const answer = await breakWas('12:20', 1, '12:00', 'work');
    await clock('13:00', 'switch', 'break');
    await clock('13:30', 'switch', 'work');
    await clock('14:00', 'end');
    return answer;
  },
};

const listed = (entries: readonly TimeEntry[]) =>
  entries.map((entry) =>
    [
      wallTime(entry.timestamp),
      entry.entryType,
      entry.activityKind,
      ...(entry.jobId ? ['on the job'] : []),
    ].join(' '),
  );

/** The day's blocks as the calendar draws them, and the job's minutes on its card and in its billing. */
async function onOtherScreens(entries: TimeEntry[]) {
  as('admin');
  const read = await getTimeEntriesForJob(jobId);
  assert.ok(read.success, JSON.stringify(read));
  // As the billing step reads it: nothing of an activity that still runs.
  const running = new Set(
    rowsOf('time_segments').flatMap(({ id, ended_at }) => (ended_at === null ? [text(id)] : [])),
  );
  const billed = approvedTimeOfJob(jobId, read.entries, new Date(now()), running).map(
    ({ thousandths }) => thousandths * 0.06,
  );
  return {
    calendar: calculateCalendarWorkBlocks(entries).map(
      ({ start, end, segments }) =>
        `${wallTime(start)}–${end && wallTime(end)} ${segments.map(({ type }) => type).join(' ')}`,
    ),
    job: {
      card: sum(calculateWorkSessions(read.entries).map(({ durationMinutes }) => durationMinutes)),
      billing: Math.round(sum(billed)),
    },
  };
}

/** Files what the calendar sends for each of the day's blocks moved by a quarter of an hour. */
async function movedInTheCalendar() {
  startCase();
  await inTheMiddle();
  const answers: unknown[] = [];
  for (const { sourceEntries } of calculateCalendarWorkBlocks(await weekEntries())) {
    const updates = sourceEntries.map(({ id, timestamp }) => ({
      entryId: id,
      newTimestamp: new Date(Date.parse(timestamp) + 15 * 60_000).toISOString(),
    }));
    const people = [{ userId: workerId, employeeRecordId: workerRecordId }];
    const calendarAdjustment = calendarCorrectionBoundaries({ sourceEntries, updates }, people);
    assert.ok(calendarAdjustment);
    answers.push(await onTheWeb({ kind: 'edit', source: null, proposedFacts: [], calendarAdjustment }));
  }
  return answers;
}

/** Moves the start or end of a displayed activity to another time, as the Verlauf and its dialog send it. */
async function movedInTheHistory(from: string, edge: 'start' | 'end', to: string) {
  startCase();
  await inTheMiddle();
  const interval = pairActivityIntervals(await weekEntries()).find(
    ({ start }) => start && wallTime(start.timestamp) === from,
  );
  const entry = interval?.[edge];
  assert.ok(entry);
  // As the dialog names it (`recordedTypeOf`, lib/ui/time-correction-dialog-facts.test.ts).
  const [stored = entry] = entry.recorded ?? [];
  const answer = await onTheWeb({
    kind: 'edit',
    source: entryCorrectionTarget(entry),
    proposedFacts: [boundary(stored.entryType, to, { jobId: entry.jobId, activityKind: entry.activityKind })],
  });
  if (answer !== 'accepted') return answer;
  await approveLatest();
  return listed(await weekEntries());
}

/** What the server answers when a second correction gives the corrected hour a job. */
async function jobForCorrectedBreak() {
  startCase();
  await inTheMiddle();
  const entry = (await weekEntries()).find(({ correctionApplicationId }) => correctionApplicationId);
  return onTheWeb({
    kind: 'reallocate',
    source: entryCorrectionTarget(entry),
    proposedFacts: [boundary('clock_in', '12:00', { jobId })],
  });
}

/** What `prepare_time_period` would store now for the person and a month. */
async function month(start: string, end: string, endExclusive: string) {
  const { employeePayload } = await buildTimePeriodPreparation({
    admin: createSupabaseAdminClient(),
    context: { orgId: ORGANIZATION_A },
    bounds: { start, end, endExclusive },
    startInstant: getBerlinInstant(`${start}T00:00`),
    endInstant: getBerlinInstant(`${endExclusive}T00:00`),
  });
  const result = employeePayload.find((row) => row.employee_record_id === workerRecordId);
  assert.ok(result);
  return { before: Number(result.previous_balance_minutes), counted: Number(result.period_delta_minutes) };
}
const november = () => month('2026-11-01', '2026-11-30', '2026-12-01');
const december = () => month('2026-12-01', '2026-12-31', '2027-01-01');

/** The booking that `close_time_period` writes for November, or the one that takes it back. */
const book = (event_kind: 'period_close' | 'period_reopen_reversal', booked: number) =>
  rowsOf('time_account_events').push({
    id: newId(),
    organization_id: ORGANIZATION_A,
    employee_record_id: workerRecordId,
    effective_date: '2026-11-30',
    event_kind,
    minutes: booked,
  });

/** A month closed while the hour still counted as a break, then reopened for another correction. */
async function closedBefore() {
  startCase();
  await inTheMiddle();
  book('period_close', 300);
  const closed = await december();
  book('period_reopen_reversal', -300);
  const reopened = await november();
  const end = { entryType: 'clock_out', at: '14:00' } as const;
  const change = { kind: 'edit', proposedFacts: [boundary('clock_out', '14:30')] } as const;
  const answer = await correctListed('16:00', end, { ...change, proposedFacts: [...change.proposedFacts] });
  const corrected = await november();
  book('period_close', corrected.counted);
  return { answer, closed, reopened, corrected, closedAgain: await december() };
}

type Older = { type: TimeEntryType; status: TimeEntryStatus };

/** An entry of its own, as one from before live capture or one added by hand. */
const recordEntry = (time: string, { type, status }: Older) =>
  rowsOf('time_entries').push({
    id: newId(),
    user_id: workerId,
    organization_id: ORGANIZATION_A,
    entry_type: type,
    timestamp: at(time),
    is_manual: status !== 'approved',
    job_id: null,
    status,
    reviewed_by: null,
    reviewed_at: null,
    created_at: at(time),
    updated_at: at(time),
    operation_id: null,
  });

/**
 * The cases in which an entry that waits or was refused, beside or inside a break that became a
 * call-out, counts or shows otherwise than beside the same call-out captured live.
 */
async function undecidedEntries() {
  const captured = async () => {
    await shift(['08:00', 'work'], ['12:00', 'callout'], ['13:00', 'work on the job']);
    await clock('14:00', 'end');
  };
  const read = async (play: () => Promise<unknown>, time: string, entry: Older) => {
    startCase();
    await play();
    goTo('15:00');
    recordEntry(time, entry);
    const entries = await weekEntries();
    const { calendar } = await onOtherScreens(entries);
    // Two entries of one instant may stand in either order: a correction's are as old as its approval.
    return { ...(await minutes()), calendar, entries: listed(entries).sort() };
  };
  const different: string[] = [];
  const zeitkonto = new Set<string>();
  for (const time of ['11:45', '12:00', '12:30', '13:00'])
    for (const status of ['pending', 'rejected', 'pending_delete'] as const)
      for (const type of ['clock_in', 'clock_out', 'break_start', 'break_end'] as const) {
        const corrected = await read(() => inTheMiddle('callout'), time, { type, status });
        const live = await read(captured, time, { type, status });
        zeitkonto.add(JSON.stringify(corrected.zeitkonto));
        if (!isDeepStrictEqual(corrected, live)) different.push(`${time} ${status} ${type}`);
      }
  return { different, zeitkonto: [...zeitkonto] };
}

/** Two breaks with work between them, which a correction of its start leaves no minute; the later one became work. */
async function noWorkBetweenBreaks() {
  startCase();
  await shift(
    ['08:00', 'work'],
    ['12:00', 'break'],
    ['12:30', 'work'],
    ['13:00', 'break'],
    ['14:00', 'work'],
  );
  await clock('15:00', 'end');
  assert.equal(await breakWas('16:00', 3, '13:00', 'work'), 'approved');
  const source = { kind: 'canonical_segment' as const, id: text(rowsOf('time_segments')[2]?.id) };
  await correct('16:10', { kind: 'edit', source, proposedFacts: [boundary('break_end', '13:00')] });
  const entries = await weekEntries();
  const { calendar } = await onOtherScreens(entries);
  return { ...(await minutes()), calendar, entries: listed(entries) };
}

/**
 * The minutes of a day from before live capture, whose entries stand each for itself, and the same once its
 * break became another activity. A clock-in may follow the break end by some milliseconds, and the start of
 * the break may name a job.
 */
async function olderDay(
  activityKind: 'work' | 'callout',
  { clockInAfter, breakJob = null }: { clockInAfter?: number; breakJob?: string | null } = {},
) {
  startCase();
  recordEntry('08:00', { type: 'clock_in', status: 'approved' });
  recordEntry('12:00', { type: 'break_start', status: 'approved' });
  recordEntry('13:00', { type: 'break_end', status: 'approved' });
  recordEntry('14:00', { type: 'clock_out', status: 'approved' });
  if (clockInAfter !== undefined) {
    recordEntry('13:00', { type: 'clock_in', status: 'approved' });
    const clockIn = rowsOf('time_entries').at(-1);
    assert.ok(clockIn);
    clockIn.timestamp = new Date(Date.parse(at('13:00')) + clockInAfter).toISOString();
  }
  const [, breakStart] = rowsOf('time_entries');
  assert.ok(breakStart);
  breakStart.job_id = breakJob;
  goTo('15:00');
  const counted = async () => {
    const { week, zeitkonto, blockedBy } = await minutes();
    return { week, zeitkonto, blockedBy };
  };
  const recorded = await counted();
  await correct('15:00', {
    kind: 'reclassify',
    source: { kind: 'legacy_entry', id: text(breakStart.id) },
    proposedFacts: [boundary('break_start', '12:00', { activityKind })],
  });
  return { recorded, corrected: await counted() };
}

/** The job's minutes once an older break whose start names that job became a call-out. */
async function olderBreakOnAJob() {
  const day = await olderDay('callout', { breakJob: jobId });
  return { ...day, job: (await onOtherScreens(await weekEntries())).job };
}

/**
 * A break from 22:00 to 01:00 becomes work while it runs. Then the office moves a block of half an
 * hour, which stands later on the second day, into that time.
 */
async function blockMovedOntoIt() {
  startCase();
  await shift(['18:00', 'work'], ['22:00', 'break']);
  assert.equal(await breakWas('23:00', 1, '22:00', 'work'), 'approved');
  await clock('25:00', 'switch', 'work');
  await clock('28:00', 'end');
  recordEntry('30:00', { type: 'clock_in', status: 'approved' });
  recordEntry('30:30', { type: 'clock_out', status: 'approved' });
  goTo('32:00');
  const before = await minutes();
  const block = rowsOf('time_entries').map((row) => ({ id: text(row.id), version: text(row.updated_at) }));
  as('admin');
  const saved = await saveEntryBlock({
    organizationId: ORGANIZATION_A,
    userId: workerId,
    entries: block,
    changes: block.map(({ id }, index) => ({ id, timestamp: at(index ? '24:45' : '24:15') })),
    addedBreaks: [],
    removedIds: [],
  });
  return { answer: saved.success ? 'saved' : saved.error, before, after: await minutes() };
}

/** The office approves a break that waits inside the hour that is work now. */
async function realBreakInside() {
  startCase();
  await inTheMiddle();
  goTo('16:00');
  const before = await minutes();
  recordEntry('12:15', { type: 'break_start', status: 'pending' });
  recordEntry('12:30', { type: 'break_end', status: 'pending' });
  as('admin');
  const review = await reviewEntries(
    rowsOf('time_entries').map(({ id }) => text(id)),
    'approved',
  );
  return {
    approved: review.success || review.error,
    minutesStay: isDeepStrictEqual((await minutes()).zeitkonto, before.zeitkonto),
  };
}

/** The clock and the job's billing at 13:10, while the activity after a corrected running break runs. */
async function whileItRuns(next: 'work' | 'break' | null) {
  startCase();
  await shift(['08:00', 'work on the job'], ['12:00', 'break']);
  await breakWas('12:20', 1, '12:00', 'work');
  if (next) await clock('13:00', 'switch', next);
  goTo('13:10');
  const { job } = await onOtherScreens(await weekEntries());
  const { shows } = await readClock();
  await clock('14:00', 'end');
  const [clockOut] = clockOuts;
  assert.ok(clockOut);
  return {
    billing: job.billing,
    presence: shows.presence,
    clockOut: [clockOut.presence, clockOut.after],
    billingAfter: (await onOtherScreens(await weekEntries())).job.billing,
  };
}

/** What the history marks as waiting once the end of an older break that became work is to move. */
async function pendingEndOfOlderBreak() {
  await olderDay('work');
  as('employee');
  const answer = await onTheWeb({
    kind: 'edit',
    source: { kind: 'legacy_entry', id: text(rowsOf('time_entries')[2]?.id) },
    proposedFacts: [boundary('break_end', '13:15')],
  });
  assert.equal(answer, 'accepted');
  return (await weekEntries())
    .filter(({ pendingCorrectionRequestId }) => pendingCorrectionRequestId)
    .map(({ timestamp, entryType }) => `${wallTime(timestamp)} ${entryType}`);
}

const results: Record<string, unknown> = {};
for (const [name, play] of Object.entries(cases)) {
  startCase();
  const answer = await play();
  const entries = await weekEntries();
  results[name] = {
    answer,
    ...(await minutes()),
    ...(await onOtherScreens(entries)),
    entries: listed(entries),
  };
}
process.stdout.write(
  JSON.stringify({
    results,
    history: {
      'the end of the work before it': await movedInTheHistory('08:00', 'end', '12:15'),
      'its start': await movedInTheHistory('12:00', 'start', '12:15'),
      'its end': await movedInTheHistory('12:00', 'end', '12:45'),
      'the start of the work after it': await movedInTheHistory('13:00', 'start', '13:15'),
      'the end of the work after it': await movedInTheHistory('13:00', 'end', '14:15'),
    },
    calendar: await movedInTheCalendar(),
    jobForCorrectedBreak: await jobForCorrectedBreak(),
    closedBefore: await closedBefore(),
    olderDay: await olderDay('work'),
    undecided: await undecidedEntries(),
    noWorkBetweenBreaks: await noWorkBetweenBreaks(),
    blockMovedOntoIt: await blockMovedOntoIt(),
    realBreakInside: await realBreakInside(),
    whileItRuns: {
      'the corrected break': await whileItRuns(null),
      'work after it': await whileItRuns('work'),
      'a real break after it': await whileItRuns('break'),
    },
    olderClockIns: [
      await olderDay('callout', { clockInAfter: 0 }),
      await olderDay('callout', { clockInAfter: 1 }),
      await olderDay('callout', { clockInAfter: 59_999 }),
      await olderDay('callout', { clockInAfter: 60_000 }),
    ],
    olderBreakOnAJob: await olderBreakOnAJob(),
    pendingEndOfOlderBreak: await pendingEndOfOlderBreak(),
  }),
);
