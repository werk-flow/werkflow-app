// Feed the real save's dates and keys back into the real extension. No people, so an
// overlap warning cannot hide a duplicate. The in-memory database takes rows in table order.
import assert from 'node:assert/strict';
import {
  addLocalMonthsClamped,
  formatBerlinLocalDateTime,
  resolveBerlinWallTime,
} from '@werkflow/domain/berlin';
import { isJsonRecord } from '@/lib/supabase/json';
import { installActionWorld, ORGANIZATION_A, signInAs } from './action-boundary-world';

const world = installActionWorld({});
signInAs(world, 'buero');
const { reschedulePlanningSeries, extendPlanningSeriesHorizon } = await import('@/lib/planning/actions');
const seriesId = 'c6800000-0000-4000-8000-000000000001';
const weekly = { recurrence_frequency: 'weekly', weekdays: [1] };
type Row = Record<string, unknown>;

// Numbers are days in November 2099. Day 3 is a Tuesday.
function seed(days: (number | string)[], settings: Row = {}, exceptions: (number | string)[] = []) {
  const visits = days.map((day, index) => {
    const date = typeof day === 'string' ? day : '2099-11-' + String(day).padStart(2, '0');
    const start = resolveBerlinWallTime(date + 'T08:00');
    assert.ok(start);
    return {
      id: 'c6800000-0000-4000-8000-0000000000' + String(index + 2).padStart(2, '0'),
      organization_id: ORGANIZATION_A,
      series_id: seriesId,
      series_lineage_id: seriesId,
      version: 1,
      assignments: [],
      job_id: null,
      time_kind: 'timed',
      original_start_local: date + 'T08:00:00',
      start_at: start.instant.toISOString(),
      end_at: new Date(start.instant.getTime() + 3_600_000).toISOString(),
      start_date: null,
      end_date_exclusive: null,
      is_exception: exceptions.includes(day),
      status: exceptions.includes(day) ? 'cancelled' : 'scheduled',
    };
  });
  const series: Row = {
    id: seriesId,
    lineage_id: seriesId,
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
    until_local_date: draft.untilLocalDate,
    generated_through_local: draft.generatedThroughLocal,
  });
  const items = writtenVisits(args.p_occurrences);
  series.segment_start_local = scope === 'future' ? chosen.original_start_local : items[0]?.key;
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
  world.tables.planning_occurrences = visits;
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

const fifteenth = { recurrence_frequency: 'monthly', month_day: 15 };
const winter = seed(['2099-01-15', '2099-02-15', '2099-03-15'], fifteenth);
assert.deepEqual(
  await move(winter, { plannedDate: '2099-03-15' }, 1, 'series'),
  ['2099-02-15T08:00', '2099-03-15T08:00', '2099-04-15T08:00'],
  'moving February to March keeps the selected day across a short month',
);
assert.deepEqual(await extend(winter), [['2099-04-14T08:00', '2099-05-15T08:00']]);

const mixed = seed([3, 10, 17], weekly);
await move(mixed, { plannedDate: '2099-11-09' }, 1);
assert.deepEqual(
  await move(mixed, { plannedTime: '11:00' }, 1, 'series'),
  ['2099-11-03T11:00', '2099-11-09T11:00', '2099-11-16T11:00'],
  'changing the time from the Monday segment keeps the earlier Tuesday',
);
assert.deepEqual(await extend(mixed), [['2099-11-24T08:00', '2099-11-23T11:00']]);

const spring = seed(['2099-03-15', '2099-04-15', '2099-05-15'], fifteenth);
assert.deepEqual(
  await move(spring, { plannedDate: '2099-03-31' }),
  ['2099-03-31T08:00', '2099-04-30T08:00', '2099-05-31T08:00'],
  'only April clamps to the 30th',
);
await move(spring, { plannedTime: '11:00' }, 1, 'series');
assert.equal(spring.series.month_day, 31, 'changing the time from April 30 keeps the rule on the 31st');
assert.deepEqual(await extend(spring), [['2099-07-15T08:00', '2099-07-31T11:00']]);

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

const sameMonth = seed(['2099-01-15', '2099-02-15'], fifteenth);
await move(sameMonth, { plannedDate: '2099-01-20' }, 1);
assert.deepEqual(
  await move(sameMonth, { plannedTime: '10:00' }, 1, 'series'),
  ['2099-01-15T10:00', '2099-01-20T10:00'],
  'a time edit keeps two different days in January',
);
const chosen = sameMonth.visits[1];
assert.ok(chosen);
assert.deepEqual(
  await reschedulePlanningSeries(chosen.id, 'series', { plannedDate: '2099-02-20' }),
  { success: false, error: 'invalid_recurrence' },
  'a monthly move cannot put two visits on February 20',
);
assert.equal(world.rpcCalls.length, 0);

