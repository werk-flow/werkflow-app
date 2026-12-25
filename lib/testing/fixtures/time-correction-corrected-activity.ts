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
import {
  boundary,
  clock,
  correct,
  correctListed,
  correctRunning,
  goTo,
  jobId,
  minutes,
  now,
  otherJobId,
  readClock,
  rowsOf,
  rules,
  runningSource,
  startCase,
  weekEntries,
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

// The break began before midnight and after a job of that evening: the day's read holds neither.
startCase();
await clock('20:00', 'start', 'work on the job');
await clock('22:00', 'switch', 'break');
const { seen: afterMidnight } = await look('25:00');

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
  JSON.stringify({ results, afterMidnight, automatic: { ...automatic, week: automaticWeek } }),
);
