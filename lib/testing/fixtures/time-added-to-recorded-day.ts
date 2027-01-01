// Time added to a day that already holds time (werk-flow/werkflow-planning#1156), in the world of
// running-time-correction-world.ts: a Zeitkorrektur, „Zeit nachtragen“, their approval and the calendar's
// deletion, through the real actions. Prints the answers and the minutes of every case as JSON.
import { insertManualTimeEntries } from './manual-entry-insert';
import assert from 'node:assert/strict';
import { setSystemTime } from 'bun:test';
import { formatBerlinLocalDate, formatBerlinLocalDateTime } from '@werkflow/domain/berlin';
import { calculateCalendarWorkBlocks } from '@/lib/time-tracking/calendar-blocks';
import { computeZeiterfassungLiveTotals } from '@/lib/time-tracking/live-totals';
import { memberLiveDay, memberStatusOf } from '@/lib/time-tracking/member-day';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';
import type { ManualEntryInput, TimeEntryType } from '@/lib/time-tracking/types';
import { entryCorrectionSource } from '@/lib/time-corrections/entry-source';
import { databaseSnapshot } from './workforce-boundary-support';
import { ORGANIZATION_A } from './action-boundary-world';
import { seenRows } from './in-memory-admin';
import { remove, save, work as enteredWork } from './entered-day-world';
import {
  adminId,
  adminRecordId,
  approveLatest,
  as,
  at,
  boundary,
  clock,
  endAt,
  goTo,
  minutes,
  newId,
  now,
  onThePhone,
  onTheWeb,
  readClock,
  rowsOf,
  startAt,
  startCase,
  text,
  weekEntries,
  workerId,
  workerRecordId,
  world,
  type Submission,
} from './running-time-correction-world';

const { addManualEntry } = await import('@/lib/time-tracking/entry-write-actions');
const { reviewEntries } = await import('@/lib/time-tracking/review-actions');

/** The table's defaults for what an insert leaves out. */
function storeDefaults(): void {
  for (const row of rowsOf('time_entries')) {
    row.operation_id ??= null;
    row.created_at ??= now();
    row.updated_at ??= now();
  }
}

/** What happens after the approval checked the days and before the database function saves it. */
let beforeReview: (() => Promise<void>) | null = null;
const correctionFunctions = world.rpc;
world.rpc = async (call) => {
  if (call.name === 'insert_manual_time_entries') return insertManualTimeEntries(world.tables, call.args);
  const named = call.args.p_versions;
  if (call.name !== 'review_seen_time_entries') return correctionFunctions(call);
  assert.ok(Array.isArray(named));
  const meanwhile = beforeReview;
  beforeReview = null;
  await meanwhile?.();
  for (const row of rowsOf('time_entries').filter(({ id }) => named.some((version) => version.id === id)))
    row.status = call.args.p_decision;
  return { data: named.length, error: null };
};

type Entry = readonly [TimeEntryType, string];
type EntryByHand = readonly [ManualEntryInput['entryType'], string];

/** Clock entries from before live capture; a time may carry a millisecond offset. */
function older(...entries: ReadonlyArray<readonly [TimeEntryType, string, number?]>): void {
  for (const [entry_type, time, offset = 0] of entries)
    rowsOf('time_entries').push({
      id: newId(),
      organization_id: ORGANIZATION_A,
      user_id: workerId,
      entry_type,
      timestamp: new Date(Date.parse(at(time)) + offset).toISOString(),
      is_manual: false,
      job_id: null,
      status: 'approved',
      operation_id: null,
      created_at: at('00:00'),
      updated_at: at('00:00'),
      reviewed_by: null,
      reviewed_at: null,
    });
}

const added = (...entries: Entry[]): Submission => ({
  kind: 'missed_clock',
  source: null,
  proposedFacts: entries.map(([entryType, time]) => boundary(entryType, time, { activityKind: 'work' })),
});
const work = (from: string, until: string): Submission => added(['clock_in', from], ['clock_out', until]);

/** Files a correction and, when it is accepted, approves it. */
async function file(time: string, submission: Submission, filing = onTheWeb): Promise<string> {
  goTo(time);
  as('employee');
  const answer = String(await filing(submission));
  return answer === 'accepted' ? approveLatest() : answer;
}

