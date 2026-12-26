// A split of live-recorded work beside a break (werk-flow/werkflow-planning#1175), filed as the history's
// dialog files it, in the world of `running-time-correction-world.ts`. Prints as JSON for each shift what
// the split changes on the screens and in the Zeitkonto, what the request shows while it waits, and what
// each half then gives another job; and further corrections of a split shift.
import assert from 'node:assert/strict';
import { formatBerlinLocalDateTime } from '@werkflow/domain/berlin';
import {
  canChooseEntryCorrectionKind,
  entryCorrectionTarget,
  entrySplitIntervals,
  recordedTypeOf,
} from '@/lib/time-corrections/entry-source';
import { summarizePendingCorrections } from '@/lib/time-corrections/provisional-summary';
import type { TimeCorrectionSnapshot } from '@/lib/time-corrections/types';
import { calculateCalendarWorkBlocks } from '@/lib/time-tracking/calendar-blocks';
import { calculateWorkSessions } from '@/lib/time-tracking/work-sessions';
import {
  adminRecordId,
  approveLatest,
  approveRequest,
  as,
  at,
  boundary,
  clock,
  factsOf,
  fileRequest,
  goTo,
  jobId,
  minutes,
  now,
  onThePhone,
  onTheWeb,
  otherJobId,
  recordEntry,
  rowsOf,
  startCase,
  text,
  weekEntries,
  workerId,
  world,
  type Submission,
} from './running-time-correction-world';

const { getTimeEntriesForJob } = await import('@/lib/time-tracking/entry-read-actions');
const { approvedTimeOfJob } = await import('@/lib/orders/billing-time');

const wallTime = (value: string) => {
  const wall = formatBerlinLocalDateTime(value);
  return `${wall.startsWith('2026-11-04') ? '' : '+'}${wall.slice(11, 16)}`;
};
const total = (values: ReadonlyArray<number | null>) =>
  values.reduce<number>((sum, value) => sum + (value ?? 0), 0);

/** A job's minutes on its card and in its billing proposal. */
async function jobMinutes(id: string) {
  as('admin');
  const read = await getTimeEntriesForJob(id);
  assert.ok(read.success, JSON.stringify(read));
  const billed = approvedTimeOfJob(id, read.entries, new Date(now()));
  return {
    card: total(calculateWorkSessions(read.entries).map(({ durationMinutes }) => durationMinutes)),
    billing: Math.round(total(billed.map(({ thousandths }) => thousandths * 0.06))),
  };
}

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

const isSnapshot = (value: unknown): value is TimeCorrectionSnapshot => factsOf(value).length > 0;

/** „Vorgemerkte Zeit“ of the newest request while it waits. */
function pendingMinutes() {
  const revision = rowsOf('time_correction_request_revisions').at(-1);
  const [beforeSnapshot, proposedSnapshot] = [revision?.before_snapshot, revision?.proposed_snapshot];
  assert.ok(isSnapshot(beforeSnapshot) && isSnapshot(proposedSnapshot));
  const createdAt = now();
  const { beforeMinutes, proposedMinutes } = summarizePendingCorrections(
    [
      {
        kind: 'split',
        revision: {
          revision: 1,
          reason: '',
          beforeSnapshot,
          proposedSnapshot,
          createdBy: workerId,
          createdAt,
        },
      },
    ],
    workerId,
  );
  return proposedMinutes - beforeMinutes;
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
    const filed = { stored: storedTimes(), pendingDifference: pendingMinutes() };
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
    twoCorrections: await twoCorrectionsOfOneMorning(),
    refusals: await refusals(),
    otherWays: await otherWays(),
  }),
);
