// Recorded time reads back as activity intervals: each start pairs with the
// next event that ends it, whatever job that event names, and a tap shorter
// than a minute never shows as a „08:15–08:15“ row.
import { expect, test } from 'bun:test';
import { resolveBerlinWallTime } from '@werkflow/domain/berlin';
import { isMomentary, jobActivityIntervals, jobIntervalEntries } from './activity-intervals';
import { activityDays } from './activity-days';
import { intervalDurationLabel } from './activity-interval-labels';
import { projectTimeSegmentsToLegacyTransitions, type TimeSegmentFact } from './segments';
import { calculateBreakSessions, calculateWorkSessions } from './work-sessions';
import type { TimeEntry, TimeEntryStatus, TimeEntryType, TimeSegmentKind } from './types';

const organizationId = '10000000-0000-4000-8000-000000000001';
const userId = '20000000-0000-4000-8000-000000000001';
const jobX = '40000000-0000-4000-8000-000000000001';
const jobY = '40000000-0000-4000-8000-000000000002';

/** The fixture's now: 2026-09-18 12:00 in Berlin, the day after the legacy day below. */
const NOW = berlin('2026-09-18T12:00');

function berlin(localDateTime: string): Date {
  const resolved = resolveBerlinWallTime(localDateTime);
  if (!resolved) throw new Error(`Not a Berlin wall time: ${localDateTime}`);
  return resolved.instant;
}

function entry(
  id: string,
  entryType: TimeEntryType,
  localDateTime: string,
  jobId: string | null,
  extra: { status?: TimeEntryStatus; activityKind?: TimeSegmentKind } = {},
): TimeEntry {
  const timestamp = berlin(localDateTime).toISOString();
  return {
    id,
    userId,
    organizationId,
    entryType,
    timestamp,
    isManual: false,
    jobId,
    status: extra.status ?? 'approved',
    reviewedBy: null,
    reviewedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    activityKind: extra.activityKind,
  };
}

/** Every activity of the entries, oldest first, as the Verlauf pairs them. */
function activities(entries: TimeEntry[]) {
  return activityDays(entries, NOW)
    .toReversed()
    .flatMap((day) => day.intervals);
}

/** The legacy clock's day: the job rides on clock-in and break end, never on the break start or clock-out. */
const legacyDay = [
  entry('in', 'clock_in', '2026-09-17T06:57', jobX),
  entry('pause', 'break_start', '2026-09-17T11:08', null),
  entry('resume', 'break_end', '2026-09-17T11:38', jobX),
  entry('out', 'clock_out', '2026-09-17T15:49', null),
];

test('a legacy close without a job id ends the job time it follows, so the past day never reads as running', () => {
  const jobEntries = jobIntervalEntries(legacyDay, jobX, NOW);
  expect(jobEntries.map((jobEntry) => jobEntry.id)).toEqual(['in', 'pause', 'resume', 'out']);

  // The work pack pairs only the job's entries and still reads both stretches as closed.
  const intervals = jobActivityIntervals(jobEntries, jobX, NOW);
  expect(intervals.map((interval) => [interval.state, intervalDurationLabel(interval)])).toEqual([
    ['closed', '4 Std. 11 Min.'],
    ['closed', '4 Std. 11 Min.'],
  ]);
});

test("a clock-out without a job id ends the job that precedes it, never the next job's time", () => {
  const day = [
    entry('x-in', 'clock_in', '2026-09-17T08:00', jobX),
    entry('x-out', 'clock_out', '2026-09-17T10:00', null),
    entry('y-in', 'clock_in', '2026-09-17T10:00', jobY),
    entry('y-out', 'clock_out', '2026-09-17T12:00', null),
  ];
  expect(jobIntervalEntries(day, jobX, NOW).map((jobEntry) => jobEntry.id)).toEqual(['x-in', 'x-out']);
  expect(jobIntervalEntries(day, jobY, NOW).map((jobEntry) => jobEntry.id)).toEqual(['y-in', 'y-out']);
});

test("a clock-out during the job's break ends the job's day", () => {
  const day = [
    entry('in', 'clock_in', '2026-09-17T07:00', jobX),
    entry('pause', 'break_start', '2026-09-17T09:00', null),
    entry('out', 'clock_out', '2026-09-17T09:30', null),
  ];
  expect(jobIntervalEntries(day, jobX, NOW).map((jobEntry) => jobEntry.id)).toEqual(['in', 'pause', 'out']);
});

