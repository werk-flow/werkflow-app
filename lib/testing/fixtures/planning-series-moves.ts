// Feed the real save's dates and keys back into the real extension. No people, so an
// overlap warning cannot hide a duplicate. The in-memory database takes rows in table order.
import assert from 'node:assert/strict';
import { formatBerlinLocalDateTime } from '@werkflow/domain/berlin';
import { isJsonRecord } from '@/lib/supabase/json';
import { installActionWorld, ORGANIZATION_A, signInAs } from './action-boundary-world';

const world = installActionWorld({});
signInAs(world, 'buero');
const { reschedulePlanningSeries, extendPlanningSeriesHorizon } = await import('@/lib/planning/actions');
const seriesId = 'c6800000-0000-4000-8000-000000000001';
const weekly = { recurrence_frequency: 'weekly', weekdays: [1] };
type Row = Record<string, unknown>;

// November 2099, 08:00 Berlin. Day 3 is a Tuesday.
function seed(days: number[], settings: Row = {}, exceptions: number[] = []) {
  const visits = days.map((day) => {
    const date = '2099-11-' + String(day).padStart(2, '0');
    return {
      id: 'c6800000-0000-4000-8000-0000000000' + String(day).padStart(2, '0'),
      organization_id: ORGANIZATION_A,
      series_id: seriesId,
      series_lineage_id: seriesId,
      version: 1,
      assignments: [],
      job_id: null,
      time_kind: 'timed',
      original_start_local: date + 'T08:00:00',
      start_at: date + 'T07:00:00Z',
      end_at: date + 'T08:00:00Z',
      start_date: null,
      end_date_exclusive: null,
      is_exception: exceptions.includes(day),
      status: exceptions.includes(day) ? 'cancelled' : 'scheduled',
    };
  });
  const series: Row = {
    id: seriesId,
    organization_id: ORGANIZATION_A,
    entry_kind: 'internal',
    internal_type: 'meeting',
    job_id: null,
    time_kind: 'timed',
    duration_minutes: 60,
    duration_days: null,
    recurrence_frequency: 'daily',
    recurrence_interval: 1,
    weekdays: null,
    month_day: null,
    occurrence_count: days.length + 1,
    until_local_date: null,
    starts_at_local: visits[0]?.original_start_local,
    segment_start_local: visits[0]?.original_start_local,
    generated_through_local: visits.at(-1)?.original_start_local,
    segment_end_before_local: null,
    ...settings,
  };
  world.tables = { planning_series: [series], planning_occurrences: visits };
  return { series, visits };
}

function writtenVisits(value: unknown) {
  assert.ok(Array.isArray(value) && value.every(isJsonRecord));
  return value.map((item: Row) => {
    const key = item.identityOriginalStartLocal ?? item.originalStartLocal;
    assert.ok(typeof key === 'string' && typeof item.startAt === 'string');
    return {
      key: key.slice(0, 16),
      local: formatBerlinLocalDateTime(item.startAt),
      start: item.startAt,
      end: item.endAt,
    };
  });
}

async function move(
  { series, visits }: ReturnType<typeof seed>,
  change: { plannedDate?: string; plannedTime?: string },
  from = 0,
  scope: 'series' | 'future' = from ? 'future' : 'series',
) {
  const chosen = visits[from];
  assert.ok(chosen);
  const answer = await reschedulePlanningSeries(chosen.id, scope, change);
  assert.ok(answer.success, JSON.stringify(answer));
  const args = world.rpcCalls.pop()?.args;
  assert.ok(args && isJsonRecord(args.p_series));
  const draft = args.p_series;
  Object.assign(series, {
    starts_at_local: draft.startsAtLocal,
    weekdays: draft.weekdays,
    month_day: draft.monthDay,
    occurrence_count: draft.occurrenceCount,
    generated_through_local: draft.generatedThroughLocal,
  });
  if (scope === 'future') series.segment_start_local = chosen.original_start_local;
  const items = writtenVisits(args.p_occurrences);
  for (const item of items) {
    const row = visits.find((v) => v.original_start_local.slice(0, 16) === item.key);
    assert.ok(row);
    assert.equal(row.is_exception, false, 'an exception must not be written');
    Object.assign(row, { start_at: item.start, end_at: item.end });
  }
  return items.map((item) => item.local);
}

