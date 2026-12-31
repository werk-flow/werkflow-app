// Whether the billing period's credit still covers a staging build and a release a day
// (docs/technical/environments.md#vercel). staging.yml runs this without an install: no package import.
import { isJsonRecord } from '../../supabase/json';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The usage that the Pro plan's fee includes per billing period, in US dollars: https://vercel.com/pricing. */
const PLAN_CREDIT = 20;

/** The averages cover this many complete charge days, so a new period starts with the last one's. */
const AVERAGE_DAYS = 7;

/** The builds that the credit has to cover each day: one of staging, one of the release. */
const DAILY_BUILDS = 2;

/** The most deployments that Vercel lists in one answer. A full page may leave some out. */
const DEPLOYMENT_PAGE = 100;

const APP_PROJECT = 'prj_h5ZIXgvJqyy4A7Qqy8Z0j9Ovo86R';

/** What one service cost on one charge day, before the credit. Times are in milliseconds. */
export type Charge = {
  start: number;
  end: number;
  periodStart: number;
  periodEnd: number;
  cost: number;
  appBuild: boolean;
};

function readTime(value: unknown): number {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  if (Number.isNaN(time)) throw new Error('A charge has no readable date.');
  return time;
}

/** Vercel's schema says number, and its example shows text. */
function readCost(value: unknown): number {
  const cost = typeof value === 'string' && value.trim() ? Number(value) : value;
  if (typeof cost !== 'number' || !Number.isFinite(cost)) throw new Error('A charge has no cost.');
  return cost;
}

/** Reads a line of `GET /v1/billing/charges`. A fee, tax or credit uses none of the plan's credit: null. */
export function parseCharge(line: string): Charge | null {
  const row: unknown = JSON.parse(line);
  if (!isJsonRecord(row) || typeof row.ChargeCategory !== 'string') {
    throw new Error('A line is not a charge.');
  }
  if (row.ChargeCategory !== 'Usage') return null;
  return {
    start: readTime(row.ChargePeriodStart),
    end: readTime(row.ChargePeriodEnd),
    periodStart: readTime(row.BillingPeriodStart),
    periodEnd: readTime(row.BillingPeriodEnd),
    cost: readCost(row.EffectiveCost),
    appBuild:
      row.ServiceName === 'Build CPU Minutes' && isJsonRecord(row.Tags) && row.Tags.ProjectId === APP_PROJECT,
  };
}

/** Reads when each app build in the answer of `GET /v6/deployments` started. */
export function parseBuildStarts(answer: unknown): number[] {
  if (!isJsonRecord(answer) || !Array.isArray(answer.deployments)) {
    throw new Error('The answer is not a list of deployments.');
  }
  return answer.deployments.map((deployment: unknown) => {
    const start = isJsonRecord(deployment) ? (deployment.buildingAt ?? deployment.created) : undefined;
    if (typeof start !== 'number') throw new Error('A deployment has no start.');
    return start;
  });
}

/** The answer may hold more charges than a call takes arguments, so no Math.max(...charges). */
function latest(times: readonly number[]): number {
  return times.reduce((left, right) => Math.max(left, right), -Infinity);
}

function earliest(times: readonly number[]): number {
  return times.reduce((left, right) => Math.min(left, right), Infinity);
}

function sumCosts(charges: readonly Charge[]): number {
  return charges.reduce((sum, { cost }) => sum + cost, 0);
}

/** Throws unless every charge day from `start` on has a charge: a day without one would look free. */
function requireEveryDay(charges: readonly Charge[], start: number, days: number): void {
  const found = new Set(charges.map((charge) => charge.start).filter((day) => day >= start));
  if (found.size !== days) throw new Error('The charges are missing or late.');
}

/** The billing period at `now`. Until its first charge arrives, it is the month after the newest one. */
function currentPeriod(charges: readonly Charge[], now: number): { start: number; end: number } {
  const charge = charges.find(({ periodStart, periodEnd }) => periodStart <= now && now < periodEnd);
  if (charge) return { start: charge.periodStart, end: charge.periodEnd };
  const start = latest(charges.map(({ periodEnd }) => periodEnd));
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);
  return { start, end: end.getTime() };
}

/**
 * Whether each remaining day of the period can pay for a staging build and a release, after the
 * other costs expected until its end. Vercel bills builds per project and day, not per build, so
 * one average stands for both. Throws when the charges are missing, late, or do not fit the builds.
 */
export function withinBuildBudget(
  charges: readonly Charge[],
  buildStarts: readonly number[],
  now: number,
): boolean {
  const complete = charges.filter(({ end }) => end <= now);
  const lastEnd = latest(complete.map(({ end }) => end));
  // A charge day has 25 hours when Los Angeles leaves summer time.
  if (now - lastEnd > DAY + HOUR) throw new Error('The charges are missing or late.');

  // Days are rounded, since one can have 23 or 25 hours.
  const period = currentPeriod(charges, now);
  requireEveryDay(complete, period.start, Math.max(0, Math.round((lastEnd - period.start) / DAY)));
  const averagesFrom = lastEnd - (AVERAGE_DAYS + 0.5) * DAY;
  requireEveryDay(complete, averagesFrom, AVERAGE_DAYS);

  const recent = complete.filter(({ start }) => start >= averagesFrom);
  const firstStart = earliest(recent.map(({ start }) => start));
  if (buildStarts.length >= DEPLOYMENT_PAGE && earliest(buildStarts) >= firstStart) {
    throw new Error('The list of builds is cut off.');
  }
  const builds = buildStarts.filter((start) => start >= firstStart && start < lastEnd).length;
  const buildCosts = sumCosts(recent.filter(({ appBuild }) => appBuild));
  if (builds === 0 || buildCosts <= 0) throw new Error('The charges do not fit the builds.');

  const used = sumCosts(charges.filter(({ periodStart }) => periodStart === period.start));
  const otherCostsPerDay = sumCosts(recent.filter(({ appBuild }) => !appBuild)) / AVERAGE_DAYS;
  // From the newest complete day, so a day that just ended without its charges yet still counts as
  // to be paid.
  const daysLeft = Math.round((period.end - Math.max(lastEnd, period.start)) / DAY);
  const leftPerDay = (PLAN_CREDIT - used) / daysLeft - otherCostsPerDay;
  return leftPerDay >= (DAILY_BUILDS * buildCosts) / builds;
}
