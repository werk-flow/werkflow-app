import { describe, expect, test } from 'bun:test';

import {
  standbyCountsOn,
  standbyIsWorkingTime,
  toStandbyRuleVersions,
  zeitkontoFollowsStandbyRule,
} from './standby-rule';

// The organization's standby rule (docs/features/time-tracking.md, „Standby rule“).

const switchOff = { effective_from: '2026-12-01', counts_as_working_time: false, carried_over: false };
const carriedOver = {
  effective_from: '1970-01-01',
  counts_as_working_time: true,
  recorded_at: '2026-12-03T06:20:50+00:00',
  carried_over: true,
};

describe('the standby rule on a day', () => {
  test('counts no standby without a switch: the default of a new organization', () => {
    expect(standbyCountsOn([], '2026-12-03')).toBe(false);
  });

  test('keeps the carried-over rule until the switch, and the switch from its start date', () => {
    const versions = toStandbyRuleVersions([
      { ...switchOff, recorded_at: '2026-12-03T07:00:00+00:00', carried_over: false },
      carriedOver,
    ]);
    expect(standbyCountsOn(versions, '2026-11-30')).toBe(true);
    expect(standbyCountsOn(versions, '2026-12-01')).toBe(false);
    expect(standbyCountsOn(versions, '2027-01-15')).toBe(false);
  });

  test('takes the later recorded switch of two with the same start date', () => {
    const versions = toStandbyRuleVersions([
      {
        effective_from: '2026-12-01',
        counts_as_working_time: true,
        recorded_at: '2026-12-03T08:00:00+00:00',
        carried_over: false,
      },
      { ...switchOff, recorded_at: '2026-12-03T07:00:00+00:00', carried_over: false },
    ]);
    expect(standbyCountsOn(versions, '2026-12-01')).toBe(true);
  });

  test('a switch planned for later leaves the days before it alone', () => {
    const versions = toStandbyRuleVersions([
      carriedOver,
      {
        ...switchOff,
        effective_from: '2027-01-01',
        recorded_at: '2026-12-03T07:00:00+00:00',
        carried_over: false,
      },
    ]);
    expect(standbyCountsOn(versions, '2026-12-31')).toBe(true);
    expect(standbyCountsOn(versions, '2027-01-01')).toBe(false);
  });
});

describe('whether a standby is working time', () => {
  test('on site (Bereitschaftsdienst) always is, whatever the rule says', () => {
    expect(standbyIsWorkingTime('on_site', false)).toBe(true);
    expect(standbyIsWorkingTime('on_site', true)).toBe(true);
  });

  test('away from the site, without a place or from a legacy entry, only where the rule counts it', () => {
    for (const context of ['remote', 'unspecified', undefined] as const) {
      expect(standbyIsWorkingTime(context, false)).toBe(false);
      expect(standbyIsWorkingTime(context, true)).toBe(true);
    }
  });
});

describe('whether the rule decides the Zeitkonto', () => {
  test('always for an organization created with the rule', () => {
    expect(zeitkontoFollowsStandbyRule([], '2026-12-03')).toBe(true);
  });

  test('for an older organization only from its first switch on: before, its credit rules stand', () => {
    expect(zeitkontoFollowsStandbyRule(toStandbyRuleVersions([carriedOver]), '2026-12-03')).toBe(false);
    const switched = toStandbyRuleVersions([
      carriedOver,
      { ...switchOff, recorded_at: '2026-12-03T07:00:00+00:00' },
    ]);
    expect(zeitkontoFollowsStandbyRule(switched, '2026-11-30')).toBe(false);
    expect(zeitkontoFollowsStandbyRule(switched, '2026-12-01')).toBe(true);
  });
});

describe('the order of two switches with the same start', () => {
  test('compares recording instants as times, whatever their fractional digits', () => {
    // The database writes 08:00:00 without and 08:00:00.01 with a fraction; as text the first sorts later.
    const versions = toStandbyRuleVersions([
      { ...switchOff, counts_as_working_time: true, recorded_at: '2026-12-03T08:00:00.01+00:00' },
      { ...switchOff, recorded_at: '2026-12-03T08:00:00+00:00' },
    ]);
    expect(standbyCountsOn(versions, '2026-12-01')).toBe(true);
  });
});