async function extend({ series, visits }: ReturnType<typeof seed>) {
  world.tables.planning_occurrences = visits.toReversed();
  const answer = await extendPlanningSeriesHorizon(seriesId);
  assert.ok(answer.success, JSON.stringify(answer));
  const args = world.rpcCalls.pop()?.args;
  if (!args) return [];
  assert.equal(args.p_expected_generated_through_local, series.generated_through_local);
  const items = writtenVisits(args.p_occurrences);
  const last = items.at(-1);
  assert.ok(last);
  series.generated_through_local = last.key;
  // A second extension reads only the newest regular visit.
  const source = visits[0];
  assert.ok(source);
  visits.push({ ...source, id: seriesId, original_start_local: last.key, start_at: last.start });
  return items.map(({ key, local }) => [key, local]);
}

for (const from of [0, 1]) {
  const state = seed([3, 10], weekly);
  await move(state, { plannedTime: '11:00' }, from);
  assert.deepEqual(
    await extend(state),
    [['2099-11-17T08:00', '2099-11-17T11:00']],
    'a time move adds only the next week with its original key',
  );
}
const twice = seed([3, 10], weekly);
assert.deepEqual(await move(twice, { plannedDate: '2099-11-04' }), ['2099-11-04T08:00', '2099-11-11T08:00']);
assert.deepEqual(await move(twice, { plannedDate: '2099-11-05' }), ['2099-11-05T08:00', '2099-11-12T08:00']);
assert.deepEqual(
  await extend(twice),
  [['2099-11-17T08:00', '2099-11-19T08:00']],
  'each move starts at the current weekday',
);

const weekdays = seed([2, 4], { ...weekly, weekdays: [0, 2] });
assert.deepEqual(
  await move(weekdays, { plannedDate: '2099-11-03' }),
  ['2099-11-03T08:00', '2099-11-05T08:00'],
  'Monday and Wednesday both shift',
);
assert.deepEqual(await extend(weekdays), [['2099-11-09T08:00', '2099-11-10T08:00']]);

const later = seed([3, 4]);
await move(later, { plannedDate: '2099-11-04' });
assert.deepEqual(
  await extend(later),
  [['2099-11-05T08:00', '2099-11-06T08:00']],
  'a daily move must not duplicate the last visit',
);
assert.equal(later.series.occurrence_count, 3, 'moving a whole unsplit series keeps its count');
const earlier = seed([3, 4], { occurrence_count: null, until_local_date: '2100-05-05' });
await move(earlier, { plannedDate: '2099-11-02' });
const first = await extend(earlier);
assert.deepEqual(first[0], ['2099-11-05T08:00', '2099-11-04T08:00'], 'moving backwards never reuses a key');
assert.deepEqual(first.at(-1), ['2100-05-04T08:00', '2100-05-03T08:00']);
assert.deepEqual(
  await extend(earlier),
  [
    ['2100-05-05T08:00', '2100-05-04T08:00'],
    ['2100-05-06T08:00', '2100-05-05T08:00'],
  ],
  'the next six months continue after the last planned date',
);

const monthly = seed([3], { recurrence_frequency: 'monthly', month_day: 3 });
await move(monthly, { plannedDate: '2099-11-04' });
assert.deepEqual(
  await extend(monthly),
  [['2099-12-03T08:00', '2099-12-04T08:00']],
  'a monthly move changes the day of the month',
);

const closed = seed([3, 4]);
await move(closed, { plannedDate: '2099-11-02' });
closed.series.segment_end_before_local = '2099-11-05T08:00:00';
assert.deepEqual(await extend(closed), [], 'a closed segment ends at the successor identity');

