import { expect, test } from 'bun:test';
import fc from 'fast-check';
import { INVENTORY_UNITS } from '@/lib/inventory/units';
import { billedQuantity } from './billed-quantity';
import { parseQuantity } from './draft-form';

// Property test (docs/technical/testing.md, "Property tests"). The rule comes from
// docs/features/commercial-and-finance.md, "Invoice drafts": a position has a quantity with up to
// three decimals, negative for a credit, and a unit from the inventory unit list. The invoice's page
// and the list's preview state both in one text.

test('a billed quantity reads back as the stored one and names its unit', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: -99_999_999, max: 99_999_999 }).filter((thousandths) => thousandths !== 0),
      fc.constantFrom(...INVENTORY_UNITS),
      (thousandths, unit) => {
        // As `numeric(12,3)` returns it: „1.500“.
        const text = billedQuantity({ quantity: (thousandths / 1000).toFixed(3), unit: unit.code });
        expect(text.endsWith(` ${unit.shortLabel}`)).toBe(true);
        const shown = parseQuantity(text.slice(0, -unit.shortLabel.length - 1));
        expect(Number(shown)).toBe(thousandths / 1000);
      },
    ),
  );
});