/** Corrects the one entry the week lists at that time. */
async function correctAt(
  time: string,
  [entryType, listedAt]: Entry,
  change: Pick<Submission, 'kind' | 'proposedFacts'>,
): Promise<string> {
  goTo(time);
  const entry = (await weekEntries()).find(
    (listed) =>
      listed.entryType === entryType &&
      Math.abs(Date.parse(listed.timestamp) - Date.parse(at(listedAt))) < 1000,
  );
  const source = entry && entryCorrectionSource(entry);
  assert.ok(source, `the week lists no ${entryType} at ${listedAt}`);
  return file(time, { ...change, source });
}
const removal = { kind: 'delete' as const, proposedFacts: [] };
const breakEndAt = (time: string) => ({
  kind: 'edit' as const,
  proposedFacts: [boundary('break_end', time)],
});

type ByHand = Awaited<ReturnType<typeof addManualEntry>>;

/** „Zeit nachtragen“ by the person at a time of the day. */
const byHand = (time: string, ...entries: EntryByHand[]): Promise<ByHand> =>
  byHandFor(workerId, 'employee', time, entries);
async function byHandFor(
  targetUserId: string,
  caller: 'employee' | 'admin',
  time: string,
  entries: EntryByHand[],
): Promise<ByHand> {
  goTo(time);
  as(caller);
  const result = await addManualEntry({
    organizationId: ORGANIZATION_A,
    targetUserId,
    entries: entries.map(([entryType, wallTime]) => ({ entryType, timestamp: at(wallTime) })),
  });
  storeDefaults();
  return result;
}

/** The approval of waiting entries that were stored before the action refused them. */
async function approveStored(time: string, ...entries: Entry[]): Promise<string> {
  goTo(time);
  const before = rowsOf('time_entries').length;
  older(...entries);
  const stored = rowsOf('time_entries').slice(before);
  for (const row of stored) Object.assign(row, { status: 'pending', is_manual: true });
  as('admin');
  const ids = stored.map(({ id }) => text(id));
  const approval = await reviewEntries(seenRows(rowsOf('time_entries'), ids), 'approved');
  if (approval.success) return 'approved';
  assert.ok((await reviewEntries(seenRows(rowsOf('time_entries'), ids), 'rejected')).success);
  return approval.error;
}

/** The answers to a pair by hand: when it is saved, and when one stored before is approved. */
const byHandAndStored = async (time: string, ...pair: EntryByHand[]): Promise<string[]> => [
  await decide(await byHand(time, ...pair), 'approved'),
  await approveStored(time, ...pair),
];

async function decide(filed: ByHand, decision: 'approved' | 'rejected'): Promise<string> {
  if (!filed.success) return filed.error;
  as('admin');
  const review = await reviewEntries(
    seenRows(
      rowsOf('time_entries'),
      filed.entries.map(({ id }) => id),
    ),
    decision,
  );
  return review.success ? decision : review.error;
}

/** The office deletes one block of the calendar's day. */
async function deleteBlock(index: number): Promise<string> {
  goTo('34:00');
  const block = calculateCalendarWorkBlocks(await weekEntries())[index];
  assert.ok(block);
  return remove(block.sourceEntries.map(({ id }) => id));
}

const shiftSince = async (start: string): Promise<void> => {
  await clock(start, 'start', 'work');
  await clock('08:00', 'switch', 'break');
  await clock('08:30', 'switch', 'work');
};
const FORGOTTEN = [
  ['clock_in', '06:00'],
  ['break_start', '08:00'],
  ['break_end', '08:30'],
] as const;
/** The day the older rule accepted: the work after the break has no end. */
const FAULTY = [...FORGOTTEN, ['clock_in', '11:00'], ['clock_out', '12:00']] as const;
const LIVE_DAY = async (): Promise<void> => {
  await shiftSince('06:00');
  await clock('15:00', 'end');
};
/** What the former clock wrote when work resumed on another job. */
const formerPair = (): void => older(...FORGOTTEN, ['clock_in', '08:30', 1], ['clock_out', '10:00']);

