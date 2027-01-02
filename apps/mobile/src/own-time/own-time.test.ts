import { expect, test } from 'bun:test';
import { ownTimeRangeSchema, ownTimeSchema } from '@werkflow/contracts/own-time';
import type { Answer } from '../api/field-sync-client';
import { ANNA, BEN, ORGANIZATION, OTHER_ORGANIZATION } from '../session/fixtures';
import { entryOf, ownTimeAnswer } from './fixtures';
import { correctableEdges, correctionTarget, ownTimeRange, readOwnTime, reviewOf } from './own-time';

const binding = { userId: ANNA, organizationId: ORGANIZATION, generation: 1, signIn: 1 };
const FAILED: Answer<never> = { kind: 'failed' };
/** Reads own time from a server that answers `body`. */
const read = (body: unknown) =>
  readOwnTime(
    async (_, { path }, schema) => {
      expect(path).toBe('/api/field-sync/v1/time?from=2026-11-23&to=2027-01-06');
      const parsed = schema.safeParse(body);
      return parsed.success ? { kind: 'ok', value: parsed.data } : { kind: 'failed' };
    },
    binding,
    ownTimeRange('2026-12-23'),
  );
const timeOf = async (...given: Parameters<typeof ownTimeAnswer>) => {
  const answer = await read(ownTimeAnswer(...given));
  if (answer.kind !== 'ok') throw new Error('No own time.');
  return answer.value;
};
/** `value` with a field more in each of its objects, as a later server may send it. */
function withMore(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withMore);
  if (typeof value !== 'object' || value === null) return value;
  const known = Object.entries(value).map(([name, part]) => [name, withMore(part)]);
  return { ...Object.fromEntries(known), later: 1 };
}

test('the range is the one the web’s Verlauf opens with, and the server takes it', () => {
  expect(ownTimeRange('2026-12-23')).toEqual({ from: '2026-11-23', to: '2027-01-06' });
  expect(ownTimeRangeSchema.safeParse(ownTimeRange('2026-12-23')).success).toBe(true);
});

test('entries become days of activities, the newest first; only the server’s today runs', async () => {
  expect(ownTimeSchema.safeParse(ownTimeAnswer()).success).toBe(true);
  const answer = await read(ownTimeAnswer());
  if (answer.kind !== 'ok') throw new Error('No own time.');
  // This runs on another day than the answer's. By the clock of the test, nothing would run.
  expect(answer.value.days.map(({ date, intervals }) => [date, intervals.map(({ state }) => state)])).toEqual(
    [
      ['2026-12-23', ['running']],
      ['2026-12-22', ['closed']],
    ],
  );
  expect(answer.value.jobs).toEqual(ownTimeAnswer().jobs);
  expect(answer.value.account.periods.map(({ state }) => state)).toEqual(['closed', 'prepared']);
});

test('a field of a newer server loses nothing, and a value that is missing or unknown fails the read', async () => {
  const pendingCorrection = { requestId: 'r', kind: 'edit', awaitsAnswer: true };
  const answer = ownTimeAnswer({
    entries: [entryOf('a', 'clock_in', '2026-12-22T06:00:00Z', { pendingCorrection })],
  });
  expect(await read(withMore(answer))).toEqual(await read(answer));
  expect(await read({ ...ownTimeAnswer(), confirmedAt: undefined })).toEqual(FAILED);
  expect(await read(ownTimeAnswer({ entries: [entryOf('a', 'clock_nap', '2026-12-22T06:00:00Z')] }))).toEqual(
    FAILED,
  );
});

test('another person’s or organization’s time is never shown', async () => {
  expect(await read(ownTimeAnswer({ userId: BEN }))).toEqual(FAILED);
  expect(await read(ownTimeAnswer({ organizationId: OTHER_ORGANIZATION }))).toEqual(FAILED);
});

