// The running clock after a Zeitkorrektur changed its activity or job
// (werk-flow/werkflow-planning#1240), in the world of `running-time-correction-world.ts`. For each case
// it prints as JSON what the clock shows and offers, today's live minutes just before and right after a
// clock-out at that moment, and what week and Zeitkonto count once the next clock action was taken.
import assert from 'node:assert/strict';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import { applyTransitionEcho } from '@werkflow/domain/clock-echo';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { formatBerlinLocalDateTime } from '@werkflow/domain/berlin';
import { liveMinutes } from '@werkflow/domain/live-minutes';
import { deriveClockActions, describeActivity } from '@/lib/time-tracking/clock-actions';
import { todayRunningSince } from '@/lib/time-tracking/helpers';
import { computeZeiterfassungLiveTotals } from '@/lib/time-tracking/live-totals';
import { calendarCorrectionBoundaries } from '@/lib/time-corrections/calendar-draft';
import { ORGANIZATION_A } from './action-boundary-world';
import { enter } from './entered-day-world';
import {
  at,
  startAt,
  boundary,
  clock,
  correct,
  correctListed,
  correctRunning,
  goTo,
  jobId,
  minutes,
  now,
  onTheWeb,
  otherJobId,
  readClock,
  rowsOf,
  rules,
  runningSource,
  startCase,
  unassign,
  weekEntries,
  workerId,
  workerRecordId,
  world,
  type Submission,
} from './running-time-correction-world';

/** Today's minutes as the Zeiterfassung and the worker's start page show them now. */
function shownMinutes(state: LiveClockState) {
  const at = Date.parse(now());
  const since = state.isClockedIn ? todayRunningSince(state.statusStartedAt, at) : null;
  const totals = computeZeiterfassungLiveTotals(
    state,
    liveMinutes(state.todayMinutes, since, at),
    undefined,
    at,
  );
  return {
    work: totals.breakdown.workMinutes,
    break: totals.breakdown.breakMinutes,
    callout: totals.liveCalloutMinutes,
  };
}

/** What the clock shows and offers at a time of the day, and the minutes a clock-out would leave. */
async function look(time: string) {
  goTo(time);
  const { state } = await readClock();
  const ended = applyTransitionEcho(
    state,
    null,
    { outcome: 'ended', sessionId: null, segmentId: null, version: null, recoveryReason: null },
    new Date(now()),
  );
  const shown = shownMinutes(state);
  assert.deepEqual(shownMinutes(ended), shown, 'the clock-out changes no minute in its first frame');
  const seen = {
    names: state.currentActivity && describeActivity(state.currentActivity, state.activeJobInfo),
    ...(state.breakStartTime === null
      ? {}
      : { breakSince: formatBerlinLocalDateTime(state.breakStartTime).slice(11, 16) }),
    offers: deriveClockActions(state)
      .filter(({ kind }) => kind === 'transition' || kind === 'picker')
      .map(({ label }) => label),
    shown,
  };
  return { state, seen };
}

const activities = async () =>
  (await weekEntries())
    .filter(({ entryType }) => entryType !== 'clock_out')
    .map(({ timestamp, activityKind, jobId: job }) =>
      [
        formatBerlinLocalDateTime(timestamp).slice(11, 16),
        activityKind,
        ...(job === jobId ? ['Heizung'] : job === otherJobId ? ['Bad'] : []),
      ].join(' '),
    );

type Change = Pick<Submission, 'kind' | 'proposedFacts'>;
const toKind = (from: string, activityKind: 'break' | 'callout' | 'work'): Change => ({
  kind: 'reclassify',
  proposedFacts: [boundary('clock_in', from, { activityKind })],
});
const toJob = (from: string, job: string | null): Change => ({
  kind: 'reallocate',
  proposedFacts: [boundary('clock_in', from, { jobId: job })],
});
const correctIt = (time: string, change: Change) => correct(time, { ...change, source: runningSource() });

