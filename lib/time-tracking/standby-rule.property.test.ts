import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';

import {
  standbyCountsOn,
  standbyIsWorkingTime,
  toStandbyRuleVersions,
  zeitkontoFollowsStandbyRule,
  type StandbyRuleVersion,
} from './standby-rule';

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

/** Whether no two versions share a start and a recording instant: then the read order cannot matter. */
function distinctOrderingKeys(versions: readonly StandbyRuleVersion[]): boolean {
  return (
    new Set(versions.map((version) => `${version.effectiveFrom}|${version.recordedAt}`)).size ===
    versions.length
  );
}

/**
 * The days the database checks a stored standby credit, as
 * app_private.standby_credit_checked_on reads them: from the start of the
 * organization's first Admin switch on.
 */
function databaseChecksStandbyCredit(versions: readonly StandbyRuleVersion[], day: string): boolean {
  return versions.some((version) => !version.carriedOver && version.effectiveFrom <= day);
}

describe('The standby rule', () => {
  test('lets a day follow the switch in force on it, in whatever order the switches are read', () => {
    fc.assert(
      fc.property(fc.array(versionArbitrary, { maxLength: 6 }), dayArbitrary, (versions, day) => {
        expect(standbyCountsOn(versions, day)).toBe(oracle(versions, day));
        // An exact tie resolves by the readers' order, so only distinct keys may come in any order.
        if (distinctOrderingKeys(versions))
          expect(standbyCountsOn([...versions].reverse(), day)).toBe(oracle(versions, day));
      }),
    );
  });

  test('of two switches with the same start and recording instant, takes the last in database id order', () => {
    const tie = {
      effective_from: '2026-12-01',
      recorded_at: '2026-12-03T08:00:00+00:00',
      carried_over: false,
    };
    const offThenOn = toStandbyRuleVersions([
      { ...tie, counts_as_working_time: false },
      { ...tie, counts_as_working_time: true },
    ]);
    expect(standbyCountsOn(offThenOn, '2026-12-01'), 'the last row by id lost an exact tie').toBe(true);
    const onThenOff = toStandbyRuleVersions([
      { ...tie, counts_as_working_time: true },
      { ...tie, counts_as_working_time: false },
    ]);
    expect(standbyCountsOn(onThenOff, '2026-12-01'), 'the last row by id lost an exact tie').toBe(false);
  });

  test('credits standby by the rule on every day the database checks the stored credit', () => {
    fc.assert(
      fc.property(fc.array(versionArbitrary, { maxLength: 6 }), dayArbitrary, (versions, day) => {
        if (databaseChecksStandbyCredit(versions, day))
          expect(
            zeitkontoFollowsStandbyRule(versions, day),
            'the database checks a day the app credits by weight',
          ).toBe(true);
        // An organization from before the rule: the app and the database both start at its first switch.
        if (versions.some((version) => version.carriedOver))
          expect(zeitkontoFollowsStandbyRule(versions, day)).toBe(databaseChecksStandbyCredit(versions, day));
      }),
    );
  });

  test('agrees with the database on the cases of supabase/tests/standby_working_time_rules.sql', () => {
    const carriedOver = {
      effective_from: '1970-01-01',
      counts_as_working_time: true,
      recorded_at: '2026-12-03T06:00:00+00:00',
      carried_over: true,
    };
    const switchFromMay = (counts: boolean) => ({
      effective_from: '2026-05-01',
      counts_as_working_time: counts,
      recorded_at: '2026-12-03T07:00:00+00:00',
      carried_over: false,
    });
    // [case, rows, day, the database checks, the app credits by the rule]; each switch changes the value.
    const cases = [
      ['an organization without any switch', [], '2026-06-10', false, true],
      ['a new organization before its first switch', [switchFromMay(true)], '2026-04-30', false, true],
      ['a new organization from its first switch', [switchFromMay(true)], '2026-05-01', true, true],
      ['an older organization without a switch', [carriedOver], '2026-06-10', false, false],
      [
        'an older organization before its first switch',
        [carriedOver, switchFromMay(false)],
        '2026-04-30',
        false,
        false,
      ],
      [
        'an older organization after its first switch',
        [carriedOver, switchFromMay(false)],
        '2026-06-10',
        true,
        true,
      ],
    ] as const;
    for (const [name, rows, day, checks, follows] of cases) {
      const versions = toStandbyRuleVersions(rows);
      expect(databaseChecksStandbyCredit(versions, day), name).toBe(checks);
      expect(zeitkontoFollowsStandbyRule(versions, day), name).toBe(follows);
    }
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
