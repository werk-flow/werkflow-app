import { expect, test } from 'bun:test';
import fc from 'fast-check';
import { addLocalDays } from '@werkflow/domain/berlin';
import { isMaintenanceDueForAufgaben } from './overdue';

test('an open due item remains in Aufgaben exactly through the organization’s inclusive Berlin-day window', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 2020, max: 2040 }),
      fc.integer({ min: 1, max: 12 }),
      fc.integer({ min: 1, max: 28 }),
      fc.integer({ min: 1, max: 90 }),
      fc.integer({ min: -500, max: 120 }),
      (year, month, day, days, offset) => {
        const today = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        expect(
          isMaintenanceDueForAufgaben({ dueDate: addLocalDays(today, offset), status: 'open' }, today, days),
        ).toBe(offset <= days);
      },
    ),
  );
});