const WORK: TimeActivitySelection = { kind: 'work', allocationKind: 'unallocated', jobId: null };
const HEATING: TimeActivitySelection = { kind: 'work', allocationKind: 'job', jobId };
const DRIVE: TimeActivitySelection = {
  kind: 'travel',
  allocationKind: 'unallocated',
  jobId: null,
  travelRoute: 'company_to_site',
  travelRole: 'driver',
};

/** Work since 08:00 and on the job since 12:00. */
async function onTheJob(): Promise<void> {
  await clock('08:00', 'start', 'work');
  await clock('12:00', 'switch', 'work on the job');
}

type Case = {
  play: () => Promise<void>;
  /** The switch at 13:00, by the first button of the clock unless named; null for a clock-out then. */
  next?: TimeActivitySelection | null;
};
const cases: Record<string, Case> = {
  'a job that was a break, and on with the first button': {
    play: async () => {
      await onTheJob();
      await correctIt('12:20', toKind('12:00', 'break'));
    },
  },
  'a job that was a break, and back to that job': {
    play: async () => {
      await onTheJob();
      await correctIt('12:20', toKind('12:00', 'break'));
    },
    next: HEATING,
  },
  'a job that was a break, and the end': {
    play: async () => {
      await onTheJob();
      await correctIt('12:20', toKind('12:00', 'break'));
    },
    next: null,
  },
  'a whole shift that was a break': {
    play: async () => {
      await clock('12:00', 'start', 'work on the job');
      await correctIt('12:20', toKind('12:00', 'break'));
    },
  },
  'work without a job, and back to that job': {
    play: async () => {
      await onTheJob();
      await correctIt('12:20', toJob('12:00', null));
    },
    next: HEATING,
  },
  'work on another job': {
    play: async () => {
      await onTheJob();
      await correctIt('12:20', toJob('12:00', otherJobId));
    },
    next: WORK,
  },
  'a break after work on another job': {
    play: async () => {
      await clock('08:00', 'start', 'work on the job');
      await correctIt('08:20', toJob('08:00', otherJobId));
      await clock('12:00', 'switch', 'break');
    },
  },
  'work that was a call-out': {
    play: async () => {
      await onTheJob();
      await correctIt('12:20', toKind('12:00', 'callout'));
    },
    next: HEATING,
  },
  'a job that was a break, which then began later': {
    play: async () => {
      await onTheJob();
      await correctIt('12:20', toKind('12:00', 'break'));
      const listed = { entryType: 'clock_in', at: '12:00' } as const;
      const later: Change = { kind: 'edit', proposedFacts: [boundary('clock_in', '12:10')] };
      assert.equal(await correctListed('12:40', listed, later), 'approved');
    },
    next: HEATING,
  },
  'a drive that began later': {
    play: async () => {
      await clock('08:00', 'start', 'work');
      await clock('12:00', 'switch', DRIVE);
      await correctRunning('12:20', { entryType: 'clock_in', to: '12:10' });
    },
    next: WORK,
  },
  'a break after a job that was a break': {
    play: async () => {
      await onTheJob();
      await correctIt('12:20', toKind('12:00', 'break'));
      await clock('12:30', 'switch', 'break');
    },
  },
};

const { readOwnClock } = await import('@/lib/time-tracking/own-clock-read');

async function legacyClock() {
  goTo('13:00');
  const { state, shows } = await readClock();
  const person = { orgId: ORGANIZATION_A, userId: workerId };
  const phone = await readOwnClock({ ...person, role: 'employee', isManagerOrAbove: false });
  assert.ok(phone.success);
  const times = ['status', 'captureModel', 'clockInTime', 'statusStartedAt', 'todayMinutes'] as const;
  for (const field of [...times, 'currentActivity', 'resumeActivity'] as const)
    assert.deepEqual(phone.clock[field], state[field], field);
  assert.equal(state.legacyOpen, state.captureModel === 'legacy');
  assert.equal(state.dayBreakPolicy === null, state.isClockedIn);
  return { state, shows };
}