async function activityBesideManualShift(activity: 'work' | 'break'): Promise<void> {
  const saved = await byHandFor(workerId, 'admin', '07:00', [
    ['clock_in', '12:30'],
    ['clock_out', '16:00'],
  ]);
  assert.ok(saved.success);
  await clock('08:00', 'start', 'work');
  if (activity === 'break') await clock('12:00', 'switch', 'break');
}

async function memberToday() {
  return memberStatusOf(
    await weekEntries(),
    getDefaultTimeTrackingSettings(ORGANIZATION_A),
    formatBerlinLocalDate(now()),
  );
}

async function liveDayAfterManualShift(expectedStart?: string) {
  goTo('16:10');
  const member = await memberToday();
  const { state, shows } = await readClock();
  assert.equal(member.clockInTime, expectedStart ?? state.clockInTime, 'the member’s shift start');
  const nowMs = Date.parse(now());
  const live = memberLiveDay(member, undefined, nowMs).breakdown;
  const clockDay = computeZeiterfassungLiveTotals(state, shows.presence, undefined, nowMs).breakdown;
  assert.deepEqual(live, clockDay, 'the member’s live day must match the clock');
  return {
    presence: state.todayMinutes,
    break: state.trackedBreakMinutes,
    status: member.status,
    since: member.statusStartedAt && formatBerlinLocalDateTime(member.statusStartedAt).slice(11, 16),
    liveWork: live.workMinutes,
    liveBreak: live.breakMinutes,
  };
}

async function closedBreakMinutes() {
  return {
    memberBreak: (await memberToday()).trackedBreakMinutes,
    clockBreak: (await readClock()).state.trackedBreakMinutes,
  };
}

