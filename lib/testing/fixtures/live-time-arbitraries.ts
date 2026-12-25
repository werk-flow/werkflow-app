import fc from 'fast-check';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';
import {
  addBreak,
  addTime,
  correctOlder,
  deleteSegment,
  editLatestCorrection,
  editSegment,
  liveSession,
  type LiveTime,
  olderTime,
  reallocate,
  reclassifyAsBreak,
} from './live-session-corrections';

/** Live time of one person around 6 November 2026, with the corrections the submission accepts. */

const MINUTE = 60_000;

export const JOB = '11111111-1111-4111-8111-111111111111';
export const WORK: TimeActivitySelection = { kind: 'work', allocationKind: 'job', jobId: JOB };
export const PAUSE: TimeActivitySelection = { kind: 'break', allocationKind: 'none' };
export const DRIVE: TimeActivitySelection = {
  kind: 'travel',
  allocationKind: 'job',
  jobId: JOB,
  travelRoute: 'company_to_site',
  travelRole: 'driver',
};
export const STANDBY: TimeActivitySelection = {
  kind: 'standby',
  allocationKind: 'none',
  standbyContext: 'remote',
};

/** A Berlin wall time of 6 November 2026, or of a later day by `day`. */
export const at = (wallTime: string, day = 0): number => {
  const [hours = 0, minutes = 0] = wallTime.split(':').map(Number);
  return berlinMidnightMs('2026-11-06') + ((day * 24 + hours) * 60 + minutes) * MINUTE;
};

const BOUNDARIES = ['clock_in', 'break_start', 'break_end', 'clock_out'] as const;

/** Older time beside the sessions: whole, ended in a break, without its end, or left at a break end. */
const OLDER_SHAPES = [
  [],
  ['clock_in', 'clock_out'],
  ['clock_in', 'break_start', 'break_end', 'clock_out'],
  ['clock_in', 'break_start', 'clock_out'],
  ['clock_in'],
  ['clock_in', 'break_start', 'break_end'],
] as const;

const DAY_MINUTES = 24 * 60;

/** Older time of one day, `step` minutes apart, that ends before `start` or begins after `end`. */
function olderBeside(
  { start, end, step, place }: { start: number; end: number; step: number; place: 'before' | 'after' },
  shape: (typeof OLDER_SHAPES)[number],
): TimeEntry[] {
  const length = shape.length * step;
  const room = start % DAY_MINUTES;
  const before = room >= length ? start - length : start - room - DAY_MINUTES / 2;
  const isWithinDay = (end + step) % DAY_MINUTES < DAY_MINUTES - length;
  const after = isWithinDay ? end + step : (Math.floor((end + step) / DAY_MINUTES) + 1) * DAY_MINUTES;
  const from = place === 'before' ? before : after;
  return olderTime(
    shape.map((entryType, index) => [entryType, at('00:00') + (from + index * step) * MINUTE]),
  );
}

/**
 * One or two sessions of one to five activities, as the clock records them: a session never starts
 * with a break. `edits` corrections follow each other, those the submission refuses left out.
 * `older time` puts older clock entries before or after them, and also deletes segments or makes
 * them a break. `activities` are what the sessions are made of.
 */
