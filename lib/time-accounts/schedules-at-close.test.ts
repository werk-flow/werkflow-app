import { expect, test } from 'bun:test';
import { schedulesBefore } from './schedules-at-close';

// docs/features/time-tracking.md, "Closed periods": a late Wochenplan change is compared with the
// plans the month was prepared with. The entries have the shape add_, update_ and
// delete_work_schedule write (supabase/tests/personnel_history_writes.sql).

const week = (minutes: number) => [...Array<number>(5).fill(minutes), 0, 0];
const version = (valid_from: string, minutes: number) => ({
  valid_from,
  day_minutes: week(minutes),
  weekly_minutes: 5 * minutes,
  note: null,
});
const kept = { id: 'kept', validFrom: '2020-01-01', dayMinutes: week(480) };
const now = { id: 'plan', validFrom: '2026-06-15', dayMinutes: week(360) };
const keptOnly = [kept];
const withPlan = (validFrom: string, minutes: number) => [kept, { validFrom, dayMinutes: week(minutes) }];

const added = { schedule_id: 'plan', ...version('2026-06-15', 360) };
const correct = (before: ReturnType<typeof version>, after: ReturnType<typeof version>) => ({
  schedule_id: 'plan',
  before,
  after,
});
const removed = { schedule_id: 'plan', deleted: version('2026-06-15', 360) };

test.each<[string, (typeof now)[], unknown[], ReturnType<typeof withPlan> | null]>([
  ['no entry', [kept, now], [], [kept, now]],
  ['an added plan', [kept, now], [added], keptOnly],
  [
    'a corrected plan',
    [kept, now],
    [correct(version('2026-06-08', 420), version('2026-06-15', 360))],
    withPlan('2026-06-08', 420),
  ],
  ['a deleted plan', keptOnly, [removed], withPlan('2026-06-15', 360)],
  [
    'two corrections',
    [kept, now],
    [
      correct(version('2026-06-01', 240), version('2026-06-08', 420)),
      correct(version('2026-06-08', 420), version('2026-06-15', 360)),
    ],
    withPlan('2026-06-01', 240),
  ],
  ['a plan added and deleted since', keptOnly, [added, removed], keptOnly],
  ['an entry without its plan', [kept, now], [added, version('2026-06-15', 360)], null],
  ['an entry with a missing weekday', [kept, now], [{ ...added, day_minutes: [360] }], null],
  [
    'a correction whose earlier version cannot be read',
    [kept, now],
    [{ schedule_id: 'plan', before: { valid_from: '2026-06-41' }, after: version('2026-06-15', 360) }],
    null,
  ],
])('%s', (_name, current, entries, expected) => {
  expect(schedulesBefore(current, entries)).toEqual(expected);
});