type Case = () => Promise<unknown>;
const cases: Record<string, Case> = {
  'added inside running work after a break': async () => {
    await shiftSince('06:00');
    const answer = await file('13:00', work('11:00', '12:00'));
    await clock('15:00', 'end');
    return answer;
  },
  'added inside a running break': async () => {
    await clock('06:00', 'start', 'work');
    await clock('08:00', 'switch', 'break');
    const answer = await file('13:00', work('11:00', '12:00'));
    await clock('15:00', 'end');
    return answer;
  },
  'added inside a clocked break': async () => {
    await LIVE_DAY();
    return file('16:00', work('08:05', '08:25'));
  },
  'added inside the break of an older day': async () => {
    older(...FORGOTTEN, ['clock_out', '10:00']);
    return file('34:00', work('08:05', '08:25'));
  },
  'a start alone on a past day': async () => {
    older(['clock_in', '06:00'], ['clock_out', '10:00']);
    return file('34:00', added(['clock_in', '11:00']));
  },
  'added after a forgotten end of an older day': async () => {
    older(...FORGOTTEN);
    return file('34:00', work('11:00', '12:00'));
  },
  'the forgotten end added': async () => {
    older(...FORGOTTEN);
    return file('34:00', added(['clock_out', '10:00']));
  },
  'by hand inside running work': async () => {
    await shiftSince('06:00');
    const answer = await decide(
      await byHand('13:00', ['clock_in', '11:00'], ['clock_out', '12:00']),
      'approved',
    );
    await clock('15:00', 'end');
    return answer;
  },
  'by hand inside ended work': async () => {
    await LIVE_DAY();
    return decide(await byHand('16:00', ['clock_in', '11:00'], ['clock_out', '12:00']), 'approved');
  },
  'by hand inside ended work, by the office': async () => {
    await LIVE_DAY();
    const pair: EntryByHand[] = [
      ['clock_in', '11:00'],
      ['clock_out', '12:00'],
    ];
    return decide(await byHandFor(workerId.toUpperCase(), 'admin', '16:00', pair), 'approved');
  },
  'by hand inside a clocked break': async () => {
    await LIVE_DAY();
    return decide(await byHand('16:00', ['clock_in', '08:05'], ['clock_out', '08:25']), 'approved');
  },
  'by hand, a clock-out alone inside running work': async () => {
    await clock('06:00', 'start', 'work');
    const answer = await decide(await byHand('13:00', ['clock_out', '11:00']), 'approved');
    await clock('15:00', 'end');
    return answer;
  },
  'a stored break inside clocked work': async () => {
    await clock('06:00', 'start', 'work');
    await clock('15:00', 'end');
    return approveStored('16:00', ['break_start', '10:00'], ['break_end', '10:30']);
  },
  'a stored break inside running work': async () => {
    await clock('06:00', 'start', 'work');
    const answer = await approveStored('13:00', ['break_start', '10:00'], ['break_end', '10:30']);
    await clock('15:00', 'end');
    return answer;
  },
  'a stored end of a running break': async () => {
    await clock('06:00', 'start', 'work');
    await clock('08:00', 'switch', 'break');
    const answer = await approveStored('13:00', ['break_end', '08:30']);
    await clock('15:00', 'end');
    return answer;
  },
  'a stored break inside older work': async () => {
    older(['clock_in', '06:00'], ['clock_out', '15:00']);
    return approveStored('16:00', ['break_start', '10:00'], ['break_end', '10:30']);
  },
  'by hand from midnight, after an evening clocked until midnight': async () => {
    await clock('20:00', 'start', 'work');
    await clock('24:00', 'end');
    return decide(await byHand('27:00', ['clock_in', '24:00'], ['clock_out', '26:00']), 'approved');
  },
  'by hand from midnight, after an evening entered until midnight': async () => {
    older(['clock_in', '20:00'], ['clock_out', '24:00']);
    return decide(await byHand('27:00', ['clock_in', '24:00'], ['clock_out', '26:00']), 'approved');
  },
  'by hand from midnight, after an evening corrected until midnight': async () => {
    await clock('20:00', 'start', 'work');
    await clock('23:00', 'end');
    return [
      await correctAt('24:10', ['clock_out', '23:00'], endAt('24:00')),
      await decide(await byHand('27:00', ['clock_in', '24:00'], ['clock_out', '26:00']), 'approved'),
    ];
  },
  'by hand after midnight, inside a shift that runs over it and after its end': async () => {
    const pair: EntryByHand[] = [
      ['clock_in', '25:00'],
      ['clock_out', '25:30'],
    ];
    await clock('22:00', 'start', 'work');
    const running = await byHandAndStored('25:45', ...pair);
    await clock('26:00', 'end');
    return [...running, ...(await byHandAndStored('27:00', ...pair))];
  },
  'an admin enters afternoon work before a break that stays open': async () => {
    await activityBesideManualShift('break');
    return liveDayAfterManualShift(at('08:00'));
  },
  'a manual shift ends while the worker is still working': async () => {
    await activityBesideManualShift('work');
    return liveDayAfterManualShift(at('08:00'));
  },
  'the worker resumes after the manual shift ends': async () => {
    await activityBesideManualShift('break');
    await clock('16:05', 'switch', 'work');
    return liveDayAfterManualShift(at('08:00'));
  },
  'the worker starts a break after the manual shift ends': async () => {
    await activityBesideManualShift('work');
    await clock('16:05', 'switch', 'break');
    // Both displays lose the earlier start on this switch (werk-flow/werkflow-planning#1421).
    return liveDayAfterManualShift();
  },
  'a normal clock-out ends the member’s live day': async () => {
    await LIVE_DAY();
    return (await memberToday()).status;
  },
  'a break ends at its own clock-out despite the manual shift starting inside it': async () => {
    await activityBesideManualShift('break');
    await clock('15:00', 'end');
    return closedBreakMinutes();
  },
  'a break ends when work resumes despite the manual shift starting inside it': async () => {
    await activityBesideManualShift('break');
    await clock('15:00', 'switch', 'work');
    await clock('15:30', 'end');
    return closedBreakMinutes();
  },
  'the office adds a shift after work that followed an unpaired break': async () => {
    older(['clock_in', '08:00'], ['break_start', '12:00'], ['clock_in', '12:30'], ['clock_out', '16:00']);
    const saved = await byHandFor(workerId, 'admin', '19:00', [
      ['clock_in', '17:00'],
      ['clock_out', '18:00'],
    ]);
    return saved.success ? 'accepted' : saved.error;
  },
  'by hand beside clocked work': async () => {
    await LIVE_DAY();
    return decide(await byHand('18:00', ['clock_in', '16:00'], ['clock_out', '17:00']), 'approved');
  },
  'by hand, where the office gave the work to a colleague: the person, then the colleague': async () => {
    await clock('06:00', 'start', 'work');
    await clock('15:00', 'end');
    as('admin');
    const theirs = { employeeRecordId: adminRecordId };
    const given = await onTheWeb({
      kind: 'reassign',
      source: { kind: 'canonical_segment', id: text(rowsOf('time_segments')[0]?.id) },
      proposedFacts: [boundary('clock_in', '06:00', theirs), boundary('clock_out', '15:00', theirs)],
    });
    assert.equal(given, 'accepted');
    assert.equal(await approveLatest(), 'approved');
    const pair: EntryByHand[] = [
      ['clock_in', '08:00'],
      ['clock_out', '10:00'],
    ];
    const own = await decide(await byHand('16:00', ...pair), 'approved');
    return [own, await decide(await byHandFor(adminId, 'admin', '16:00', pair), 'approved')];
  },
  'by hand, filed before this rule, over clocked work': async () => {
    await LIVE_DAY();
    older(['clock_in', '11:00'], ['clock_out', '12:00']);
    const rows = rowsOf('time_entries');
    for (const row of rows) Object.assign(row, { status: 'pending', is_manual: true });
    goTo('16:00');
    as('admin');
    const ids = rows.map(({ id }) => text(id));
    const approval = await reviewEntries(seenRows(rowsOf('time_entries'), ids), 'approved');
    assert.ok(!approval.success);
    const rejection = await reviewEntries(seenRows(rowsOf('time_entries'), ids), 'rejected');
    return [approval.error, rejection.success ? 'rejected' : rejection.error];
  },
  'by hand, over work clocked between the check and the approval': async () => {
    const filed = await byHand('12:00', ['clock_in', '09:00'], ['clock_out', '10:00']);
    beforeReview = async () => {
      await clock('09:30', 'start', 'work');
      await clock('11:00', 'end');
    };
    return decide(filed, 'approved');
  },
  'a clock-out by hand rejected after later time was approved': async () => {
    older(...FORGOTTEN);
    const end = await byHand('13:00', ['clock_out', '10:00']);
    const later = await byHand('13:05', ['clock_in', '11:00'], ['clock_out', '12:00']);
    return [await decide(later, 'approved'), await decide(end, 'rejected')];
  },
  'the same without a break': async () => {
    older(['clock_in', '06:00']);
    const end = await byHand('13:00', ['clock_out', '10:00']);
    const later = await byHand('13:05', ['clock_in', '11:00'], ['clock_out', '12:00']);
    return [await decide(later, 'approved'), await decide(end, 'rejected')];
  },
  'the resumed block deleted in the calendar': async () => {
    older(
      ...FORGOTTEN,
      ['clock_in', '08:30', 1],
      ['clock_out', '10:00'],
      ['clock_in', '11:00'],
      ['clock_out', '12:00'],
    );
    return deleteBlock(1);
  },
  'an older start left open the day before': async () => {
    older(['clock_in', '06:00'], ['clock_in', '30:00'], ['clock_out', '31:00']);
  },
  'a faulty day': async () => older(...FAULTY),
  'a faulty day, its later work ends later': async () => {
    older(...FAULTY);
    return correctAt('34:00', ['clock_out', '12:00'], endAt('12:30'));
  },
  'a faulty day, its start earlier': async () => {
    older(...FAULTY);
    return correctAt('34:00', ['clock_in', '06:00'], startAt('05:30'));
  },
  'a faulty day, other time added': async () => {
    older(...FAULTY);
    return file('34:00', work('13:00', '14:00'));
  },
  'a faulty day, time added before its later work: the fault moves': async () => {
    older(...FAULTY);
    return file('34:00', work('09:00', '10:00'));
  },
  'a faulty day, its later work deleted, then its end added': async () => {
    older(...FAULTY);
    return [
      await correctAt('34:00', ['clock_in', '11:00'], removal),
      await correctAt('34:10', ['clock_out', '12:00'], endAt('10:00')),
    ];
  },
  'the pair of the former clock': async () => formerPair(),
  'the pair of the former clock, its break end alone': async () => {
    formerPair();
    return correctAt('34:00', ['break_end', '08:30'], breakEndAt('08:15'));
  },
  'the pair of the former clock, its second start deleted first': async () => {
    formerPair();
    return [
      await correctAt('34:00', ['clock_in', '08:30'], removal),
      await correctAt('34:10', ['break_end', '08:30'], breakEndAt('08:45')),
    ];
  },
  'work added at an older break end': async () => {
    older(...FORGOTTEN);
    return file('34:00', work('08:30', '10:00'));
  },
  'work added at an older break end, and deleted again': async () => {
    older(...FORGOTTEN);
    return [
      await file('34:00', work('08:30', '10:00')),
      await correctAt('34:10', ['clock_in', '08:30'], removal),
    ];
  },
  'work added at an older break end, and the break end moved the long way': async () => {
    older(...FORGOTTEN);
    return [
      await file('34:00', work('08:30', '10:00')),
      await correctAt('34:10', ['break_end', '08:30'], breakEndAt('08:45')),
      await correctAt('34:20', ['clock_in', '08:30'], removal),
      await correctAt('34:30', ['break_end', '08:30'], breakEndAt('08:45')),
      await file('34:40', work('08:45', '10:00')),
    ];
  },
};

