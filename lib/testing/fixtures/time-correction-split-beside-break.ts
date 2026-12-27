// A split of live-recorded work beside a break (werk-flow/werkflow-planning#1175), filed as the history's
// dialog files it, in the world of `running-time-correction-world.ts`. Prints as JSON for each shift what
// the split changes on the screens and in the Zeitkonto, what the request shows while it waits, and what
// each half then gives another job; and further corrections of a split shift.
import assert from 'node:assert/strict';
import { formatBerlinLocalDateTime } from '@werkflow/domain/berlin';
import { calendarCorrectionBoundaries } from '@/lib/time-corrections/calendar-draft';
import {
  canChooseEntryCorrectionKind,
  entryCorrectionSource,
  entryCorrectionTarget,
  entrySplitIntervals,
  recordedTypeOf,
} from '@/lib/time-corrections/entry-source';
import { calculateCalendarWorkBlocks } from '@/lib/time-tracking/calendar-blocks';
import { ORGANIZATION_A } from './action-boundary-world';
import {
  adminRecordId,
  approveLatest,
  approveRequest,
  approveTogether,
  as,
  at,
  boundary,
  clock,
  correctListed,
  endAt,
  factsOf,
  fileRequest,
  goTo,
  jobId,
  jobMinutes,
  minutes,
  onThePhone,
  onTheWeb,
  otherJobId,
  recordEntry,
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

const { getProvisionalTimeSummary } = await import('@/lib/time-corrections/read-actions');

const wallTime = (value: string) => {
  const wall = formatBerlinLocalDateTime(value);
  return `${wall.startsWith('2026-11-04') ? '' : '+'}${wall.slice(11, 16)}`;
};

/** Every minute that a split must leave as it is. */
const counted = async () => ({
  ...(await minutes()),
  job: await jobMinutes(jobId),
  otherJob: await jobMinutes(otherJobId),
});

const blocks = async () =>
  calculateCalendarWorkBlocks(await weekEntries()).map(
    ({ start, end }) => `${wallTime(start)}–${end && wallTime(end)}`,
  );

type Activity = Parameters<typeof clock>[2];
const WORK = 'work on the job' as const;

async function shift(end: string | null, ...parts: [string, Activity][]): Promise<void> {
  for (const [index, [time, kind]] of parts.entries()) await clock(time, index ? 'switch' : 'start', kind);
  if (end) await clock(end, 'end');
}

/** 08:00 work, break 12:00–12:30, work, break 14:00–14:30, work until 16:00. */
const dayWithTwoBreaks = () =>
  shift('16:00', ['08:00', WORK], ['12:00', 'break'], ['12:30', WORK], ['14:00', 'break'], ['14:30', WORK]);
const nightWithBreak = (from: string, until: string) =>
  shift('30:00', ['20:00', WORK], [from, 'break'], [until, WORK]);

const segment = (index: number) => ({
  kind: 'canonical_segment' as const,
  id: text(rowsOf('time_segments')[index]?.id),
});

/** Files as the worker; the office approves an accepted request at once. */
async function decide(submission: Submission): Promise<string> {
  as('employee');
  const answer = String(await onTheWeb(submission));
  return answer === 'accepted' ? approveLatest() : answer;
}

const correctBreak =
  (kind: 'edit' | 'reclassify', change: Submission['proposedFacts'][number]) => async () => {
    await dayWithTwoBreaks();
    goTo('17:00');
    assert.equal(await decide({ kind, source: segment(1), proposedFacts: [change] }), 'approved');
  };

/** The work before the job's morning is a colleague's, whose end was then corrected into that morning. */
async function partOfAColleague() {
  await shift('16:00', ['06:00', 'work'], ['08:00', WORK], ['12:00', 'break'], ['12:30', WORK]);
  goTo('17:00');
  const theirs = { employeeRecordId: adminRecordId };
  const proposedFacts = [boundary('clock_in', '06:00', theirs), boundary('clock_out', '08:00', theirs)];
  as('admin');
  assert.equal(await onTheWeb({ kind: 'reassign', source: segment(0), proposedFacts }), 'accepted');
  assert.equal(await approveLatest(), 'approved');
  const given = rowsOf('time_correction_applications').at(-1);
  assert.ok(given);
  const before = given.applied_snapshot;
  const [start, end] = factsOf(before);
  const filed = fileRequest({
    p_subject_employee_record_id: adminRecordId,
    p_kind: 'edit',
    p_before_snapshot: before,
    p_proposed_snapshot: { schemaVersion: 1, facts: [start, { ...end, timestamp: at('10:00') }] },
    p_source_fingerprint: 'later',
    p_sources: [{ kind: 'correction_application', id: given.id, version: given.source_fingerprint }],
  });
  approveRequest({ p_request_id: filed.requestId });
}

const range = { from: at('-24:00'), to: at('72:00') };

/** The row the history shows where an activity starts, and the source its dialog names. */
async function rowAt(time: string) {
  const entries = await weekEntries();
  const entry = entries.find(
    ({ entryType, timestamp }) =>
      (entryType === 'clock_in' || entryType === 'break_end') &&
      Date.parse(timestamp) === Date.parse(at(time)),
  );
  const source = entry && entryCorrectionTarget(entry);
  assert.ok(entry && source, `the history shows no activity at ${time}`);
  return { entries, entry, source };
}

type Split = readonly [from: string, at: string, to: string];

/** What the dialog sends for a split of the activity shown at `from`. */
async function splitOf([from, middle, to]: Split): Promise<Submission> {
  const { entry, source } = await rowAt(from);
  const activity = { jobId: entry.jobId, activityKind: 'work' as const };
  const pieces = [
    ['clock_in', from],
    ['clock_out', middle],
    ['clock_in', middle],
    ['clock_out', to],
  ] as const;
  return {
    kind: 'split',
    source,
    proposedFacts: pieces.map(([type, time]) => boundary(type, time, activity)),
  };
}

async function offersSplit(from: string): Promise<boolean> {
  const { entries, entry } = await rowAt(from);
  const interval = entrySplitIntervals(entries, range).get(entry.id) ?? null;
  return canChooseEntryCorrectionKind(entry, interval, true, 'split', { entries, range });
}

/** What the dialog sends to give the activity shown at `from` the other job. */
async function otherJobFrom(from: string): Promise<Submission> {
  const { entry, source } = await rowAt(from);
  return {
    kind: 'reallocate',
    source,
    proposedFacts: [boundary(recordedTypeOf(entry), from, { jobId: otherJobId, activityKind: 'work' })],
  };
}

/** „Vorgemerkte Zeit“ while the newest request waits. */
async function pendingMinutes() {
  as('employee');
  const summary = await getProvisionalTimeSummary({ organizationId: ORGANIZATION_A, userId: workerId });
  assert.ok(summary.success);
  return summary.proposedMinutes - summary.beforeMinutes;
}

const storedTimes = () =>
  factsOf(rowsOf('time_correction_request_revisions').at(-1)?.proposed_snapshot).map(
    ({ timestamp, entryType }) => `${wallTime(text(timestamp))} ${String(entryType)}`,
  );

const cases: Record<string, readonly [play: () => Promise<void>, split: Split]> = {
  'before a break': [dayWithTwoBreaks, ['08:00', '10:00', '12:00']],
  'between two breaks': [dayWithTwoBreaks, ['12:30', '13:00', '14:00']],
  'after the last break': [dayWithTwoBreaks, ['14:30', '15:00', '16:00']],
  'after a switch, before a break': [
    () => shift('16:00', ['08:00', 'work'], ['10:00', WORK], ['12:00', 'break'], ['12:30', 'work']),
    ['10:00', '11:00', '12:00'],
  ],
  'after a break, before a switch': [
    () => shift('16:00', ['08:00', 'work'], ['10:00', 'break'], ['11:00', WORK], ['14:00', 'work']),
    ['11:00', '12:00', '14:00'],
  ],
  'before a break that became work': [
    correctBreak('reclassify', boundary('break_start', '12:00', { activityKind: 'work' })),
    ['08:00', '10:00', '12:00'],
  ],
  'after a break that became work': [
    correctBreak('reclassify', boundary('break_start', '12:00', { activityKind: 'work' })),
    ['12:30', '13:00', '14:00'],
  ],
  'before a break that now starts later': [
    correctBreak('edit', boundary('break_start', '12:15')),
    ['08:00', '12:10', '12:15'],
  ],
  'before a break that now starts earlier': [
    correctBreak('edit', boundary('break_start', '11:30')),
    ['08:00', '10:00', '11:30'],
  ],
  'with an end of its own, before a shift that starts with a break': [
    async () => {
      await shift('07:00', ['06:00', WORK]);
      await shift('12:00', ['08:00', 'break'], ['09:00', WORK]);
    },
    ['06:00', '06:30', '07:00'],
  ],
  'over a refused entry, before a break': [
    async () => {
      await dayWithTwoBreaks();
      recordEntry('09:00', { type: 'clock_in', status: 'rejected' });
      recordEntry('11:00', { type: 'clock_out', status: 'rejected' });
    },
    ['08:00', '10:00', '12:00'],
  ],
  'beside the time of a colleague, before a break': [partOfAColleague, ['08:00', '11:00', '12:00']],
  'over midnight to a break, on the first day': [
    () => nightWithBreak('26:00', '27:00'),
    ['20:00', '22:00', '26:00'],
  ],
  'over midnight to a break, on the second day': [
    () => nightWithBreak('26:00', '27:00'),
    ['20:00', '25:00', '26:00'],
  ],
  'from a break over midnight': [() => nightWithBreak('21:00', '22:00'), ['22:00', '23:00', '30:00']],
  'before a break over midnight': [() => nightWithBreak('23:30', '24:30'), ['20:00', '22:00', '23:30']],
};

/** One split, and each of its halves given the other job, every time on a day of its own. */
async function played([play, split]: (typeof cases)[string]) {
  const splitShift = async () => {
    startCase();
    await play();
    goTo('31:00');
    const [before, blocksBefore, offered] = [await counted(), await blocks(), await offersSplit(split[0])];
    as('employee');
    const answer = await onTheWeb(await splitOf(split));
    assert.equal(answer, 'accepted');
    const filed = { stored: storedTimes(), pendingDifference: await pendingMinutes() };
    assert.equal(await approveLatest(), 'approved');
    return { before, blocksBefore, offered, filed };
  };
  const { before, blocksBefore, offered, filed } = await splitShift();
  const after = await counted();
  const blocksAfter = await blocks();
  const halves: unknown[] = [];
  for (const from of split.slice(0, 2)) {
    await splitShift();
    assert.equal(await decide(await otherJobFrom(from)), 'approved');
    const { job, otherJob, ...day } = await counted();
    const { job: jobBefore, otherJob: otherJobBefore, ...dayBefore } = before;
    assert.equal(otherJobBefore.card, 0);
    halves.push({
      from,
      otherJob,
      left: { card: jobBefore.card - job.card, billing: jobBefore.billing - job.billing },
      day,
      dayBefore,
    });
  }
  return { offered, ...filed, before, after, halves, newBlocks: blocksAfter.length - blocksBefore.length };
}

/** A shift that still runs: the day counts the same after the clock-out as without the split. */
async function whileTheShiftRuns() {
  const day = async (splits: readonly Split[], ...rest: [string, Activity][]) => {
    startCase();
    await shift(null, ['08:00', WORK], ['12:00', 'break'], ...rest);
    goTo('13:20');
    for (const split of splits) assert.equal(await decide(await splitOf(split)), 'approved');
    await clock('16:00', 'end');
    return counted();
  };
  const morning: Split = ['08:00', '10:00', '12:00'];
  return {
    'while the break runs': [await day([]), await day([morning])],
    'while later work runs': [await day([], ['12:30', WORK]), await day([morning], ['12:30', WORK])],
  };
}

/** The morning split twice, so that three jobs can share it; the middle part gets the other job. */
async function threeParts() {
  startCase();
  await dayWithTwoBreaks();
  goTo('18:00');
  const before = await counted();
  assert.equal(await decide(await splitOf(['08:00', '10:00', '12:00'])), 'approved');
  const offered = await offersSplit('10:00');
  assert.equal(await decide(await splitOf(['10:00', '11:00', '12:00'])), 'approved');
  const after = await counted();
  assert.equal(await decide(await otherJobFrom('10:00')), 'approved');
  const { otherJob, week, zeitkonto } = await counted();
  return { offered, before, after, otherJob, week, zeitkonto };
}

/** Corrections of the break after a split of the work before it. */
async function breakAfterSplit() {
  const answers: Record<string, unknown> = {};
  for (const [name, kind, change] of [
    ['starts later', 'edit', boundary('break_start', '12:15')],
    ['starts before the split time', 'edit', boundary('break_start', '09:30')],
    ['was work', 'reclassify', boundary('break_start', '12:00', { activityKind: 'work' })],
  ] as const) {
    startCase();
    await dayWithTwoBreaks();
    goTo('18:00');
    assert.equal(await decide(await splitOf(['08:00', '10:00', '12:00'])), 'approved');
    const answer = await decide({ kind, source: segment(1), proposedFacts: [change] });
    answers[name] = [answer, (await counted()).zeitkonto.work];
  }
  return answers;
}

/** The break moves before the split time while the split waits: what its approval answers and stores. */
async function breakMovedWhileSplitWaits() {
  startCase();
  await dayWithTwoBreaks();
  goTo('18:00');
  const split = await splitOf(['08:00', '10:00', '12:00']);
  as('employee');
  assert.equal(await onTheWeb(split), 'accepted');
  const change = boundary('break_start', '09:30');
  assert.equal(await onTheWeb({ kind: 'edit', source: segment(1), proposedFacts: [change] }), 'accepted');
  const requests = rowsOf('time_correction_requests');
  const applications = rowsOf('time_correction_applications');
  assert.equal(await approveLatest(), 'approved');
  const [before, stored] = [await counted(), structuredClone(applications)];
  // `approveLatest` decides on the last one, now the split.
  requests.reverse();
  const answer = await approveLatest();
  return {
    answer,
    storesNothing: Bun.deepEquals(applications, stored) && Bun.deepEquals(await counted(), before),
    status: requests.at(-1)?.status,
    work: before.zeitkonto.work,
  };
}

const OTHER_WORK = { kind: 'work', allocationKind: 'job', jobId: otherJobId } as const;

/**
 * One correction of the whole shift in which the named times move, sent by a calendar that does not show a
 * waiting split yet.
 */
async function movedShift(times: Record<string, string>): Promise<Submission> {
  const sourceEntries = (await weekEntries()).map((row) => ({
    ...row,
    pendingCorrectionRequestId: undefined,
  }));
  const updates = sourceEntries.flatMap(({ id, timestamp }) =>
    Object.entries(times)
      .filter(([time]) => Date.parse(at(time)) === Date.parse(timestamp))
      .map(([, moved]) => ({ entryId: id, newTimestamp: at(moved) })),
  );
  const people = [{ userId: workerId, employeeRecordId: workerRecordId }];
  const calendarAdjustment = calendarCorrectionBoundaries({ sourceEntries, updates }, people);
  assert.ok(calendarAdjustment);
  return { kind: 'edit', source: null, proposedFacts: [], calendarAdjustment };
}
const movedBreak = (from: string, until: string) => movedShift({ '12:00': from, '12:30': until });

type Change = () => Promise<Submission>;

/**
 * The morning on one job splits at 10:00, and the break after it moves with the start of the other job's
 * work: what the last decision answers in each order, with the minutes of both jobs then.
 */
async function splitAndMovedBreak([from, until]: readonly [string, string], ...later: [string, Activity][]) {
  const split: Change = () => splitOf(['08:00', '10:00', '12:00']);
  const inOne: Change = () => movedBreak(from, until);
  const edit =
    (index: number, type: 'break_start' | 'break_end', time: string): Change =>
    async () => ({ kind: 'edit', source: segment(index), proposedFacts: [boundary(type, time)] });
  const [start, end] = [edit(1, 'break_start', from), edit(2, 'break_end', until)];
  const file = async (change: Change) => {
    const submission = await change();
    as('employee');
    assert.equal(await onTheWeb(submission), 'accepted');
  };
  const answerOf = async (waiting: Change[], first: Change[], last: () => Promise<string>) => {
    startCase();
    await shift('16:00', ['08:00', WORK], ['12:00', 'break'], ['12:30', OTHER_WORK], ...later);
    goTo('18:00');
    for (const change of waiting) await file(change);
    for (const change of first) assert.equal(await decide(await change()), 'approved');
    // `approveLatest` decides on the last one.
    const requests = rowsOf('time_correction_requests');
    requests.push(...requests.splice(0, waiting.length));
    const applications = rowsOf('time_correction_applications');
    const [before, stored] = [await counted(), structuredClone(applications)];
    const answer = await last();
    const after = await counted();
    if (answer !== 'approved') assert.deepEqual([applications, after], [stored, before], 'it stores nothing');
    return { answer, job: after.job, otherJob: after.otherJob };
  };
  return {
    'the split waits': await answerOf([split], [start, end], approveLatest),
    'the split waits with the break end': await answerOf([split], [start], async () => {
      await file(end);
      return approveTogether();
    }),
    'the split counts': await answerOf([], [split], async () => decide(await start())),
    'the split waits, one correction': await answerOf([split], [inOne], approveLatest),
    'the split waits with one correction': await answerOf([split, inOne], [], approveTogether),
    'the split counts, one correction': await answerOf([], [split], async () => decide(await inOne())),
  };
}

/** Splits that leave a piece no job would count, and the first ones that do not. */
async function shortPieces() {
  const answers: Record<string, unknown> = {};
  for (const [name, end, middle] of [
    ['45 seconds on both sides', '08:01:45', '08:01'],
    ['45 seconds, then hours', '12:00', '08:01'],
    ['hours, then 45 seconds', '11:59:45', '11:59'],
    ['a minute and 45 seconds, then hours', '12:00', '08:02'],
  ] as const) {
    startCase();
    await shift('16:00', ['08:00:15', WORK], [end, 'break'], ['12:30', OTHER_WORK]);
    goTo('18:00');
    const offered = await offersSplit('08:00:15');
    const before = (await counted()).job;
    const answer = await decide(await splitOf(['08:00:15', middle, end]));
    assert.deepEqual((await counted()).job, before);
    answers[name] = [offered, answer];
  }
  return answers;
}

/** A split and a break that then starts less than a minute after it, or before it, decided in each order. */
async function breakWithinAMinute() {
  const answers: Record<string, unknown> = {};
  for (const [name, middle, start, file] of [
    ['45 seconds after the split time', '10:00', '10:00:45', onTheWeb],
    ['45 seconds after a split time from the phone', '09:59:15', '10:00', onThePhone],
    ['a minute after the split time', '10:00', '10:01', onTheWeb],
  ] as const) {
    const split = () => splitOf(['08:00', middle, '12:00']);
    const moved = { kind: 'edit' as const, proposedFacts: [boundary('break_start', start)] };
    const day = async () => {
      startCase();
      await dayWithTwoBreaks();
      goTo('18:00');
    };
    const wait = async () => {
      as('employee');
      assert.equal(await file(await split()), 'accepted');
    };
    await day();
    await wait();
    assert.equal(await decide({ ...moved, source: segment(1) }), 'approved');
    // `approveLatest` decides on the last one, now the split.
    rowsOf('time_correction_requests').reverse();
    const afterTheBreak = await approveLatest();
    await day();
    await wait();
    as('employee');
    assert.equal(await onTheWeb({ ...moved, source: segment(1) }), 'accepted');
    const inOneBatch = await approveTogether();
    await day();
    assert.equal(await decide(await split()), 'approved');
    const beforeTheBreak = await decide({ ...moved, source: segment(1) });
    answers[name] = [afterTheBreak, inOneBatch, beforeTheBreak];
  }
  return answers;
}

/** A split into 45 seconds and hours that an older build filed, which took any time inside the shift. */
async function shortSplitOfAnOlderBuild() {
  const file = async (middle: string) => {
    startCase();
    await shift('12:00', ['08:00:15', WORK]);
    goTo('18:00');
    as('employee');
    assert.equal(await onTheWeb(await splitOf(['08:00:15', '10:00', '12:00'])), 'accepted');
    const revision = rowsOf('time_correction_request_revisions').at(-1);
    for (const fact of factsOf(revision?.proposed_snapshot))
      if (fact.timestamp === at('10:00')) fact.timestamp = at(middle);
  };
  await file('08:01');
  const before = await counted();
  const answer = await approveLatest();
  assert.deepEqual(await counted(), before, 'it changes no minute');
  // One that such a build also approved keeps its day open to other corrections.
  await file('08:01');
  approveRequest({ p_request_id: rowsOf('time_correction_requests').at(-1)?.id });
  const later = [
    await correctListed(
      '18:00',
      { entryType: 'clock_in', at: '08:01' },
      { kind: 'reallocate', proposedFacts: [boundary('clock_in', '08:01', { jobId: otherJobId })] },
    ),
    await correctListed(
      '18:00',
      { entryType: 'clock_out', at: '12:00' },
      { kind: 'edit', proposedFacts: [boundary('clock_out', '12:30')] },
    ),
  ];
  return { answer, later };
}

/** Calendar corrections of a shift whose person tapped through another job for 30 seconds: no split. */
async function movedDayWithShortSwitch() {
  const move = async (correction: Change) => {
    startCase();
    await shift(
      '16:00',
      ['08:00', WORK],
      ['09:00', OTHER_WORK],
      ['09:00:30', WORK],
      ['12:00', 'break'],
      ['12:30', WORK],
    );
    goTo('18:00');
    return decide(await correction());
  };
  const earlier = {
    '08:00': '07:30',
    '09:00': '08:30',
    '09:00:30': '08:30:30',
    '12:00': '11:30',
    '12:30': '12:00',
    '16:00': '15:30',
  };
  return [await move(() => movedBreak('11:00', '11:30')), await move(() => movedShift(earlier))];
}

/** For each activity of a shift with splits: whether its dialog offers „Pause“, and what the server answers. */
async function madeBreaks() {
  const choices: Record<string, unknown> = {};
  for (const from of ['08:00', '10:00', '12:30', '13:00', '14:30']) {
    startCase();
    await dayWithTwoBreaks();
    goTo('18:00');
    for (const split of [['08:00', '10:00', '12:00'] as const, ['12:30', '13:00', '14:00'] as const])
      assert.equal(await decide(await splitOf(split)), 'approved');
    const { entries, entry, source } = await rowAt(from);
    const interval = entrySplitIntervals(entries, range).get(entry.id);
    const proposedFacts = [boundary(recordedTypeOf(entry), from, { activityKind: 'break' })];
    choices[from] = [!interval?.besideBreak, await decide({ kind: 'reclassify', source, proposedFacts })];
  }
  return choices;
}

/** Work before a break that a correction made a break: a split of it, with its dialog's offer. */
async function splitOfCorrectedBreak() {
  startCase();
  await dayWithTwoBreaks();
  goTo('18:00');
  const proposedFacts = [boundary('clock_in', '08:00', { activityKind: 'break' })];
  assert.equal(await decide({ kind: 'reclassify', source: segment(0), proposedFacts }), 'approved');
  return [await offersSplit('08:00'), await decide(await splitOf(['08:00', '10:00', '12:00']))];
}

/** A split and a new job for the whole morning, both sent from one reading of the history. */
async function twoCorrectionsOfOneMorning() {
  const answers: Record<string, unknown> = {};
  for (const first of ['split', 'job'] as const) {
    startCase();
    await dayWithTwoBreaks();
    goTo('18:00');
    const split = await splitOf(['08:00', '10:00', '12:00']);
    const job = await otherJobFrom('08:00');
    const [one, other] = first === 'split' ? [split, job] : [job, split];
    as('employee');
    assert.equal(await onTheWeb(one), 'accepted');
    const whileItWaits = await onTheWeb(other);
    // Two can wait at once when one names other sources too, as a block moved in the calendar does.
    const requests = rowsOf('time_correction_requests');
    const [firstRequest] = requests;
    assert.ok(firstRequest);
    firstRequest.source_scope_key = 'the calendar names more sources';
    assert.equal(await onTheWeb(other), 'accepted');
    // `approveLatest` decides on the last one.
    requests.reverse();
    assert.equal(await approveLatest(), 'approved');
    requests.reverse();
    const after = { ...(await counted()), blockedBy: [] };
    const secondApproval = await approveLatest();
    as('employee');
    answers[first] = {
      whileItWaits,
      secondApproval,
      afterTheApproval: await onTheWeb(other),
      minutesStay: Bun.deepEquals({ ...(await counted()), blockedBy: [] }, after),
      otherJob: after.otherJob,
    };
  }
  return answers;
}

async function withoutBreak(first: 'split' | 'edit' | 'overlap') {
  startCase();
  if (first === 'overlap') await shift('07:30', ['06:00', WORK]);
  await shift('16:00', ['08:00', WORK]);
  goTo('17:00');
  const { entry, source } = await rowAt('08:00');
  const phoneSource = entryCorrectionSource(entry);
  assert.ok(phoneSource);
  if (first !== 'overlap') {
    const answer =
      first === 'split'
        ? await decide(await splitOf(['08:00', '12:00', '16:00']))
        : await correctListed('17:00', { entryType: 'clock_out', at: '16:00' }, endAt('15:45'));
    assert.equal(answer, 'approved');
  }
  const before = await counted();
  const edit = startAt(first === 'overlap' ? '07:00' : '08:15');
  as('employee');
  const web = await onTheWeb({ ...edit, source });
  const phone = await onThePhone({ ...edit, source: phoneSource });
  const requests = rowsOf('time_correction_requests').length;
  const minutesStay = Bun.deepEquals(await counted(), before);
  const fresh =
    first === 'split' ? await decide({ ...edit, source: (await rowAt('08:00')).source }) : undefined;
  return { web, phone, requests, minutesStay, fresh };
}

async function newTimes(file: typeof onTheWeb) {
  const send = async (endId: string) => {
    startCase();
    goTo('17:00');
    as('employee');
    const proposedFacts = [
      boundary('clock_in', '08:00', { factId: 'start' }),
      boundary('clock_out', '16:00', { factId: endId }),
    ];
    const answer = await file({ kind: 'add', source: null, proposedFacts });
    return { answer, requests: rowsOf('time_correction_requests').length };
  };
  return { repeated: await send('start'), distinct: await send('end') };
}

/** What stays refused: a time outside the activity, other bounds, the break itself and time that runs. */
async function refusals() {
  const answers: Record<string, unknown> = {};
  const refused = async (name: string, submission: () => Promise<Submission>, file = onTheWeb) => {
    as('employee');
    answers[name] = await file(await submission());
  };
  startCase();
  await dayWithTwoBreaks();
  goTo('18:00');
  await refused('a time in the break', () => splitOf(['08:00', '12:10', '12:00']));
  await refused('an end after the break', () => splitOf(['08:00', '13:00', '14:00']));
  await refused('an earlier end', () => splitOf(['08:00', '10:00', '11:00']));
  await refused('the break itself', async () => ({
    ...(await splitOf(['08:00', '12:10', '12:30'])),
    source: segment(1),
  }));
  await refused('a deletion of one half', async () => {
    assert.equal(await decide(await splitOf(['08:00', '10:00', '12:00'])), 'approved');
    as('employee');
    return { kind: 'delete', source: (await rowAt('10:00')).source, proposedFacts: [] };
  });
  await refused('a deletion of the half after a break', async () => {
    assert.equal(await decide(await splitOf(['14:30', '15:00', '16:00'])), 'approved');
    as('employee');
    return { kind: 'delete', source: (await rowAt('14:30')).source, proposedFacts: [] };
  });
  startCase();
  await shift(null, ['08:00', WORK], ['12:00', 'break'], ['12:30', WORK]);
  goTo('13:20');
  await refused('work that runs', () => splitOf(['12:30', '13:00', '13:20']));
  return answers;
}

/** The phone files the same split, and a day that cannot be read is no day without a break. */
async function otherWays() {
  startCase();
  await dayWithTwoBreaks();
  goTo('18:00');
  const split = await splitOf(['08:00', '10:00', '12:00']);
  const { rpc } = world;
  world.rpc = (call) =>
    call.name === 'read_time_correction_applications'
      ? { data: null, error: { message: 'unavailable' } }
      : rpc(call);
  as('employee');
  const unread = await onTheWeb(split);
  world.rpc = rpc;
  const phone = await onThePhone(split);
  return { unread, phone, stored: storedTimes() };
}

const results: Record<string, unknown> = {};
for (const [name, play] of Object.entries(cases)) results[name] = await played(play);
process.stdout.write(
  JSON.stringify({
    results,
    running: await whileTheShiftRuns(),
    threeParts: await threeParts(),
    breakAfterSplit: await breakAfterSplit(),
    breakMovedWhileSplitWaits: await breakMovedWhileSplitWaits(),
    movedBreak: {
      'before the split time': await splitAndMovedBreak(['09:00', '09:30']),
      'up to the split time': await splitAndMovedBreak(['09:00', '10:00']),
      'over the split time': await splitAndMovedBreak(['09:30', '10:30']),
      'from the split time': await splitAndMovedBreak(['10:00', '10:30']),
      'before the split time, with a second break': await splitAndMovedBreak(
        ['09:00', '09:30'],
        ['14:00', 'break'],
        ['14:30', OTHER_WORK],
      ),
      'after the split time': await splitAndMovedBreak(['10:30', '11:00']),
    },
    shortPieces: await shortPieces(),
    breakWithinAMinute: await breakWithinAMinute(),
    shortSplitOfAnOlderBuild: await shortSplitOfAnOlderBuild(),
    movedDayWithShortSwitch: await movedDayWithShortSwitch(),
    madeBreaks: await madeBreaks(),
    splitOfCorrectedBreak: await splitOfCorrectedBreak(),
    twoCorrections: await twoCorrectionsOfOneMorning(),
    withoutBreak: {
      split: await withoutBreak('split'),
      edit: await withoutBreak('edit'),
      overlap: await withoutBreak('overlap'),
    },
    newTimes: { web: await newTimes(onTheWeb), phone: await newTimes(onThePhone) },
    refusals: await refusals(),
    otherWays: await otherWays(),
  }),
);
