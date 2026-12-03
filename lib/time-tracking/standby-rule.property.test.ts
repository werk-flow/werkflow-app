import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';

import { standbyCountsOn, standbyIsWorkingTime, type StandbyRuleVersion } from './standby-rule';

// Property tests (docs/technical/testing.md, "Property tests"). The rule comes from
// docs/features/time-tracking.md, „Standby rule“: a day follows the switch with the latest start
// on or before it, the later recorded one of two on the same start; before any switch standby
// without a call-out does not count; a switch never moves a day before its start; standby on
// site always counts.

const dayArbitrary = fc
  .integer({ min: Date.UTC(2025, 0, 1), max: Date.UTC(2028, 0, 1) })
  .map((ms) => new Date(ms).toISOString().slice(0, 10));

const versionArbitrary: fc.Arbitrary<StandbyRuleVersion> = fc.record({
  effectiveFrom: dayArbitrary,
  countsAsWorkingTime: fc.boolean(),
  recordedAt: fc
    .integer({ min: Date.UTC(2025, 0, 1), max: Date.UTC(2028, 0, 1) })
    .map((ms) => new Date(ms).toISOString()),
  carriedOver: fc.boolean(),
});

/** The rule read off the versions without the module: the last one in force by start, then recording. */
function oracle(versions: readonly StandbyRuleVersion[], day: string): boolean {
  let inForce: StandbyRuleVersion | undefined;
  for (const version of versions) {
    if (version.effectiveFrom > day) continue;
    if (
      !inForce ||
      version.effectiveFrom > inForce.effectiveFrom ||
      (version.effectiveFrom === inForce.effectiveFrom && version.recordedAt >= inForce.recordedAt)
    )
      inForce = version;
  }
  return inForce?.countsAsWorkingTime ?? false;
}

describe('The standby rule', () => {
  test('lets a day follow the switch in force on it, in whatever order the switches are read', () => {
    fc.assert(
      fc.property(fc.array(versionArbitrary, { maxLength: 6 }), dayArbitrary, (versions, day) => {
        expect(standbyCountsOn(versions, day)).toBe(oracle(versions, day));
        expect(standbyCountsOn([...versions].reverse(), day)).toBe(oracle(versions, day));
      }),
    );
  });

  test('never moves a day before a switch’s start', () => {
    fc.assert(
      fc.property(
        fc.array(versionArbitrary, { maxLength: 6 }),
        versionArbitrary,
        dayArbitrary,
        (versions, change, day) => {
          fc.pre(day < change.effectiveFrom);
          expect(standbyCountsOn([...versions, change], day)).toBe(standbyCountsOn(versions, day));
        },
      ),
    );
  });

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