test('an activity says that the office asks about or checks a correction of either edge, before it says that its month is closed', async () => {
  // As a server from before `awaitsAnswer` sends it.
  const pendingCorrection = { requestId: 'r', kind: 'edit' };
  const reviews = async (start: object, end: object) => {
    const answer = await read({
      ...ownTimeAnswer(),
      entries: [
        { ...entryOf('a', 'clock_in', '2026-12-22T06:00:00.000Z'), ...start },
        { ...entryOf('b', 'clock_out', '2026-12-22T10:30:00.000Z'), ...end },
      ],
    });
    if (answer.kind !== 'ok') throw new Error('No own time.');
    return answer.value.days[0]?.intervals.map((activity) => reviewOf(activity));
  };
  expect(await reviews({}, {})).toEqual([null]);
  expect(await reviews({}, { pendingCorrection })).toEqual(['in_review']);
  expect(await reviews({ inClosedPeriod: true }, { inClosedPeriod: true })).toEqual(['month_closed']);
  expect(await reviews({ inClosedPeriod: true }, { inClosedPeriod: true, pendingCorrection })).toEqual([
    'in_review',
  ]);
  // The office's question comes before a correction of the other edge that it checks.
  const asked = { pendingCorrection: { ...pendingCorrection, awaitsAnswer: true } };
  const checked = { pendingCorrection: { ...pendingCorrection, awaitsAnswer: false } };
  expect(await reviews(asked, asked)).toEqual(['question']);
  expect(await reviews(checked, asked)).toEqual(['question']);
  expect(await reviews(checked, checked)).toEqual(['in_review']);
  // Rejected time never counted, so its closed month says nothing about it.
  const rejected = { status: 'rejected', inClosedPeriod: true };
  expect(await reviews(rejected, rejected)).toEqual([null]);
});

/** Which edges of each activity a correction can move, in the order of the days. */
const correctable = async (...given: Parameters<typeof ownTimeAnswer>) => {
  const time = await timeOf(...given);
  return time.days.flatMap(({ intervals }) =>
    intervals.map((activity) => correctableEdges(activity, time).map(({ id }) => id)),
  );
};
const segment = { correctionSource: { kind: 'canonical_segment', id: 'one', version: '1' } };

test('a correction can move both ends of recorded time, and only the start of running time', async () => {
  expect(await correctable()).toEqual([['c'], ['a', 'b']]);
  const entries = ownTimeAnswer().entries.slice(0, 2);
  expect(await correctable({ entries: entries.map((entry) => ({ ...entry, ...segment })) })).toEqual([
    ['a', 'b'],
  ]);
});

test('time over midnight is one source: only where it really starts and ends can move', async () => {
  const entries = [
    entryOf('a', 'clock_in', '2026-12-20T21:00:00.000Z', segment),
    entryOf('b', 'clock_out', '2026-12-20T23:00:00.000Z', segment),
    entryOf('c', 'clock_in', '2026-12-20T23:00:00.000Z', segment),
    entryOf('d', 'clock_out', '2026-12-21T01:00:00.000Z', segment),
  ];
  expect(await correctable({ entries })).toEqual([['d'], ['a']]);
  // Of an approved correction, each entry is a source of its own.
  const ofFact = (entry: (typeof entries)[number]) => ({
    ...entry,
    correctionSource: { kind: 'correction_application', id: 'one', factId: entry.id, version: '1' },
  });
  expect(await correctable({ entries: entries.map(ofFact) })).toEqual([
    ['c', 'd'],
    ['a', 'b'],
  ]);
});

test('midnight while a shift still runs is neither its start nor its end', async () => {
  const entries = [
    entryOf('start', 'clock_in', '2026-12-22T21:00:00Z', segment),
    entryOf('cut', 'clock_out', '2026-12-22T23:00:00Z', segment),
    entryOf('continuation', 'clock_in', '2026-12-22T23:00:00Z', segment),
  ];
  expect(await correctable({ entries })).toEqual([[], ['start']]);
});

test('a closed November also rules out moving the December end of the same shift', async () => {
  const closed = { ...segment, inClosedPeriod: true };
  const entries = [
    entryOf('start', 'clock_in', '2026-11-30T21:00:00Z', closed),
    entryOf('cut', 'clock_out', '2026-11-30T23:00:00Z', closed),
    entryOf('continuation', 'clock_in', '2026-11-30T23:00:00Z', segment),
    entryOf('end', 'clock_out', '2026-12-01T01:00:00Z', segment),
  ];
  expect(await correctable({ entries })).toEqual([[], []]);
});

test('when the shift ends on break, the visible break end can move with the clock-out', async () => {
  const pause = { ...segment, activityKind: 'break' };
  const entries = [
    entryOf('work', 'clock_in', '2026-12-22T07:00:00Z'),
    entryOf('pause', 'break_start', '2026-12-22T09:00:00Z', pause),
    entryOf('end', 'break_end', '2026-12-22T09:30:00Z', pause),
    entryOf('out', 'clock_out', '2026-12-22T09:30:00Z', pause),
  ];
  expect((await correctable({ entries })).at(-1)).toEqual(['pause', 'end']);
});

