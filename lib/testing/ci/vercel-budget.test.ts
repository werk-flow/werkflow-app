// Staging pauses before Vercel's builds use up the plan's monthly credit, and never on numbers that
// are missing, late or incomplete. Every amount is invented: this repository is public.
import { expect, test } from 'bun:test';
import { type Charge, parseBuildStarts, parseCharge, withinBuildBudget } from './vercel-budget';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const at = (iso: string) => Date.parse(iso);

const JANUARY = { periodStart: at('2027-01-05T08:00Z'), periodEnd: at('2027-02-05T08:00Z') };
const FEBRUARY = { periodStart: at('2027-02-05T08:00Z'), periodEnd: at('2027-03-05T08:00Z') };

type Period = typeof JANUARY;

/** `days` charge days of `period` from its first: what the app's builds and everything else cost on each. */
function chargeDays(period: Period, days: number, builds: number, others: number): Charge[] {
  return Array.from({ length: days }, (_, day) => {
    const start = period.periodStart + day * DAY;
    const row = { ...period, start, end: start + DAY };
    return [
      { ...row, cost: builds, appBuild: true },
      { ...row, cost: others, appBuild: false },
    ];
  }).flat();
}

/** Two app builds a day, at 05:00 and 17:00 UTC, on the nine days before `now`. */
const twoBuildsADay = (now: number) =>
  Array.from({ length: 18 }, (_, build) => now - (build + 0.5) * 12 * HOUR);

test('staging builds while the credit covers two builds and the other costs on every day left', () => {
  // 10 days cost 0.40 each, so 16.00 are left for 21 days: 0.76 a day.
  const now = JANUARY.periodStart + 10 * DAY + HOUR;
  expect(withinBuildBudget(chargeDays(JANUARY, 10, 0.3, 0.1), twoBuildsADay(now), now)).toBe(true);
});

test('staging pauses when two builds a day no longer fit, and builds again once they do', () => {
  // 10 days cost 0.90 each, so 11.00 are left for 21 days: 0.52 a day, less than the 0.90 it takes.
  const early = JANUARY.periodStart + 10 * DAY + HOUR;
  const spent = chargeDays(JANUARY, 10, 0.8, 0.1);
  expect(withinBuildBudget(spent, twoBuildsADay(early), early)).toBe(false);

  // Ten days later with the release's build alone (0.40) the same credit covers the 11 days left at 0.55.
  const later = JANUARY.periodStart + 25 * DAY + HOUR;
  const paused = chargeDays(JANUARY, 25, 0.2, 0).filter(({ start }) => start >= early - HOUR);
  const releases = twoBuildsADay(later).filter((_, build) => build % 2 === 0);
  expect(withinBuildBudget([...spent, ...paused], releases, later)).toBe(true);
});

test('an answer of a million charges still gives a verdict', () => {
  const now = JANUARY.periodStart + 10 * DAY + HOUR;
  const charges = chargeDays(JANUARY, 10, 0.3, 0.1);
  const parts = Array.from({ length: 1_000_000 }, (_, part) => {
    const charge = charges[part % charges.length];
    if (!charge) throw new Error('No charge.');
    return { ...charge, cost: charge.cost / (1_000_000 / charges.length) };
  });
  expect(withinBuildBudget(parts, twoBuildsADay(now), now)).toBe(true);
});

test('other costs that grow leave less for builds', () => {
  const now = JANUARY.periodStart + 10 * DAY + HOUR;
  // The builds alone would fit: 17.00 minus the others leave 0.30 a day for them.
  expect(withinBuildBudget(chargeDays(JANUARY, 10, 0.3, 0.5), twoBuildsADay(now), now)).toBe(false);
  expect(withinBuildBudget(chargeDays(JANUARY, 10, 0.3, 0.2), twoBuildsADay(now), now)).toBe(true);
});

test('the first day of a period counts from the full credit, with the last period’s averages', () => {
  const now = FEBRUARY.periodStart + 9 * HOUR;
  // The last period used far more than its credit. None of it counts against the new one.
  const fits = chargeDays(JANUARY, 31, 0.5, 0.2);
  expect(withinBuildBudget([...fits, ...chargeDays(JANUARY, 5, 9, 9)], twoBuildsADay(now), now)).toBe(true);
  // 20.00 over 28 days are 0.71 a day.
  expect(withinBuildBudget(chargeDays(JANUARY, 31, 0.5, 0.25), twoBuildsADay(now), now)).toBe(false);
  // The day's own first charges arrive under the new period and leave the averages alone.
  const today = chargeDays(FEBRUARY, 1, 0.3, 0.1);
  expect(withinBuildBudget([...fits, ...today], twoBuildsADay(now), now)).toBe(true);
});

test('the last day of a period needs credit for one more day', () => {
  const now = JANUARY.periodEnd - 7 * HOUR;
  const spend = (perDay: number) => chargeDays(JANUARY, 30, perDay, 0);
  // 0.64 a day leave 0.80 for the last one, and 0.65 leave 0.50.
  expect(withinBuildBudget(spend(0.64), twoBuildsADay(now), now)).toBe(true);
  expect(withinBuildBudget(spend(0.65), twoBuildsADay(now), now)).toBe(false);
});

test('a day that just ended still needs its credit until its charges arrive', () => {
  // 10 days at 0.65 leave 13.50 for 21 days, 0.64 each. After the eleventh day without its charges
  // the same credit has the same days to cover.
  const charges = chargeDays(JANUARY, 10, 0.65, 0);
  const ended = JANUARY.periodStart + 11 * DAY + HOUR / 2;
  expect(withinBuildBudget(charges, twoBuildsADay(ended), ended)).toBe(false);
});

