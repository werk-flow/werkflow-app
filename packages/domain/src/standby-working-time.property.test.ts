import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';

import { standbyIsWorkingTime } from './standby-working-time';

// Property test (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// „Standby rule“: standby on site always counts.

describe('whether a standby is working time', () => {
  test('always counts standby on site, and other standby exactly where the rule counts it', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('on_site', 'remote', 'unspecified', undefined),
        fc.boolean(),
        (context, counts) => {
          expect(standbyIsWorkingTime(context, counts)).toBe(context === 'on_site' || counts);
        },
      ),
    );
  });
});