// One approved correction with a break from 23:30 to 00:30 in Berlin. Every fact has its own id.
function overnightBreak() {
  const fact = (id: string, type: string, time: string) =>
    entryOf(id, type, `2026-11-30T${time}:00Z`, {
      activityKind: id === 'work' ? 'work' : 'break',
      correctionSource: { kind: 'correction_application', id: 'night', factId: id, version: '1' },
    });
  return [
    fact('work', 'clock_in', '19:00'),
    fact('pause', 'break_start', '22:30'),
    fact('cut', 'break_end', '23:00'),
    fact('out', 'clock_out', '23:00'),
    fact('in', 'clock_in', '23:00'),
    fact('continuation', 'break_start', '23:00'),
    fact('end', 'break_end', '23:30'),
    fact('close', 'clock_out', '23:30'),
  ];
}

test('a closed day blocks all facts of the approved correction, even on the next day', async () => {
  const entries = overnightBreak().map((entry, index) => ({ ...entry, inClosedPeriod: index < 4 }));
  expect((await correctable({ entries })).flat()).toEqual([]);
});

test('a request on one fact puts the whole approved correction in review', async () => {
  const time = await timeOf({ entries: overnightBreak() });
  const first = time.days[1]?.intervals[0];
  const end = time.days[0]?.intervals[0]?.end?.correctionSource;
  if (!first || !end) throw new Error('Missing overnight shift.');
  expect(reviewOf(first, [end])).toBe('in_review');
  expect(correctionTarget(time, first.id, 'start', [end])).toBeNull();
});

test('only a real break start at midnight can move, never the continuation of an earlier break', async () => {
  const entries = overnightBreak();
  expect((await correctable({ entries }))[0]).toEqual(['end']);
  const startsAtMidnight = entries.filter(({ id }) => id !== 'pause' && id !== 'cut');
  expect((await correctable({ entries: startsAtMidnight }))[0]).toEqual(['continuation', 'end']);
});

test('time that begins exactly where the range does may have begun before it, so only its end can move', async () => {
  const from = (timestamp: string) => [
    entryOf('a', 'clock_in', timestamp, segment),
    entryOf('b', 'clock_out', '2026-11-23T02:00:00.000Z', segment),
  ];
  expect(await correctable({ entries: from('2026-11-22T23:00:00.000Z') })).toEqual([['b']]);
  expect(await correctable({ entries: from('2026-11-22T23:01:00.000Z') })).toEqual([['a', 'b']]);
  // Its end is missing, so its start is also the last the server knows of it.
  expect(await correctable({ entries: from('2026-11-22T23:00:00.000Z').slice(0, 1) })).toEqual([[]]);
});

test('nothing is offered that the server refuses', async () => {
  const [start, end] = ownTimeAnswer().entries;
  if (!start || !end) throw new Error('No entries.');
  const pendingCorrection = { requestId: 'r', kind: 'edit', awaitsAnswer: false };
  for (const [change, offered] of [
    [{ pendingCorrection }, []],
    [{ inClosedPeriod: true }, ['a']],
    [{ correctionSource: null }, ['a']],
    [{ status: 'pending', isManual: true }, []],
    [{ status: 'rejected' }, [['a'], []]],
  ] as const)
    expect(
      (await correctable({ entries: [start, { ...end, ...change }] })).flat(),
      JSON.stringify(change),
    ).toEqual(offered.flat());
  // A member without an employee record.
  expect(await correctable({ employeeRecordId: null })).toEqual([[], []]);
});

test('the form opens on the edge it was opened for, and on nothing once that can no longer move', async () => {
  const time = await timeOf();
  const activity = time.days[1]?.intervals[0];
  if (!activity) throw new Error('No activity.');
  expect(correctionTarget(time, activity.id, 'end')?.entry.id).toBe('b');
  expect(correctionTarget(time, activity.id, 'start')?.entry.id).toBe('a');
  for (const [id, edge] of [
    [activity.id, 'middle'],
    ['gone', 'end'],
    [time.days[0]?.intervals[0]?.id ?? '', 'end'],
  ] as const)
    expect(correctionTarget(time, id, edge), `${id} ${edge}`).toBeNull();
});