test('a break end whose time ends at once starts no time of the job it names', () => {
  const dayWithBreakEndFor = (jobId: string) => [
    entry('in', 'clock_in', '2026-09-17T07:00', jobX),
    entry('pause', 'break_start', '2026-09-17T10:00', null),
    entry('resume', 'break_end', '2026-09-17T10:30', jobId),
    entry('out', 'clock_out', '2026-09-17T10:30', null),
  ];
  expect(jobIntervalEntries(dayWithBreakEndFor(jobY), jobY, NOW)).toEqual([]);
  // The job before the break keeps its three hours, and nothing of it stays open.
  const own = calculateWorkSessions(jobIntervalEntries(dayWithBreakEndFor(jobX), jobX, NOW));
  expect(own.map((session) => [session.durationMinutes, session.clockOut?.id])).toEqual([
    [180, 'pause'],
    [0, 'out'],
  ]);
});

test('a clock-out without a job id at midnight closes the job time of the day before', () => {
  const night = [
    entry('in', 'clock_in', '2026-09-16T22:00', jobX),
    entry('out', 'clock_out', '2026-09-17T00:00', null),
  ];
  // The Verlauf shows one closed activity on its start's day, as the week counts it.
  expect(activityDays(night, NOW).map((day) => day.date)).toEqual(['2026-09-16']);
  expect(activities(night).map((interval) => [interval.state, intervalDurationLabel(interval)])).toEqual([
    ['closed', '2 Std.'],
  ]);
  // The job's own view keeps the closing clock-out with its start.
  expect(jobIntervalEntries(night, jobX, NOW).map((jobEntry) => jobEntry.id)).toEqual(['in', 'out']);
  // A minute past midnight is a real gap: the start lacks its end.
  const late = [night[0], entry('late-out', 'clock_out', '2026-09-17T00:01', null)].flatMap((item) =>
    item ? [item] : [],
  );
  expect(activities(late).map((interval) => intervalDurationLabel(interval))).toEqual([
    'Ende fehlt',
    'Beginn fehlt',
  ]);
});

test.each([
  [
    'a clock-in',
    [
      entry('in', 'clock_in', '2026-09-17T08:00', jobX, { activityKind: 'break' }),
      entry('back', 'clock_in', '2026-09-17T10:00', jobX),
      entry('out', 'clock_out', '2026-09-17T12:00', null),
    ],
    [],
    120,
  ],
  [
    'a break end',
    [
      entry('in', 'clock_in', '2026-09-17T07:00', jobX),
      entry('pause', 'break_start', '2026-09-17T07:30', null),
      entry('on', 'break_end', '2026-09-17T08:00', jobX, { activityKind: 'break' }),
      entry('back', 'break_end', '2026-09-17T10:00', jobX),
      entry('out', 'clock_out', '2026-09-17T12:00', null),
    ],
    [
      ['work', 'closed', '30 Min.'],
      ['break', 'closed', '30 Min.'],
    ],
    150,
  ],
])(
  'time that goes on as a break at %s ends at the next start of its day, as the week counts it',
  (_name, day, earlier, breakMinutes) => {
    const shown = activities(day);
    expect(shown.map((interval) => [interval.kind, interval.state, intervalDurationLabel(interval)])).toEqual(
      [...earlier, ['break', 'closed', '2 Std.'], ['work', 'closed', '2 Std.']],
    );
    expect(
      calculateBreakSessions(day).reduce((sum, { durationMinutes }) => sum + (durationMinutes ?? 0), 0),
    ).toBe(breakMinutes);
  },
);

test('only an open start of today runs; an open start of an earlier day lacks its end', () => {
  const intervals = activities([
    entry('yesterday', 'clock_in', '2026-09-17T06:57', jobX),
    entry('today', 'clock_in', '2026-09-18T07:30', jobX),
  ]);
  expect(intervals.map((interval) => [interval.id, interval.state, intervalDurationLabel(interval)])).toEqual(
    [
      ['yesterday:open', 'unclosed', 'Ende fehlt'],
      ['today:open', 'running', 'läuft'],
    ],
  );
});

