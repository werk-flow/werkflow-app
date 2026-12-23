import fc from 'fast-check';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';
import {
  editLatestCorrection,
  editSegment,
  liveSession,
  type LiveTime,
  olderTime,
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

/** Older time before a session: whole, without its end, or left at a break end the session follows. */
const OLDER_SHAPES = [
  [],
  ['clock_in', 'clock_out'],
  ['clock_in', 'break_start', 'break_end', 'clock_out'],
  ['clock_in'],
  ['clock_in', 'break_start', 'break_end'],
] as const;

/** More than three edits of a start move it, so none carries it over midnight past older time. */
const EDITS_REACH = 300;

/** Older time of one day: shortly before `start` where its day has room, else from the noon before. */
function olderBefore(start: number, shape: (typeof OLDER_SHAPES)[number], step: number): TimeEntry[] {
  const length = shape.length * step;
  const room = start % (24 * 60);
  const from = room >= length + EDITS_REACH ? start - length : start - room - 12 * 60;
  return olderTime(
    shape.map((entryType, index) => [entryType, at('00:00') + (from + index * step) * MINUTE]),
  );
}

/**
 * One or two sessions of one to five activities, as the clock records them: a session never starts
 * with a break. `edits` corrections follow each other, those the submission refuses left out.
 * `beside` puts older clock entries before them.
 */
export const liveTimeArbitrary = (
  edits: { minLength: number; maxLength: number },
  beside: 'live only' | 'older time' = 'live only',
): fc.Arbitrary<LiveTime> =>
  fc
    .record({
      start: fc.integer({ min: 0, max: 24 * 60 }),
      older: fc.constantFrom(...(beside === 'live only' ? OLDER_SHAPES.slice(0, 1) : OLDER_SHAPES)),
      step: fc.integer({ min: 1, max: 120 }),
      sessions: fc.array(
        fc.record({
          gap: fc.constantFrom(0, 30, 600),
          pieces: fc.array(
            fc.record({
              activity: fc.constantFrom(WORK, PAUSE, PAUSE, DRIVE, STANDBY),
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
          target: fc.nat(),
          boundary: fc.nat(),
          shift: fc.integer({ min: -90, max: 90 }),
        }),
        edits,
      ),
    })
    .map(({ start, older, step, sessions, edits: draws }) => {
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
      let time: LiveTime = { segments, older: olderBefore(start, older, step), applications: [] };
      for (const { again, target, boundary, shift } of draws) {
        const latest = time.applications.at(-1)?.snapshot.facts;
        const segment = segments[target % segments.length];
        if (again && latest) {
          const index = boundary % latest.length;
          const moved = Date.parse(latest[index]?.timestamp ?? '') + shift * MINUTE;
          time = editLatestCorrection(time, index, moved) ?? time;
        } else if (segment && !isCorrected(time, segment.id)) {
          const type = BOUNDARIES[boundary % BOUNDARIES.length] ?? 'clock_in';
          const recorded = type === 'clock_out' ? segment.endedAt : segment.startedAt;
          time = editSegment(time, segment.id, type, Date.parse(recorded ?? '') + shift * MINUTE) ?? time;
        }
      }
      return time;
    });

const isCorrected = (time: LiveTime, segmentId: string): boolean =>
  time.applications.some(({ sources }) => sources.some(({ id }) => id === segmentId));

/** One to three days, so that sessions also run over the window's first and last midnight. */
export const liveTimeWindowArbitrary = fc
  .tuple(fc.integer({ min: 6, max: 8 }), fc.integer({ min: 0, max: 2 }))
  .map(([first, more]) => ({
    start: `2026-11-0${first}`,
    end: `2026-11-${String(first + more).padStart(2, '0')}`,
    endExclusive: `2026-11-${String(first + more + 1).padStart(2, '0')}`,
  }));