/** Every order in which the missing ends of a day can be added. */
const orders = (ends: readonly string[]): string[][] =>
  ends.length === 0
    ? [[]]
    : ends.flatMap((end) => orders(ends.filter((other) => other !== end)).map((rest) => [end, ...rest]));
/** A day with that many ends missing after a break, each stretch 60 minutes of work, 30 of break, then open. */
function dayWithMissingEnds(count: number): string[] {
  const hours = Array.from({ length: count }, (_, index) => 4 + index * 4);
  const clockTime = (hour: number, minute = '00') => `${String(hour).padStart(2, '0')}:${minute}`;
  for (const hour of hours)
    older(
      ['clock_in', clockTime(hour)],
      ['break_start', clockTime(hour + 1)],
      ['break_end', clockTime(hour + 1, '30')],
    );
  older(['clock_in', clockTime(4 + count * 4)], ['clock_out', clockTime(5 + count * 4)]);
  return hours.map((hour) => clockTime(hour + 2));
}

const results: Record<string, unknown> = {};
async function play(name: string, run: Case): Promise<void> {
  startCase();
  const answer = (await run()) ?? null;
  const { week, zeitkonto, blockedBy } = await minutes();
  // The former clock wrote a second start one millisecond late, which no screen shows.
  for (const counted of [week, zeitkonto]) counted.work = Math.round(counted.work);
  results[name] = { answer, week, zeitkonto, blockedBy };
}
for (const [name, run] of Object.entries(cases)) await play(name, run);