test('an end without a start stays visible as an end whose start is missing', () => {
  const [interval] = activities([entry('out', 'clock_out', '2026-09-17T15:49', jobX)]);
  expect(interval?.state).toBe('unopened');
  expect(interval && intervalDurationLabel(interval)).toBe('Beginn fehlt');
});

test('a rejected entry never closes counted time', () => {
  const intervals = activities([
    entry('in', 'clock_in', '2026-09-17T08:00', jobX),
    entry('rejected-out', 'clock_out', '2026-09-17T09:00', null, { status: 'rejected' }),
    entry('out', 'clock_out', '2026-09-17T16:00', null),
  ]);
  expect(intervals.map((interval) => [interval.id, interval.status])).toEqual([
    ['in:out', 'approved'],
    ['none:rejected-out', 'rejected'],
  ]);
});

test('time with a pending event reads as pending', () => {
  const [interval] = activities([
    entry('in', 'clock_in', '2026-09-17T08:00', jobX),
    entry('out', 'clock_out', '2026-09-17T09:00', null, { status: 'pending' }),
  ]);
  expect(interval?.status).toBe('pending');
});

test('a shorter-than-a-minute span is momentary; a minute, an open span and none are not', () => {
  const start = '2026-09-17T06:15:10.000Z';
  expect(isMomentary(start, '2026-09-17T06:15:10.000Z')).toBe(true);
  expect(isMomentary(start, '2026-09-17T06:16:09.999Z')).toBe(true);
  expect(isMomentary(start, '2026-09-17T06:16:10.000Z')).toBe(false);
  expect(isMomentary(start, null)).toBe(false);
});

function segment(
  id: string,
  kind: 'work' | 'travel' | 'break',
  startedAt: string,
  endedAt: string,
  jobId: string | null,
): TimeSegmentFact {
  const selection =
    kind === 'break'
      ? { kind, allocationKind: 'none' as const }
      : kind === 'travel'
        ? jobId
          ? {
              kind,
              allocationKind: 'job' as const,
              jobId,
              travelRoute: 'company_to_site' as const,
              travelRole: 'driver' as const,
            }
          : {
              kind,
              allocationKind: 'unallocated' as const,
              jobId: null,
              travelRoute: 'company_to_site' as const,
              travelRole: 'driver' as const,
            }
        : jobId
          ? { kind, allocationKind: 'job' as const, jobId }
          : { kind, allocationKind: 'unallocated' as const, jobId: null };
  return {
    ...selection,
    id,
    sessionId: 'session',
    organizationId,
    employeeRecordId: 'record',
    startedAt,
    endedAt,
  };
}

/** The walkthrough's clock: in, travel, break, work again, out, each a few seconds or minutes apart. */
function walkthroughEntries(): TimeEntry[] {
  return projectedEntries(
    [
      segment('work-1', 'work', '2026-09-17T06:12:00.000Z', '2026-09-17T06:14:30.000Z', jobX),
      segment('travel', 'travel', '2026-09-17T06:14:30.000Z', '2026-09-17T06:15:05.000Z', jobX),
      segment('break', 'break', '2026-09-17T06:15:05.000Z', '2026-09-17T06:15:40.000Z', null),
      segment('work-2', 'work', '2026-09-17T06:15:40.000Z', '2026-09-17T06:40:00.000Z', jobX),
    ],
    new Date('2026-09-16T22:00:00.000Z'),
  );
}

/** The segments' projected transitions from `from` to the end of 17 September, as the Verlauf receives them. */
function projectedEntries(segments: TimeSegmentFact[], from: Date): TimeEntry[] {
  const kinds = new Map(segments.map((fact) => [fact.id, fact]));
  const points = projectTimeSegmentsToLegacyTransitions(
    segments,
    from,
    new Date('2026-09-17T21:59:59.999Z'),
    NOW,
  );
  // The Verlauf receives them sorted by creation, not by time.
  return points
    .map((point, index): TimeEntry => {
      const fact = kinds.get(point.segmentId);
      return {
        id: `${point.segmentId}:${index}:${point.entryType}`,
        userId,
        organizationId,
        entryType: point.entryType,
        timestamp: point.timestamp,
        isManual: false,
        jobId: fact?.jobId ?? null,
        status: 'approved',
        reviewedBy: null,
        reviewedAt: null,
        createdAt: '2026-09-17T06:12:00.000Z',
        updatedAt: '2026-09-17T06:12:00.000Z',
        activityKind: fact?.kind,
        canonicalSegmentId: point.segmentId,
        sourceKind: 'canonical_segment',
      };
    })
    .reverse();
}