export const liveTimeArbitrary = (
  edits: { minLength: number; maxLength: number },
  beside: 'live only' | 'older time' = 'live only',
  activities: readonly TimeActivitySelection[] = [WORK, PAUSE, PAUSE, DRIVE, STANDBY],
): fc.Arbitrary<LiveTime> =>
  fc
    .record({
      start: fc.integer({ min: 0, max: 24 * 60 }),
      older: fc.constantFrom(...(beside === 'live only' ? OLDER_SHAPES.slice(0, 1) : OLDER_SHAPES)),
      step: fc.integer({ min: 1, max: 120 }),
      place: fc.constantFrom('before', 'after'),
      sessions: fc.array(
        fc.record({
          gap: fc.constantFrom(0, 30, 600),
          pieces: fc.array(
            fc.record({
              activity: fc.constantFrom(...activities),
              minutes: fc.integer({ min: 1, max: 300 }),
            }),
            { minLength: 1, maxLength: 5 },
          ),
        }),
        { minLength: 1, maxLength: 2 },
      ),
      edits: fc.array(
        fc.record({
          again: fc.boolean(),
          change:
            beside === 'live only' ? fc.constant('edit') : fc.constantFrom('edit', 'delete', 'reclassify'),
          target: fc.nat(),
          boundary: fc.nat(),
          shift: fc.integer({ min: -90, max: 90 }),
        }),
        edits,
      ),
    })
    .map(({ start, older, step, place, sessions, edits: draws }) => {
      let now = at('00:00') + start * MINUTE;
      const segments = sessions.flatMap(({ gap, pieces }, index) => {
        const from = index === 0 ? now : now + gap * MINUTE;
        now = from;
        const recorded = pieces.map(({ activity, minutes }, piece) => ({
          activity:
            activity === PAUSE && (piece === 0 || pieces[piece - 1]?.activity === PAUSE) ? WORK : activity,
          until: (now += minutes * MINUTE),
        }));
        return liveSession(`session${index}`, from, recorded);
      });
      const end = (now - at('00:00')) / MINUTE;
      let time: LiveTime = {
        segments,
        older: olderBeside({ start, end, step, place }, older),
        applications: [],
      };
      for (const { again, change, target, boundary, shift } of draws) {
        const latest = time.applications.at(-1)?.snapshot.facts;
        const segment = segments[target % segments.length];
        if (again && latest) {
          const index = boundary % latest.length;
          const moved = Date.parse(latest[index]?.timestamp ?? '') + shift * MINUTE;
          time = editLatestCorrection(time, index, moved) ?? time;
        } else if (segment && !isCorrected(time, segment.id)) {
          if (change !== 'edit') {
            const correct = change === 'delete' ? deleteSegment : reclassifyAsBreak;
            time = correct(time, segment.id) ?? time;
            continue;
          }
          const type = BOUNDARIES[boundary % BOUNDARIES.length] ?? 'clock_in';
          const recorded = type === 'clock_out' ? segment.endedAt : segment.startedAt;
          time = editSegment(time, segment.id, type, Date.parse(recorded ?? '') + shift * MINUTE) ?? time;
        }
      }
      return time;
    });

/**
 * The time with up to two added stretches of one to five activities on the day before, the same day
 * or the days after, each perhaps corrected again; those the submission refuses are left out.
 */
export const withAddedTime = (
  recorded: fc.Arbitrary<LiveTime>,
  activities: readonly TimeActivitySelection[],
): fc.Arbitrary<LiveTime> =>
  fc
    .tuple(
      recorded,
      fc.array(
        fc.record({
          start: fc.integer({ min: -DAY_MINUTES, max: 3 * DAY_MINUTES }),
          pieces: fc.array(
            fc.record({
              activity: fc.constantFrom(...activities),
              minutes: fc.integer({ min: 1, max: 300 }),
            }),
            { minLength: 1, maxLength: 5 },
          ),
          edits: fc.array(fc.record({ fact: fc.nat(), shift: fc.integer({ min: -90, max: 90 }) }), {
            maxLength: 2,
          }),
        }),
        { maxLength: 2 },
      ),
    )
    .map(([live, additions]) =>
      additions.reduce((time, { start, pieces, edits }) => {
        const from = at('00:00') + start * MINUTE;
        let end = from;
        const added = addTime(
          time,
          from,
          pieces.map(({ activity, minutes }, index) => ({
            activity:
              activity.kind === 'break' && (index === 0 || pieces[index - 1]?.activity.kind === 'break')
                ? WORK
                : activity,
            until: (end += minutes * MINUTE),
          })),
        );
        if (!added) return time;
        return edits.reduce((corrected, { fact, shift }) => {
          const facts = corrected.applications.at(-1)?.snapshot.facts ?? [];
          const index = fact % Math.max(facts.length, 1);
          const moved = Date.parse(facts[index]?.timestamp ?? '') + shift * MINUTE;
          return editLatestCorrection(corrected, index, moved) ?? corrected;
        }, added);
      }, live),
    );

/** Time whose last activity still ran when it was corrected, and since when it counts and for which job. */
type CorrectedRunningTime = { time: LiveTime & { now: number }; start: number; jobId: string | null };

/**
 * Live time whose last activity still runs: its job perhaps changed, then its start moved up to twice,
 * each change approved while it ran; those the submission refuses are left out. `time.now` is that instant.
 */