const allDay = seed([3], {
  time_kind: 'all_day',
  duration_minutes: null,
  duration_days: 1,
  starts_at_local: '2099-11-04T00:00:00',
  segment_start_local: '2099-11-03T00:00:00',
  generated_through_local: '2099-11-03T00:00:00',
});
const day = allDay.visits[0];
assert.ok(day);
Object.assign(day, {
  time_kind: 'all_day',
  original_start_local: '2099-11-03T00:00:00',
  start_at: null,
  end_at: null,
  start_date: '2099-11-04',
  end_date_exclusive: '2099-11-05',
});
const extended = await extendPlanningSeriesHorizon(seriesId);
assert.ok(extended.success);
const additions = world.rpcCalls.pop()?.args.p_occurrences;
assert.ok(Array.isArray(additions) && additions.length === 1 && isJsonRecord(additions[0]));
assert.deepEqual(
  [additions[0].originalStartLocal, additions[0].startDate],
  ['2099-11-04T00:00', '2099-11-05'],
  'an all-day extension reads the current date without an instant',
);

const daily = seed([3, 4, 5], {}, [4]);
const exception = daily.visits[1];
assert.ok(exception);
exception.status = 'scheduled';
assert.deepEqual(
  await move(daily, { plannedTime: '11:00' }),
  ['2099-11-03T11:00', '2099-11-05T11:00'],
  'an exception reserves its own day',
);
const cancelled = seed([3, 10, 17], weekly, [10]);
assert.deepEqual(
  await move(cancelled, { plannedDate: '2099-11-04' }),
  ['2099-11-04T08:00', '2099-11-18T08:00'],
  'a cancellation reserves its week',
);
const consecutive = seed([3, 4, 5, 6], {}, [4, 5]);
assert.deepEqual(
  await move(consecutive, { plannedTime: '11:00' }),
  ['2099-11-03T11:00', '2099-11-06T11:00'],
  'two exceptions reserve two places',
);

const tail = seed([3, 4, 5], {}, [5]);
await move(tail, { plannedDate: '2099-11-04' });
assert.deepEqual(
  await extend(tail),
  [['2099-11-06T08:00', '2099-11-07T08:00']],
  'the last exception still counts toward the horizon',
);
const split = seed([3, 4, 5, 6], {}, [4]);
assert.deepEqual(await move(split, { plannedTime: '11:00' }, 2), ['2099-11-05T11:00', '2099-11-06T11:00']);
assert.deepEqual(
  await extend(split),
  [['2099-11-07T08:00', '2099-11-07T11:00']],
  'a split counts earlier exceptions only once',
);

const repeatedSplit = seed([3, 4, 5, 6]);
await move(repeatedSplit, { plannedTime: '09:00' }, 1);
await move(repeatedSplit, { plannedTime: '10:00' }, 2);
assert.deepEqual(
  await extend(repeatedSplit),
  [['2099-11-07T08:00', '2099-11-07T10:00']],
  'a second split must not deduct the predecessor twice',
);

const rejoined = seed([3, 4, 5, 6]);
await move(rejoined, { plannedTime: '09:00' }, 1);
assert.equal(rejoined.series.occurrence_count, 4);
await move(rejoined, { plannedTime: '10:00' }, 2, 'series');
assert.equal(
  rejoined.series.occurrence_count,
  5,
  'a whole-series move from the successor keeps the final visit',
);
assert.deepEqual(await extend(rejoined), [['2099-11-07T08:00', '2099-11-07T10:00']]);

const limited = seed([3, 4, 5], { occurrence_count: null, until_local_date: '2099-11-05' }, [5]);
const chosen = limited.visits[0];
assert.ok(chosen);
assert.deepEqual(
  await reschedulePlanningSeries(chosen.id, 'series', { plannedDate: '2099-11-04' }),
  { success: false, error: 'invalid_recurrence' },
  'the last exception still needs a slot before the series ends',
);
assert.equal(world.rpcCalls.length, 0);