test('the day with 25 hours in Los Angeles counts as one of the days left', () => {
  const period = { periodStart: at('2027-11-05T07:00Z'), periodEnd: at('2027-12-05T08:00Z') };
  const october = { periodStart: at('2027-10-05T07:00Z'), periodEnd: period.periodStart };
  const now = period.periodStart + DAY + HOUR / 2;
  // 19.34 are left for the 29 days from 6 November: 0.667 each. Over 30 days it would be 0.645.
  const charges = [...chargeDays(october, 31, 0.66, 0), ...chargeDays(period, 1, 0.66, 0)];
  expect(withinBuildBudget(charges, twoBuildsADay(now), now)).toBe(true);
});

test('the averages cover exactly seven charge days, also when one has 25 hours in Los Angeles', () => {
  const period = { periodStart: at('2027-11-05T07:00Z'), periodEnd: at('2027-12-05T08:00Z') };
  const now = at('2027-11-14T09:00Z');
  // The third charge day, 7 November, ends at 08:00 UTC instead of 07:00. One day has a costly extra.
  const withExtraOn = (extraDay: number) =>
    chargeDays(period, 9, 0.4, 0.1).map((charge) => {
      const day = (charge.start - period.periodStart) / DAY;
      return {
        ...charge,
        start: charge.start + (day > 2 ? HOUR : 0),
        end: charge.end + (day >= 2 ? HOUR : 0),
        cost: day === extraDay && !charge.appBuild ? 1.5 : charge.cost,
      };
    });
  // 14.10 are left for 21 days: 0.67 a day against 0.50 without the extra and 0.70 with it.
  expect(withinBuildBudget(withExtraOn(1), twoBuildsADay(now), now)).toBe(true);
  expect(withinBuildBudget(withExtraOn(2), twoBuildsADay(now), now)).toBe(false);
});

test('missing, late or incomplete numbers give no verdict', () => {
  const now = JANUARY.periodStart + 10 * DAY + HOUR;
  const charges = chargeDays(JANUARY, 10, 0.3, 0.1);
  const builds = twoBuildsADay(now);
  expect(() => withinBuildBudget([], builds, now)).toThrow('missing or late');
  expect(() => withinBuildBudget(charges, builds, now + DAY + HOUR)).toThrow('missing or late');
  // A day without any charge would look free, in the averages and in what the period has used.
  for (const missing of [6, 1, 0]) {
    const withoutADay = charges.filter(({ start }) => start !== JANUARY.periodStart + missing * DAY);
    expect(() => withinBuildBudget(withoutADay, builds, now), String(missing)).toThrow('missing or late');
  }
  expect(() => withinBuildBudget(charges, [], now)).toThrow('do not fit the builds');
  const withoutBuilds = charges.filter(({ appBuild }) => !appBuild);
  expect(() => withinBuildBudget(withoutBuilds, builds, now)).toThrow('do not fit the builds');
  const fullPage = Array.from({ length: 100 }, (_, build) => now - build * HOUR);
  expect(() => withinBuildBudget(charges, fullPage, now)).toThrow('cut off');
  expect(() => withinBuildBudget(charges, builds, NaN)).toThrow();
});

const row = {
  ChargeCategory: 'Usage',
  ChargePeriodStart: '2027-01-05T08:00:00.000Z',
  ChargePeriodEnd: '2027-01-06T08:00:00.000Z',
  BillingPeriodStart: '2027-01-05T08:00:00.000Z',
  BillingPeriodEnd: '2027-02-05T08:00:00.000Z',
  ServiceName: 'Build CPU Minutes',
  EffectiveCost: 0.25,
  BilledCost: 0,
  Tags: { ProjectId: 'prj_h5ZIXgvJqyy4A7Qqy8Z0j9Ovo86R' },
};

test('a charge counts its cost before the credit, and only the app’s build minutes as builds', () => {
  const charge = {
    ...JANUARY,
    start: at('2027-01-05T08:00Z'),
    end: at('2027-01-06T08:00Z'),
    cost: 0.25,
    appBuild: true,
  };
  expect(parseCharge(JSON.stringify(row))).toEqual(charge);
  expect(parseCharge(JSON.stringify({ ...row, EffectiveCost: '0.25' }))).toEqual(charge);
  for (const other of [
    { ServiceName: 'Fluid Active CPU' },
    { Tags: { ProjectId: 'prj_website' } },
    { Tags: null },
  ])
    expect(parseCharge(JSON.stringify({ ...row, ...other }))).toEqual({ ...charge, appBuild: false });
  // The plan's fee arrives as a purchase, spread over the days.
  expect(parseCharge(JSON.stringify({ ...row, ChargeCategory: 'Purchase' }))).toBeNull();
});

test('a charge or a deployment that Vercel changed the shape of is an error, never a zero', () => {
  for (const change of [
    { EffectiveCost: null },
    { EffectiveCost: '' },
    { EffectiveCost: 'n/a' },
    { ChargePeriodEnd: undefined },
    { BillingPeriodEnd: 'soon' },
    { ChargeCategory: undefined },
  ])
    expect(() => parseCharge(JSON.stringify({ ...row, ...change })), JSON.stringify(change)).toThrow();
  expect(() => parseCharge('[]')).toThrow();
  expect(() => parseCharge('<html>')).toThrow();

  expect(parseBuildStarts({ deployments: [{ created: 1, buildingAt: 2 }, { created: 3 }] })).toEqual([2, 3]);
  for (const answer of [null, {}, { deployments: {} }, { deployments: [{}] }, { deployments: ['x'] }])
    expect(() => parseBuildStarts(answer), JSON.stringify(answer)).toThrow();
});