const legacy: Record<string, unknown> = {};
for (const name of ['later start', 'call-out', 'job before a break', 'added end']) {
  startCase();
  const source = { kind: 'legacy_entry', id: enter('clock_in', '08:00') } as const;
  if (name === 'later start') await correct('12:10', { ...startAt('08:30'), source });
  if (name === 'job before a break') {
    enter('break_start', '12:00');
    await correct('12:10', { ...toJob('08:00', otherJobId), source });
  }
  if (name === 'call-out') {
    await correct('12:10', {
      kind: 'reclassify',
      source: { ...source, id: enter('break_start', '12:00') },
      proposedFacts: [boundary('break_start', '12:00', { activityKind: 'callout' })],
    });
    const listed = { entryType: 'clock_in', at: '12:00' } as const;
    const edit: Change = { kind: 'edit', proposedFacts: [boundary('break_start', '11:30')] };
    assert.equal(await correctListed('12:20', listed, edit), 'approved');
  }
  if (name === 'added end')
    await correct('12:10', {
      kind: 'missed_clock',
      source: null,
      proposedFacts: [boundary('clock_out', '09:30', { activityKind: 'work' })],
    });
  const { state, shows } = await legacyClock();
  assert.equal(state.captureModel, 'legacy');
  const shown = shownMinutes(state);
  const shift = state.clockInTime && formatBerlinLocalDateTime(state.clockInTime).slice(11, 16);
  const activity = state.currentActivity?.kind;
  const resume = state.resumeActivity?.kind;
  legacy[name] = { ...shows, shift, activity, resume, job: state.resumeJobInfo?.title, shown };
  if (name === 'added end') assert.equal(state.status, 'clocked_out');
  else {
    enter('clock_out', '13:00');
    const after = await legacyClock();
    assert.equal(after.state.status, 'clocked_out');
    assert.deepEqual(shownMinutes(after.state), shown, name);
  }
}

const results: Record<string, unknown> = {};
for (const [name, { play, next }] of Object.entries(cases)) {
  startCase();
  await play();
  const { state, seen } = await look('13:00');
  const first = deriveClockActions(state)[0];
  const choice = next === undefined ? (first?.kind === 'transition' ? first.selection : null) : next;
  if (choice) await clock('13:00', 'switch', choice);
  await clock(choice ? '14:00' : '13:00', 'end');
  const { week, zeitkonto } = await minutes();
  assert.deepEqual(zeitkonto, week, 'the Zeitkonto counts as the week');
  results[name] = { ...seen, week, activities: await activities(), segments: rowsOf('time_segments').length };
}

// The break began before midnight and after a job of that evening.
startCase();
await clock('20:00', 'start', 'work on the job');
await clock('22:00', 'switch', 'break');
const { seen: afterMidnight } = await look('25:00');
// A day later the read holds the break alone.
const { seen: aDayLater } = await look('49:00');

// The evening's work moved to another job, before the break or during it: midnight changes no offer.
const eveningCorrected: Record<string, unknown> = {};
for (const approved of ['before the break', 'during the break']) {
  startCase();
  await clock('20:00', 'start', 'work on the job');
  if (approved === 'before the break') await correctIt('20:20', toJob('20:00', otherJobId));
  await clock('22:00', 'switch', 'break');
  if (approved === 'during the break')
    assert.equal(
      await correctListed('22:30', { entryType: 'clock_in', at: '20:00' }, toJob('20:00', otherJobId)),
      'approved',
    );
  const [before, after, later] = [await look('23:59'), await look('24:01'), await look('49:00')];
  eveningCorrected[approved] = { before: before.seen, after: after.seen, aDayLater: later.seen };
}