const repairs: Record<string, unknown> = {};
for (const count of [1, 2, 3]) {
  startCase();
  for (const order of orders(dayWithMissingEnds(count))) {
    startCase();
    dayWithMissingEnds(count);
    const steps = [];
    for (const end of order) {
      const answer = await file('34:00', added(['clock_out', end]));
      const { week, zeitkonto, blockedBy } = await minutes();
      steps.push([answer, week.work, zeitkonto.work, blockedBy.join()]);
    }
    repairs[order.join(' ')] = steps;
  }
}

/** Time ahead: `filed` at 13:00, and a request stored before the rule approved at 13:00 and at 18:00. */
const ahead: Record<string, unknown> = {};
for (const [name, submission] of Object.entries({
  'later that day': work('16:00', '17:00'),
  'five minutes ahead': work('12:00', '13:05'),
  'more than five minutes ahead': work('12:00', '13:06'),
})) {
  startCase();
  goTo('13:00');
  as('employee');
  const web = await onTheWeb(submission);
  startCase();
  goTo('13:00');
  const phone = await onThePhone(submission);
  startCase();
  goTo('18:00');
  as('employee');
  assert.equal(await onTheWeb(submission), 'accepted');
  goTo('13:00');
  const early = await approveLatest();
  goTo('18:00');
  ahead[name] = { web, phone, early, later: early === 'approved' ? early : await approveLatest() };
}
startCase();
await shiftSince('06:00');
ahead['beside running work, within the tolerance'] = await file('13:00', work('13:02', '13:04'));
startCase();
older(['clock_in', '08:00'], ['clock_out', '17:00']);
ahead['a kept end that is still to come'] = await correctAt('13:00', ['clock_in', '08:00'], startAt('07:30'));