test('a day of activities reads as one row per activity in time order, without its momentary taps', () => {
  const [day, ...otherDays] = activityDays(walkthroughEntries(), NOW);
  expect(otherDays).toEqual([]);
  expect(day?.date).toBe('2026-09-17');
  expect(
    day?.intervals.map((interval) => [
      interval.kind,
      interval.jobId,
      interval.start?.timestamp,
      interval.end?.timestamp,
    ]),
  ).toEqual([
    ['work', jobX, '2026-09-17T06:12:00.000Z', '2026-09-17T06:14:30.000Z'],
    ['work', jobX, '2026-09-17T06:15:40.000Z', '2026-09-17T06:40:00.000Z'],
  ]);
});

test('a break over midnight closes on its own day in the Verlauf, as the week counts it', () => {
  // Work from 22:00, a break from 23:30 to 00:30, work until 01:00 (Berlin, summer time).
  const days = activityDays(
    projectedEntries(
      [
        segment('evening', 'work', '2026-09-16T20:00:00.000Z', '2026-09-16T21:30:00.000Z', jobX),
        segment('break', 'break', '2026-09-16T21:30:00.000Z', '2026-09-16T22:30:00.000Z', null),
        segment('night', 'work', '2026-09-16T22:30:00.000Z', '2026-09-16T23:00:00.000Z', jobX),
      ],
      new Date('2026-09-15T22:00:00.000Z'),
    ),
    NOW,
  );
  expect(
    days.map((day) => [
      day.date,
      day.intervals.map((interval) => [interval.kind, interval.state, intervalDurationLabel(interval)]),
    ]),
  ).toEqual([
    [
      '2026-09-17',
      [
        ['break', 'closed', '30 Min.'],
        ['work', 'closed', '30 Min.'],
      ],
    ],
    [
      '2026-09-16',
      [
        ['work', 'closed', '1 Std. 30 Min.'],
        ['break', 'closed', '30 Min.'],
      ],
    ],
  ]);
});

test('days read newest first', () => {
  const days = activityDays(
    [
      entry('a-in', 'clock_in', '2026-09-16T08:00', jobX),
      entry('a-out', 'clock_out', '2026-09-16T09:00', null),
      ...legacyDay,
    ],
    NOW,
  );
  expect(days.map((day) => [day.date, day.intervals.map((interval) => interval.kind)])).toEqual([
    ['2026-09-17', ['work', 'break', 'work']],
    ['2026-09-16', ['work']],
  ]);
});

test('a status filter keeps whole activities: an approved start with a pending end reads as one pending activity', () => {
  const day = [
    entry('in', 'clock_in', '2026-09-17T08:00', jobX),
    entry('out', 'clock_out', '2026-09-17T09:00', null, { status: 'pending' }),
  ];
  const ids = (status: TimeEntryStatus) =>
    activityDays(day, NOW, status).flatMap((activityDay) =>
      activityDay.intervals.map((interval) => interval.id),
    );
  expect(ids('pending')).toEqual(['in:out']);
  expect(ids('approved')).toEqual([]);
});

test('a start that another start follows lacks its end, as the work sessions behind the totals leave it unpaired', () => {
  const day = [
    entry('x-in', 'clock_in', '2026-09-17T08:00', jobX),
    entry('y-in', 'clock_in', '2026-09-17T10:00', jobY),
    entry('y-out', 'clock_out', '2026-09-17T12:00', null),
  ];
  expect(activities(day).map((interval) => [interval.id, interval.state])).toEqual([
    ['x-in:open', 'unclosed'],
    ['y-in:y-out', 'closed'],
  ]);
  expect(calculateWorkSessions(day).map((session) => session.durationMinutes)).toEqual([null, 120]);
});

test("today's job time that another job's start superseded reads „Ende fehlt“ in the job's own view, never „läuft“", () => {
  const today = [
    entry('x-in', 'clock_in', '2026-09-18T08:00', jobX),
    entry('y-in', 'clock_in', '2026-09-18T10:00', jobY),
    entry('y-out', 'clock_out', '2026-09-18T11:00', null),
  ];
  const jobEntries = jobIntervalEntries(today, jobX, NOW);
  expect(jobEntries.map((jobEntry) => jobEntry.id)).toEqual(['x-in', 'y-in']);
  expect(jobActivityIntervals(jobEntries, jobX, NOW).map((interval) => interval.state)).toEqual(['unclosed']);
});