// Driver before midnight, passenger after it, both in one correction, and then work that was a break: the
// clock goes on with the drive as passenger.
startCase();
await clock('22:00', 'start', DRIVE);
await clock('24:10', 'switch', { ...DRIVE, travelRole: 'passenger' });
await clock('24:50', 'switch', 'work on the job');
const driverUntilMidnight: Change = { kind: 'edit', proposedFacts: [boundary('clock_out', '24:00')] };
assert.equal(
  await correctListed('25:00', { entryType: 'clock_out', at: '24:10' }, driverUntilMidnight),
  'approved',
);
const drives = (await weekEntries()).filter(({ activityKind }) => activityKind === 'travel');
const passengerFrom = drives.find(({ timestamp }) => Date.parse(timestamp) === Date.parse(at('24:10')));
assert.ok(passengerFrom);
const moved = calendarCorrectionBoundaries(
  { sourceEntries: drives, updates: [{ entryId: passengerFrom.id, newTimestamp: at('24:00') }] },
  [{ userId: workerId, employeeRecordId: workerRecordId }],
);
assert.ok(moved);
await correct('25:00', { kind: 'edit', source: null, proposedFacts: [], calendarAdjustment: moved });
await correctIt('25:00', toKind('24:50', 'break'));
const { state: afterTheDrives } = await look('25:10');
const drivesOverMidnight = afterTheDrives.resumeActivity;

// Every correction of live time keeps the details that the clock names. An edit that names a boundary the
// running activity does not have would store the sender's facts without them, and is refused.
startCase();
await clock('08:00', 'start', 'work');
await clock('11:00', 'switch', 'break');
await clock('12:00', 'switch', 'work on the job');
goTo('12:20');
const foreignBoundary = await onTheWeb({
  kind: 'edit',
  source: runningSource(),
  proposedFacts: [boundary('clock_in', '12:10', { activityKind: 'callout' })],
});

/** The drive while working, or the first button on a break. */
function nextActivity(state: LiveClockState): TimeActivitySelection {
  const next = deriveClockActions(state).find(({ id }) => id === (state.isOnBreak ? 'resume' : 'travel'));
  assert.ok(next?.kind === 'transition');
  return next.selection;
}

// The person may not clock on the job that runs: a correction moved the work to it, or they lost it during
// the shift. The clock names it and offers the next action without it, which the database accepts. Admin
// and Büro clock on every job. A failed read of the job and its assignments answers neither way.
const notAssigned: Record<string, unknown> = {};
for (const [way, job] of [
  ['a corrected job', otherJobId],
  ['a lost assignment', jobId],
] as const)
  for (const next of ['a drive', 'on after a break'] as const) {
    startCase();
    await clock('08:00', 'start', 'work on the job');
    if (job === otherJobId) await correctIt('08:20', toJob('08:00', otherJobId));
    if (next === 'on after a break') await clock('12:00', 'switch', 'break');
    unassign(job);
    const { state, seen } = await look('13:00');
    assert.equal(state.resumeJobInfo, null);
    for (const role of ['buero', 'admin'] as const)
      assert.equal(nextActivity((await readClock(role)).state).jobId, job, `${role} keeps the job`);
    world.failingTables.add('jobs');
    await assert.rejects(readClock(), /fetch_failed/);
    world.failingTables.clear();
    await clock('13:00', 'switch', nextActivity(state));
    await clock('14:00', 'end');
    notAssigned[`${way}, ${next}`] = { ...seen, activities: await activities() };
  }

// A drive to the job that the person lost: the work there goes on without it.
startCase();
await clock('08:00', 'start', { ...DRIVE, allocationKind: 'job', jobId });
unassign(jobId);
const { seen: driveToALostJob } = await look('09:00');

// With automatic breaks nobody records a break, but the office can still correct work into one.
startCase();
rules.breakMode = 'automatic';
await onTheJob();
await correctIt('12:20', toKind('12:00', 'break'));
const { seen: automatic } = await look('13:00');
await clock('13:00', 'switch', HEATING);
await clock('14:00', 'end');
const { week: automaticWeek } = await minutes();

process.stdout.write(
  JSON.stringify({
    legacy,
    results,
    afterMidnight,
    aDayLater,
    eveningCorrected,
    drivesOverMidnight,
    foreignBoundary,
    notAssigned,
    driveToALostJob,
    automatic: { ...automatic, week: automaticWeek },
  }),
);