// A refused time changes neither the entries nor their history and files no request.
const age: Record<string, unknown> = {};
const in1926 = (timestamp: string) => timestamp.replace('2026', '1926');
const old = (time: string) => in1926(at(time));
const manualStart = async (timestamp: string) => {
  as('admin');
  const result = await addManualEntry({
    organizationId: ORGANIZATION_A,
    targetUserId: workerId,
    entries: [{ entryType: 'clock_in', timestamp }],
  });
  return result.success ? 'saved' : result.error;
};
const changesTo = ([start, end]: [string, string], when: typeof at) => [
  { id: start, timestamp: when('08:00') },
  { id: end, timestamp: when('12:00') },
];
function oldBlock(): [string, string] {
  const ids = enteredWork('08:00', '12:00');
  for (const row of rowsOf('time_entries')) row.timestamp = in1926(text(row.timestamp));
  return ids;
}
const oldWork = work('08:00', '12:00').proposedFacts.map((fact) => ({
  ...fact,
  timestamp: in1926(fact.timestamp),
}));
async function checkAge(name: string, attempt: () => Promise<unknown>) {
  const before = databaseSnapshot(world);
  age[name] = [await attempt(), databaseSnapshot(world) === before];
  startCase();
}
goTo('18:00');
startCase();
await checkAge('manual start', () => manualStart(old('08:00')));
await checkAge('short year', () => manualStart('0202-11-04T08:00:00Z'));
await checkAge('one millisecond before Berlin midnight', () => manualStart('2016-11-04T00:59:59.999+02:00'));
const block = enteredWork('08:00', '12:00');
await checkAge('moving a block', () => save(block, { changes: changesTo(block, old) }));
const recorded = oldBlock();
await checkAge('new break in old work', () =>
  save(recorded, { addedBreaks: [{ start: old('09:00'), end: old('09:30') }] }),
);
as('employee');
await checkAge('added time', () => onTheWeb({ kind: 'add', source: null, proposedFacts: oldWork }));
await checkAge('missed clock on the phone', () =>
  onThePhone({ kind: 'missed_clock', source: null, proposedFacts: oldWork }),
);
const [oldStart] = oldBlock();
await checkAge('edited time', () =>
  onTheWeb({
    kind: 'edit',
    source: { kind: 'legacy_entry', id: oldStart },
    proposedFacts: [boundary('clock_in', '07:00', { timestamp: old('07:00') })],
  }),
);
const [from, to] = enteredWork('08:00', '12:00');
await checkAge('calendar move', () =>
  onTheWeb({
    kind: 'edit',
    source: null,
    proposedFacts: [],
    calendarAdjustment: oldWork.map((fact, index) => ({
      source: { kind: 'legacy_entry', id: index === 0 ? from : to, version: at('00:00') },
      employeeRecordId: workerRecordId,
      entryType: fact.entryType,
      originalTimestamp: at(index === 0 ? '08:00' : '12:00'),
      timestamp: fact.timestamp,
    })),
  }),
);
age['Berlin midnight'] = await manualStart('2016-11-03T23:00:00Z');
startCase();
setSystemTime(new Date('2028-02-29T12:00:00Z'));
age['leap day clamps to February 28'] = await manualStart('2018-02-28T00:00:00+01:00');
goTo('18:00');
startCase();
const ids = oldBlock();
age['move forward'] = await save(ids, { changes: changesTo(ids, at) });
startCase();
const unchanged = oldBlock();
age['keep old block start with another offset'] = await save(unchanged, {
  changes: [{ id: unchanged[0], timestamp: '1926-11-04T08:00:00+01:00' }],
});
startCase();
age['delete old block'] = await remove(oldBlock());
startCase();
const [kept] = oldBlock();
as('employee');
age['keep old instant with another offset'] = await onTheWeb({
  kind: 'edit',
  source: { kind: 'legacy_entry', id: kept },
  proposedFacts: [boundary('clock_in', '08:00', { timestamp: '1926-11-04T08:00:00+01:00' })],
});

process.stdout.write(JSON.stringify({ results, repairs, ahead, age }));