test("a break end that hands over to another job's clock-in starts no job time when the job's entries pair again", () => {
  const today = [
    entry('x-in', 'clock_in', '2026-09-18T07:00', jobX),
    entry('pause', 'break_start', '2026-09-18T09:00', null),
    entry('resume', 'break_end', '2026-09-18T09:30', jobX),
    entry('y-in', 'clock_in', '2026-09-18T09:30', jobY),
    entry('y-out', 'clock_out', '2026-09-18T11:00', null),
  ];
  const whole = activities(today).filter((interval) => interval.jobId === jobX);
  const jobOnly = jobActivityIntervals(jobIntervalEntries(today, jobX, NOW), jobX, NOW);
  expect(jobOnly.map((interval) => [interval.id, interval.state])).toEqual(
    whole.map((interval) => [interval.id, interval.state]),
  );
  expect(jobOnly.map((interval) => interval.state)).toEqual(['closed']);
});

test("the job's own view pairs the job's entries as the whole day pairs them", () => {
  const days: Record<string, TimeEntry[]> = {
    'legacy day': legacyDay,
    'superseded start': [
      entry('x-in', 'clock_in', '2026-09-18T08:00', jobX),
      entry('y-in', 'clock_in', '2026-09-18T10:00', jobY),
    ],
    'clock-in during a break': [
      entry('x-in', 'clock_in', '2026-09-18T07:00', jobX),
      entry('pause', 'break_start', '2026-09-18T09:00', null),
      entry('y-in', 'clock_in', '2026-09-18T09:30', jobY),
    ],
    'jobless resume': [
      entry('x-in', 'clock_in', '2026-09-18T07:00', jobX),
      entry('pause', 'break_start', '2026-09-18T09:00', null),
      entry('resume', 'break_end', '2026-09-18T09:30', null),
      entry('out', 'clock_out', '2026-09-18T11:00', null),
    ],
    'break end without a break start, handed over': [
      entry('x-in', 'clock_in', '2026-09-18T07:00', jobX),
      entry('resume', 'break_end', '2026-09-18T09:00', jobX),
      entry('y-in', 'clock_in', '2026-09-18T09:30', jobY),
      entry('y-out', 'clock_out', '2026-09-18T11:00', null),
    ],
    'break handed over to another job': [
      entry('x-in', 'clock_in', '2026-09-18T07:00', jobX),
      entry('pause', 'break_start', '2026-09-18T09:00', null),
      entry('resume', 'break_end', '2026-09-18T09:30', jobX),
      entry('y-in', 'clock_in', '2026-09-18T09:30', jobY),
      entry('y-out', 'clock_out', '2026-09-18T11:00', null),
    ],
    'clock-out during a break': [
      entry('x-in', 'clock_in', '2026-09-18T07:00', jobX),
      entry('pause', 'break_start', '2026-09-18T09:00', null),
      entry('out', 'clock_out', '2026-09-18T09:30', null),
    ],
  };
  for (const [name, day] of Object.entries(days)) {
    const whole = activities(day).filter((interval) => interval.kind !== 'break' && interval.jobId === jobX);
    const jobOnly = jobActivityIntervals(jobIntervalEntries(day, jobX, NOW), jobX, NOW);
    expect(
      jobOnly.map((interval) => [interval.id, interval.state]),
      name,
    ).toEqual(whole.map((interval) => [interval.id, interval.state]));
  }
});

test('only counted time of today runs: a rejected or pending-deletion start of today never reads „läuft“', () => {
  const stateOf = (status: TimeEntryStatus) =>
    activities([entry(`in-${status}`, 'clock_in', '2026-09-18T07:30', jobX, { status })]).map(
      (interval) => interval.state,
    );
  expect(stateOf('rejected')).toEqual(['unclosed']);
  expect(stateOf('pending_delete')).toEqual(['unclosed']);
  // A pending clock-in counts in the totals until it is decided, so it runs like an approved one.
  expect(stateOf('pending')).toEqual(['running']);
  expect(stateOf('approved')).toEqual(['running']);
});