const limited = seed([3, 4, 5], { occurrence_count: null, until_local_date: '2099-11-05' }, [5]);
assert.deepEqual(
  await move(limited, { plannedDate: '2099-11-05' }),
  ['2099-11-05T08:00', '2099-11-06T08:00'],
  'the series end limits new visits without blocking a move of saved visits',
);
assert.deepEqual(await extend(limited), []);
await move(limited, { plannedDate: '2099-11-07' });
assert.equal(limited.series.until_local_date, '2099-11-07', 'a move past the end keeps the new start valid');
assert.deepEqual(await extend(limited), []);
const firstLimited = limited.visits[0];
assert.ok(firstLimited);
assert.deepEqual(
  await reschedulePlanningSeries(firstLimited.id, 'series', { plannedDate: '2097-11-05' }),
  { success: false, error: 'invalid_recurrence' },
  'a move cannot put the series end more than 731 days after the start',
);
assert.equal(world.rpcCalls.length, 0);

const firstException = seed(
  Array.from({ length: 19 }, (_, month) => addLocalMonthsClamped('2099-01-03', month)),
  { recurrence_frequency: 'monthly', month_day: 3 },
);
const january = firstException.visits[0];
assert.ok(january);
january.is_exception = true;
await move(firstException, { plannedTime: '10:00' }, 1, 'series');
assert.equal(firstException.series.occurrence_count, 19, 'a whole series starts at the first movable visit');
await move(firstException, { plannedTime: '11:00' }, 0, 'future');
assert.deepEqual(
  { count: firstException.series.occurrence_count, additions: await extend(firstException) },
  { count: 20, additions: [['2100-08-03T08:00', '2100-08-03T11:00']] },
  'a future edit counts the selected exception and keeps the final visit exactly once',
);

const alternateMonths = seed(['2100-03-03', '2100-05-03', '2100-07-03'], {
  recurrence_frequency: 'monthly',
  recurrence_interval: 2,
  month_day: 3,
});
await move(alternateMonths, { plannedDate: '2100-06-03' }, 1);
await move(alternateMonths, { plannedTime: '11:00' }, 1, 'series');
assert.deepEqual(
  await extend(alternateMonths),
  [['2100-09-02T08:00', '2100-10-03T11:00']],
  'a whole-series time edit keeps the shifted two-month interval of the successor',
);

const alternateDays = seed(['2101-04-29', '2101-05-01', '2101-05-03'], { recurrence_interval: 2 });
await move(alternateDays, { plannedDate: '2101-05-02' }, 1);
await move(alternateDays, { plannedTime: '11:00' }, 1, 'series');
assert.deepEqual(
  await extend(alternateDays),
  [['2101-05-05T08:00', '2101-05-06T11:00']],
  'a whole-series time edit keeps the shifted two-day interval of the successor',
);

const fortnight = seed(['2101-04-23', '2101-04-24', '2101-05-07'], {
  ...weekly,
  recurrence_interval: 2,
  weekdays: [5, 6],
});
await move(fortnight, { plannedDate: '2101-04-24' });
assert.deepEqual(
  await extend(fortnight),
  [['2101-05-08T08:00', '2101-05-09T08:00']],
  'a fortnightly weekend moved forward one day keeps Monday with Sunday and its original Sunday key',
);

const legacy = seed([3, 10, 17], weekly);
const cancelledVisit = legacy.visits[1];
assert.ok(cancelledVisit);
cancelledVisit.status = 'cancelled';
assert.deepEqual(
  await move(legacy, { plannedTime: '11:00' }),
  ['2099-11-03T11:00', '2099-11-17T11:00'],
  'a cancellation without the exception flag is never a move target',
);

for (const until of ['2101-08-15', null]) {
  const bimonthly = seed(
    Array.from({ length: 10 }, (_, index) => addLocalMonthsClamped('2099-08-15', 2 * index)),
    { ...fifteenth, recurrence_interval: 2, occurrence_count: until ? null : 11, until_local_date: until },
  );
  const moved = await move(bimonthly, { plannedDate: '2099-08-31' });
  assert.equal(moved.at(-1), '2101-02-28T08:00');
  assert.deepEqual(
    await extend(bimonthly),
    until ? [] : [['2101-08-18T08:00', '2101-08-31T08:00']],
    'the eleventh visit reaches the next 31st only if the series has not ended',
  );
  assert.deepEqual(await extend(bimonthly), [], 'an extension stops at the count or end date');
}