export const runningCorrectedArbitrary = (
  recorded: fc.Arbitrary<LiveTime>,
  jobIds: readonly string[],
): fc.Arbitrary<CorrectedRunningTime> =>
  fc
    .tuple(
      recorded,
      fc.nat(),
      fc.option(fc.constantFrom(...jobIds)),
      fc.array(fc.integer({ min: -90, max: 90 }), { maxLength: 2 }),
    )
    .map(([live, minute, jobId, shifts]) => {
      const last = live.segments.at(-1);
      if (!last) throw new Error('a session has an activity');
      const [from, to] = [last.startedAt, last.endedAt ?? last.startedAt].map((at) => Date.parse(at));
      if (from === undefined || to === undefined) throw new Error('the activity has times');
      const now = from + (1 + (minute % Math.max((to - from) / MINUTE, 1))) * MINUTE;
      const running: LiveTime = {
        ...live,
        now,
        segments: live.segments.map((segment) => (segment === last ? { ...last, endedAt: null } : segment)),
      };
      const moved = jobId === null ? null : reallocate(running, last.id, jobId);
      const time = shifts.reduce((current, shift) => {
        const start = from + shift * MINUTE;
        if (start >= now) return current;
        if (current.applications.length > 0) return editLatestCorrection(current, 0, start) ?? current;
        return (
          BOUNDARIES.map((type) => editSegment(current, last.id, type, start)).find(
            (edited) => edited !== null,
          ) ?? current
        );
      }, moved ?? running);
      const first = time.applications.at(-1)?.snapshot.facts[0];
      return {
        time: { ...time, now },
        start: first ? Date.parse(first.timestamp) : from,
        jobId: first ? first.jobId : (last.jobId ?? null),
      };
    });

/** The time with up to two older entries moved or deleted, those the submission refuses left out. */
export const withCorrectedOlder = (recorded: fc.Arbitrary<LiveTime>): fc.Arbitrary<LiveTime> => {
  const change = fc.record({ entry: fc.nat(), shift: fc.option(fc.integer({ min: -90, max: 90 })) });
  return fc.tuple(recorded, fc.array(change, { maxLength: 2 })).map(([live, changes]) =>
    changes.reduce((time, { entry, shift }) => {
      const older = time.older?.[entry % Math.max(time.older.length, 1)];
      if (!older || isCorrected(time, older.id)) return time;
      const to = shift === null ? null : Date.parse(older.timestamp) + shift * MINUTE;
      return correctOlder(time, older.id, to) ?? time;
    }, live),
  );
};

/** The time with up to two added breaks inside live segments that name any of the jobs, or none. */
export const withAddedBreaks = (
  recorded: fc.Arbitrary<LiveTime>,
  jobIds: readonly string[],
): fc.Arbitrary<LiveTime> => {
  const job = fc.constantFrom(null, ...jobIds);
  const inside = fc.record({
    segment: fc.nat(),
    offset: fc.integer({ min: 1, max: 200 }),
    minutes: fc.integer({ min: 1, max: 60 }),
    before: job,
    after: job,
  });
  return fc.tuple(recorded, fc.array(inside, { maxLength: 2 })).map(([live, breaks]) =>
    breaks.reduce((time, { segment, offset, minutes, before, after }) => {
      const within = time.segments[segment % time.segments.length];
      const start = Date.parse(within?.startedAt ?? '') + offset * MINUTE;
      return addBreak(time, start, start + minutes * MINUTE, { before, after }) ?? time;
    }, live),
  );
};

/** The time with up to two older stretches whose deletion waits for approval, each begun after a recorded start. */
export const withWaitingDeletions = (
  recorded: fc.Arbitrary<LiveTime>,
  jobIds: readonly string[],
): fc.Arbitrary<LiveTime> => {
  const waiting = fc.record({
    beside: fc.nat(),
    offset: fc.integer({ min: 1, max: 90 }),
    minutes: fc.integer({ min: 1, max: 90 }),
    jobId: fc.constantFrom(...jobIds),
  });
  return fc.tuple(recorded, fc.array(waiting, { maxLength: 2 })).map(([time, stretches]) => {
    const older = time.older ?? [];
    const starts = [
      ...older.map(({ timestamp }) => timestamp),
      ...time.segments.map((part) => part.startedAt),
    ];
    const deletions = stretches.flatMap(({ beside, offset, minutes, jobId }, index) => {
      const start = Date.parse(starts[beside % starts.length] ?? '') + offset * MINUTE;
      const stretch = olderTime([
        ['clock_in', start],
        ['clock_out', start + minutes * MINUTE],
      ]);
      return stretch.map(
        (entry): TimeEntry => ({
          ...entry,
          id: `waiting${index}-${entry.id}`,
          jobId,
          status: 'pending_delete',
        }),
      );
    });
    return { ...time, older: [...older, ...deletions] };
  });
};

const isCorrected = (time: LiveTime, sourceId: string): boolean =>
  time.applications.some(({ sources }) => sources.some(({ id }) => id === sourceId));

/** One to three days, so that sessions also run over the window's first and last midnight. */
export const liveTimeWindowArbitrary = fc
  .tuple(fc.integer({ min: 6, max: 8 }), fc.integer({ min: 0, max: 2 }))
  .map(([first, more]) => ({
    start: `2026-11-0${first}`,
    end: `2026-11-${String(first + more).padStart(2, '0')}`,
    endExclusive: `2026-11-${String(first + more + 1).padStart(2, '0')}`,
  }));
