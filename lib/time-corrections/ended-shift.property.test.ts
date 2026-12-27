import { describe, expect, test } from 'bun:test';
import { isDeepStrictEqual } from 'node:util';
import fc from 'fast-check';
import {
  appliedFact,
  approved,
  boundary,
  candidateFor,
  clockedOut,
  effectiveEntries,
  liveShift,
  olderShift,
  refusalOf,
  storedEntries,
  storedSplit,
  together,
  type Candidate,
  type Piece,
  type RecordedTime,
} from '@/lib/testing/fixtures/recorded-days';
import { AFTER_ALL, MINUTE_MS, oracleBerlinDate } from '@/lib/testing/time-correction-arbitraries';
import { buildLegacyIntervals } from '@/lib/time-accounts/legacy-intervals';
import { hasUnclosedLegacySequence } from '@/lib/time-accounts/legacy-projection';
import { openFactOf, runningActivity } from '@/lib/time-corrections/projection';
import type { TimeSegmentFact } from '@/lib/time-tracking/segments';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { validateDayEntrySequence } from '@/lib/time-tracking/validation';
import { calculateBreakSessions, calculateWorkSessions } from '@/lib/time-tracking/work-sessions';
import { berlinDateArbitrary, berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';

// Property tests (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Corrections": a correction never leaves a shift without its end that had one, and the week and
// the Zeitkonto count the same minutes for time the checks accepted.

/** The Berlin day an entry belongs to: an end at 00:00 closes the day before. */
const dayOf = ({ entryType, timestamp }: Pick<TimeEntry, 'entryType' | 'timestamp'>): string =>
  oracleBerlinDate(Date.parse(timestamp) - (entryType === 'clock_out' || entryType === 'break_end' ? 1 : 0));

/** The entries of each person and day, in the order they count. */
const daysOf = (
  time: RecordedTime,
  tookAwayEnd?: ReadonlySet<string>,
  read: typeof effectiveEntries = effectiveEntries,
): TimeEntry[][] => [
  ...Map.groupBy(read(time, tookAwayEnd), (entry) => `${entry.userId} ${dayOf(entry)}`).values(),
];

/** Pieces of a shift that adjoin each other: work first, then break and work in turn. */
const piecesArbitrary = fc.array(fc.integer({ min: 1, max: 240 }), { minLength: 1, maxLength: 4 });

function piecesFrom(start: number, minutes: readonly number[]): Piece[] {
  let until = start;
  return minutes.map((length, index) => {
    until += length * MINUTE_MS;
    return { kind: index % 2 === 0 ? 'work' : 'break', until };
  });
}

/** One to three ended shifts in a row, some of which run over midnight. */
const endedTimeArbitrary = (capture: 'live' | 'older' | 'either') =>
  fc
    .record({
      localDate: berlinDateArbitrary.filter((date) => date < '2025-12-01'),
      start: fc.integer({ min: 0, max: 22 * 60 }),
      shifts: fc.array(
        fc.record({ gap: fc.constantFrom(1, 30, 120), minutes: piecesArbitrary, older: fc.boolean() }),
        { minLength: 1, maxLength: 3 },
      ),
    })
    .map(({ localDate, start, shifts }) => {
      let from = berlinMidnightMs(localDate) + start * MINUTE_MS;
      return together(
        ...shifts.map(({ gap, minutes, older }, index) => {
          from += gap * MINUTE_MS;
          const pieces = piecesFrom(from, minutes);
          const record = (capture === 'either' ? older : capture === 'older') ? olderShift : liveShift;
          const shift = record(`shift${index}`, from, pieces);
          from = pieces.at(-1)?.until ?? from;
          return shift;
        }),
      );
    });

const KINDS = ['delete', 'delete', 'edit', 'reassign', 'reclassify', 'split', 'break up', 'add'] as const;

type Draw = {
  kind: (typeof KINDS)[number];
  target: number;
  fact: number;
  shift: number;
  open: boolean;
};
const drawArbitrary = (kinds: readonly Draw['kind'][] = KINDS): fc.Arbitrary<Draw> =>
  fc.record({
    kind: fc.constantFrom(...kinds),
    target: fc.nat(),
    fact: fc.nat(),
    shift: fc.integer({ min: -180, max: 180 }),
    open: fc.boolean(),
  });

/** What a correction may name now: uncorrected live activities and older entries, and applied facts. */
function sourcesOf(time: RecordedTime): string[] {
  const corrected = new Set(time.applications.flatMap(({ sources }) => sources.map(({ id }) => id)));
  return [
    ...time.segments.map(({ id }) => id),
    ...time.entries.flatMap(({ id, sourceKind }) => (sourceKind === 'legacy_entry' ? [id] : [])),
    ...time.applications.flatMap(({ applicationId, snapshot }) =>
      corrected.has(applicationId) ? [] : snapshot.facts.map((_, index) => appliedFact(applicationId, index)),
    ),
  ].filter((id) => !corrected.has(id));
}

/** The candidate of one drawn correction; null when nothing is left to correct or its shape is refused. */
function draftCandidate(time: RecordedTime, draw: Draw): Candidate | null {
  const sources = sourcesOf(time);
  const source = sources[draw.target % sources.length];
  if (source === undefined) return null;
  const deletion = candidateFor(time, { kind: 'delete', source });
  // The facts of the source itself; a deletion that the merge refuses still leaves an edit to try.
  const facts = (
    deletion ?? candidateFor(time, { kind: 'edit', source, proposed: [boundary('clock_in', 0)] })
  )?.before;
  const named = facts?.[draw.fact % facts.length];
  if (!facts || !named) return null;
  const instant = Date.parse(named.timestamp);
  const moved = instant + draw.shift * MINUTE_MS;
  const [first, last] = [facts[0], facts.at(-1)].map((fact) =>
    Date.parse(fact?.timestamp ?? named.timestamp),
  );
  switch (draw.kind) {
    case 'delete':
      return deletion;
    case 'edit':
      return candidateFor(time, { kind: 'edit', source, proposed: [boundary(named.entryType, moved)] });
    case 'reassign':
      return candidateFor(time, {
        kind: 'reassign',
        source,
        proposed: [
          boundary(named.entryType, instant, { userId: 'colleague', employeeRecordId: 'colleague-record' }),
        ],
      });
    case 'reclassify':
      return candidateFor(time, {
        kind: 'reclassify',
        source,
        proposed: [boundary(named.entryType, instant, { activityKind: 'callout' })],
      });
    case 'split': {
      const [start, end] = [first ?? instant, last ?? instant];
      const middle = start + Math.floor((end - start) / MINUTE_MS / 2) * MINUTE_MS;
      const context = {
        activityKind: named.activityKind,
        ...(named.activity ? { activity: named.activity } : {}),
      };
      const pieces = [
        boundary('clock_in', start, context),
        boundary('clock_out', middle, context),
        boundary('clock_in', middle, context),
      ];
      // A request filed before the submission kept the end may leave its last piece open.
      if (draw.open) return storedSplit(time, source, [...pieces, boundary('break_start', end, context)]);
      return candidateFor(time, {
        kind: 'split',
        source,
        proposed: [...pieces, boundary('clock_out', end, context)],
      });
    }
    // Such a stored split too: a break inside the piece, and a second start in place of its end.
    case 'break up': {
      const [start, end] = [first ?? instant, last ?? instant];
      const third = Math.floor((end - start) / MINUTE_MS / 3) * MINUTE_MS;
      return storedSplit(
        time,
        source,
        [
          boundary('clock_in', start),
          boundary('break_start', start + third),
          boundary('break_end', start + 2 * third),
          boundary('clock_in', end),
        ].map((fact) => ({ ...fact, activityKind: 'work' as const })),
      );
    }
    case 'add':
      return candidateFor(time, {
        kind: 'add',
        source: null,
        proposed: [boundary('clock_in', moved), boundary('clock_out', moved + 30 * MINUTE_MS)],
      });
  }
}

/** Files and approves the drawn corrections, one by one or as one batch; what is refused changes nothing. */
function correct(time: RecordedTime, draws: readonly Draw[], batch: boolean): RecordedTime {
  if (!batch)
    return draws.reduce((current, draw) => {
      const candidate = draftCandidate(current, draw);
      return candidate && !refusalOf(current, candidate) ? approved(current, candidate) : current;
    }, time);
  const bySource = new Map(
    draws.flatMap((draw) => {
      const candidate = draftCandidate(time, draw);
      const source = candidate?.application.sources[0]?.id ?? candidate?.application.applicationId;
      return candidate && source !== undefined ? [[source, candidate] as const] : [];
    }),
  );
  const filed = [...bySource.values()];
  return filed.length && !refusalOf(time, ...filed) ? approved(time, ...filed) : time;
}

const drawsArbitrary = (kinds?: readonly Draw['kind'][]) =>
  fc.array(drawArbitrary(kinds), { minLength: 1, maxLength: 4 });

type Minutes = { work: number; rest: number };

/** What the week counts for a day. */
function weekMinutes(day: TimeEntry[]): Minutes {
  const minutes = (sessions: readonly { durationMinutes: number | null }[]) =>
    sessions.reduce((sum, { durationMinutes }) => sum + (durationMinutes ?? 0), 0);
  return { work: minutes(calculateWorkSessions(day)), rest: minutes(calculateBreakSessions(day)) };
}

/** What the Zeitkonto counts for a day of time from before live capture. */
function accountMinutes(day: TimeEntry[]): Minutes {
  const minutes = (onBreak: boolean) =>
    buildLegacyIntervals(day, 'person-record')
      .filter(({ activityKind }) => (activityKind === 'break') === onBreak)
      .reduce(
        (sum, { startedAt, endedAt }) => sum + (Date.parse(endedAt) - Date.parse(startedAt)) / MINUTE_MS,
        0,
      );
  return { work: minutes(false), rest: minutes(true) };
}

describe('Accepted corrections of ended shifts', () => {
  test('leave every day of every person with the end of its last shift, and every shift with its own', () => {
    fc.assert(
      fc.property(endedTimeArbitrary('either'), drawsArbitrary(), fc.boolean(), (time, draws, batch) => {
        for (const day of daysOf(correct(time, draws, batch))) {
          const order = day.map(({ entryType }) => entryType).join(' ');
          // The end of a shift may end its last break too.
          expect(order).toMatch(/^(clock_in( break_start break_end)*( break_start)? clock_out ?)+$/);
        }
      }),
    );
  });

  // Live sessions join this property once the Zeitkonto reads a corrected session whole
  // (werk-flow/werkflow-app#1306); until then it counts them by segment.
  test('count the same work and break in the week and the Zeitkonto for time from before live capture', () => {
    fc.assert(
      fc.property(
        endedTimeArbitrary('older'),
        drawsArbitrary(['delete', 'edit', 'reassign', 'add']),
        fc.boolean(),
        (time, draws, batch) => {
          for (const day of daysOf(correct(time, draws, batch)))
            expect(weekMinutes(day)).toEqual(accountMinutes(day));
        },
      ),
    );
  });
});

/** Older shifts of which some lost their clock-out, so that a later clock-in follows open time. */
const forgottenEndsArbitrary = fc
  .tuple(endedTimeArbitrary('older'), fc.array(fc.boolean(), { minLength: 3, maxLength: 3 }))
  .map(([time, forgotten]) => {
    const ends = time.entries.filter(({ entryType }) => entryType === 'clock_out');
    const lost = new Set(ends.filter((_, index) => forgotten[index]));
    return { ...time, entries: time.entries.filter((entry) => !lost.has(entry)) };
  });

/** The clock-ins of a day that follow time without its end, one that goes on after a break aside. */
const startsInOpenTime = (day: readonly TimeEntry[]): number =>
  day.filter((entry, index) => {
    const previous = day[index - 1];
    if (entry.entryType !== 'clock_in' || !previous || previous.entryType === 'clock_out') return false;
    const distance = Date.parse(entry.timestamp) - Date.parse(previous.timestamp);
    return previous.entryType !== 'break_end' || distance >= MINUTE_MS;
  }).length;

describe('Accepted corrections of days that miss an end', () => {
  test('count the same in the week and the Zeitkonto, or a missing end blocks the month', () => {
    fc.assert(
      fc.property(
        forgottenEndsArbitrary,
        drawsArbitrary(['delete', 'edit', 'reassign', 'add']),
        fc.boolean(),
        (time, draws, batch) => {
          for (const day of daysOf(correct(time, draws, batch)))
            if (!hasUnclosedLegacySequence(day, AFTER_ALL))
              expect(weekMinutes(day)).toEqual(accountMinutes(day));
        },
      ),
    );
  });

  test('never add a clock-in inside open time to a day', () => {
    fc.assert(
      fc.property(
        forgottenEndsArbitrary,
        drawsArbitrary(['add', 'add', 'edit', 'delete']),
        fc.boolean(),
        (time, draws, batch) => {
          const keyOf = (day: readonly TimeEntry[]) =>
            day
              .slice(0, 1)
              .map((entry) => `${entry.userId} ${dayOf(entry)}`)
              .join();
          const before = new Map(daysOf(time).map((day) => [keyOf(day), startsInOpenTime(day)]));
          for (const day of daysOf(correct(time, draws, batch)))
            expect(startsInOpenTime(day)).toBeLessThanOrEqual(before.get(keyOf(day)) ?? 0);
        },
      ),
    );
  });
});

/** Ended shifts, and after them one that still runs, some of which run over midnight. */
const runningTimeArbitrary = fc
  .record({
    ended: endedTimeArbitrary('either'),
    gap: fc.constantFrom(1, 30, 120),
    minutes: piecesArbitrary,
    alone: fc.boolean(),
  })
  .map(({ ended, gap, minutes, alone }) => {
    const start = Math.max(...ended.entries.map(({ timestamp }) => Date.parse(timestamp))) + gap * MINUTE_MS;
    const pieces = piecesFrom(start, minutes);
    const last = pieces.length % 2 ? 'work' : 'break';
    const running = liveShift(
      'running',
      start,
      pieces.with(-1, { kind: last, until: null }),
      pieces.at(-1)?.until ?? start,
    );
    return alone ? running : together(ended, running);
  });

/** How many shifts lack their end, by day. It takes every clock-in for the start of a shift. */
const openShifts = (days: readonly TimeEntry[][]) => {
  const open = new Map<string, number>();
  for (const day of days)
    for (const entry of day) {
      const change = entry.entryType === 'clock_in' ? 1 : entry.entryType === 'clock_out' ? -1 : 0;
      open.set(dayOf(entry), (open.get(dayOf(entry)) ?? 0) + change);
    }
  return open;
};

const orderOf = (time: RecordedTime) =>
  daysOf(time).map((day) => day.map((entry) => `${dayOf(entry)} ${entry.entryType}`));

const startsAtBreakEnd = (time: RecordedTime) =>
  daysOf(time).some((day) =>
    day.some(({ entryType }, index) => entryType === 'clock_in' && day[index - 1]?.entryType === 'break_end'),
  );

/** Whether the person is still in the activity the clock runs for: at work, or on a break. */
const runsOn = (time: RecordedTime) => {
  const running = time.segments.find(({ endedAt }) => endedAt === null);
  const last = storedEntries(time).findLast(({ userId }) => userId === 'person');
  return (
    last !== undefined &&
    last.entryType !== 'clock_out' &&
    (last.entryType === 'break_start') === (running?.kind === 'break')
  );
};

describe('One correction beside a shift that still runs', () => {
  // On the entries as stored: a break that a correction made work still runs as the break it was.
  // Read as if the clock ended now: what its end would break is refused before the end.
  test('is refused only when a day would hold no valid order or one more open shift, or the shift no longer ran', () => {
    fc.assert(
      fc.property(runningTimeArbitrary, drawsArbitrary(), drawArbitrary(), (recorded, earlier, draw) => {
        const time = correct(recorded, earlier, false);
        const candidate = draftCandidate(time, draw);
        if (!candidate) return;
        // Time that is still to come lies outside of this rule.
        const factsOf = ({ snapshot }: RecordedTime['applications'][number]) => snapshot.facts;
        const corrected = [...time.applications, candidate.application].flatMap(factsOf);
        if (corrected.some(({ timestamp }) => Date.parse(timestamp) >= time.now)) return;
        const [recordedNow, after] = [clockedOut(time), approved(clockedOut(time), candidate)];
        // Time added right at a break's end reads as that shift going on, which the count takes for two.
        if (startsAtBreakEnd(time) || (draw.kind === 'add' && startsAtBreakEnd(after))) return;
        // An edit past another boundary or midnight changes which shift is open, which no count tells.
        if (draw.kind === 'edit' && !isDeepStrictEqual(orderOf(time), orderOf(after))) return;
        const knewItsEnd = candidate.before.length > 0 && !openFactOf(candidate.before);
        const daysAfter = daysOf(
          after,
          new Set(knewItsEnd ? [candidate.application.applicationId] : []),
          storedEntries,
        );
        const inOrder = daysAfter.every((day) => validateDayEntrySequence(day).valid);
        const before = openShifts(daysOf(recordedNow, undefined, storedEntries));
        const noneReopened = [...openShifts(daysAfter)].every(
          ([day, open]) => open <= (before.get(day) ?? 0),
        );
        expect(refusalOf(time, candidate) === null).toBe(
          inOrder && noneReopened && runsOn(approved(time, candidate)),
        );
      }),
    );
  });
});

/** One new start of the activity that runs, or its change to a callout. */
type StartChange = { kind: 'edit' | 'reclassify'; minutes: number };

/** Files the changes one after the other, each on what the one before left; null when one is refused. */
function changeStart(time: RecordedTime, activity: TimeSegmentFact, changes: readonly StartChange[]) {
  const first = time.segments.find(({ sessionId }) => sessionId === activity.sessionId);
  const startsWith =
    activity.kind === 'break' ? 'break_start' : first?.id === activity.id ? 'clock_in' : 'break_end';
  return changes.reduce<RecordedTime | null>((current, { kind, minutes }) => {
    const latest = current?.applications.at(-1);
    const candidate =
      current &&
      candidateFor(current, {
        kind,
        source: latest ? appliedFact(latest.applicationId, 0) : activity.id,
        proposed: [
          boundary(startsWith, Date.parse(activity.startedAt) + minutes * MINUTE_MS, {
            activityKind: 'callout',
          }),
        ],
      });
    return candidate && !refusalOf(current, candidate) ? approved(current, candidate) : null;
  }, time);
}

describe('A correction of the activity that runs', () => {
  test('counts the same whether it is approved before the clock-out or after it', () => {
    fc.assert(
      fc.property(
        runningTimeArbitrary,
        fc.array(fc.integer({ min: -90, max: 90 }), { minLength: 1, maxLength: 3 }),
        fc.boolean(),
        // The clock may run on over midnight before it stops.
        fc.integer({ min: 1, max: 600 }),
        (running, starts, reclassified, runsFor) => {
          const activity = running.segments.find(({ endedAt }) => endedAt === null);
          if (!activity) throw new Error('The last activity runs.');
          const changes = starts.map(
            (minutes, index): StartChange => ({
              kind: reclassified && index === 0 ? 'reclassify' : 'edit',
              minutes,
            }),
          );
          const during = changeStart(running, activity, changes);
          if (!during || Date.parse(activity.startedAt) + Math.max(...starts) * MINUTE_MS >= running.now)
            return;
          const now = running.now + runsFor * MINUTE_MS;
          const after = changeStart(clockedOut({ ...running, now }), activity, changes);
          const counted = (time: RecordedTime | null) =>
            time &&
            effectiveEntries(time).map(({ entryType, timestamp, activityKind }) => [
              entryType,
              timestamp,
              activityKind,
            ]);
          expect(counted(clockedOut({ ...during, now }))).toEqual(counted(after));
        },
      ),
    );
  });

  test('leaves the running clock counting from the start the last correction gave it', () => {
    fc.assert(
      fc.property(
        runningTimeArbitrary,
        fc.array(fc.integer({ min: -90, max: 90 }), { minLength: 1, maxLength: 3 }),
        (running, starts) => {
          const activity = running.segments.find(({ endedAt }) => endedAt === null);
          if (!activity) throw new Error('The last activity runs.');
          const changes = starts.map((minutes): StartChange => ({ kind: 'edit', minutes }));
          const corrected = changeStart(running, activity, changes);
          if (!corrected) return;
          const last = Date.parse(activity.startedAt) + (starts.at(-1) ?? 0) * MINUTE_MS;
          expect(runningActivity(corrected.segments, corrected.applications)?.startedAt).toBe(
            new Date(last).toISOString(),
          );
        },
      ),
    );
  });

  test('is not taken for the activity before it, whose correction left its end open', () => {
    const start = berlinMidnightMs('2026-11-04') + 8 * 60 * MINUTE_MS;
    const [until, now] = [start + 60 * MINUTE_MS, start + 120 * MINUTE_MS];
    const working = liveShift('running', start, [{ kind: 'work', until: null }], until);
    const activity = working.segments[0];
    const corrected = activity && changeStart(working, activity, [{ kind: 'edit', minutes: -30 }]);
    if (!corrected) throw new Error('The submission takes the correction.');
    const { segments } = liveShift(
      'running',
      start,
      [
        { kind: 'work', until },
        { kind: 'work', until: null },
      ],
      now,
    );
    const removed = candidateFor({ ...corrected, segments, now }, { kind: 'delete', source: 'running-1' });
    if (!removed) throw new Error('The deletion names the running activity.');
    // A deletion of running work, as it could be approved before the rule against it.
    const { applications } = approved({ ...corrected, segments, now }, removed);
    expect(runningActivity(segments, applications)).toBeNull();
  });
});
