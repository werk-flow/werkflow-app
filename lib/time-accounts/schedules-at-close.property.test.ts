import { expect, test } from 'bun:test';
import fc from 'fast-check';
import { schedulesBefore } from './schedules-at-close';

// Property test (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Closed periods": whatever the office added, corrected and deleted after the close, its history
// gives back the Wochenpläne the month was prepared with.

type Plan = { id: string; validFrom: string; dayMinutes: number[] };

const plan = fc.record({
  id: fc.constantFrom('a', 'b', 'c', 'd'),
  validFrom: fc.constantFrom('2020-01-01', '2026-05-11', '2026-06-15', '2026-08-01'),
  dayMinutes: fc.array(fc.nat(720), { minLength: 7, maxLength: 7 }),
});
const versionOf = ({ validFrom, dayMinutes }: Plan) => ({ valid_from: validFrom, day_minutes: dayMinutes });
const byId = (left: Plan, right: Plan) => left.id.localeCompare(right.id);
const bare = ({ validFrom, dayMinutes }: Omit<Plan, 'id'>) => JSON.stringify([validFrom, dayMinutes]);

test('the entries of late changes give back the plans before them', () => {
  fc.assert(
    fc.property(
      fc.uniqueArray(plan, { selector: ({ id }) => id }),
      fc.array(fc.record({ target: plan, remove: fc.boolean() }), { maxLength: 8 }),
      (atClose, changes) => {
        const now = new Map(atClose.map((one) => [one.id, one]));
        const entries = changes.flatMap(({ target, remove }): object[] => {
          const before = now.get(target.id);
          if (remove) {
            now.delete(target.id);
            return before ? [{ schedule_id: target.id, deleted: versionOf(before) }] : [];
          }
          now.set(target.id, target);
          return before
            ? [{ schedule_id: target.id, before: versionOf(before), after: versionOf(target) }]
            : [{ schedule_id: target.id, ...versionOf(target) }];
        });
        const found = schedulesBefore([...now.values()].sort(byId), entries);
        expect(found?.map(bare).sort()).toEqual(atClose.map(bare).sort());
      },
    ),
  );
});
