import 'server-only';

import { loggedRead, logReadFailure } from '@/lib/data/read-request-cache';
import { formatProfileName } from '@/lib/members/profile-name';
import { readOfferConditionOnDay } from '@/lib/price-catalog/customer-prices';
import { resolveCatalogPrice, type DayCondition } from '@/lib/price-catalog/customer-conditions';
import { readLeistungPrices } from '@/lib/price-catalog/leistung-prices';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { getTimeEntriesForJob, getTimeEntriesForProjectJobs } from '@/lib/time-tracking/entry-read-actions';
import { z } from '@/lib/zod';
import type { CostBasis } from './billing-quantities';
import { approvedTimeOfJob, omittedTimeOfJobs, type ApprovedTime } from './billing-time';
import type { BillingPrice, BillingWork, TimeSourceKind } from './billing-types';
import type { ChargingPricing } from './charging-basis';

// The reads behind the time and travel sources of a billing review, for Admin
// and Büro only: the organization's time revision, then the approved time of
// the work's jobs through the time-tracking epic's job reads, the hourly
// rates the price rules prefill, and the names of the people. Nothing here
// writes recorded time.

/**
 * The organization's time revision, which every write of recorded time or a
 * correction advances; 0 before the first. Read before the approved time, so
 * save_billing_step refuses a step when any time changed since.
 */
async function readTimeRevision(orgId: string): Promise<number | null> {
  const label = 'readWorkTime: time_timeline_revisions read failed';
  const answer = await loggedRead(
    label,
    createSupabaseAdminClient()
      .from('time_timeline_revisions')
      .select('revision')
      .eq('organization_id', orgId)
      .maybeSingle(),
  );
  const row = z.object({ revision: z.number().int().nonnegative() }).nullable().safeParse(answer.data);
  if (answer.error) return null;
  if (!row.success) {
    logReadFailure(label, { code: 'malformed_result' });
    return null;
  }
  return row.data?.revision ?? 0;
}

/**
 * The organization's recorded segments that are still open, at most one per person; null when the
 * read fails. Not those of the billed jobs alone: a correction may have moved running time to them.
 */
async function readOpenSegmentIds(orgId: string): Promise<Set<string> | null> {
  const { data, error } = await readCompleteRows(
    (from, to) =>
      createSupabaseAdminClient()
        .from('time_segments')
        .select('id')
        .eq('organization_id', orgId)
        .is('ended_at', null)
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
  if (error) {
    logReadFailure('readWorkTime: time_segments read failed', error);
    return null;
  }
  return new Set(data.map((row) => row.id));
}

/**
 * The approved time of the work's jobs as the job reads correct it; null when
 * a read fails or misses one of `jobIds`, whose time would otherwise count as 0.
 */
async function readJobTime(
  orgId: string,
  work: BillingWork,
  jobIds: readonly string[],
): Promise<Pick<WorkTime, 'approved' | 'omitted'> | null> {
  if (jobIds.length === 0) return { approved: [], omitted: null };
  const now = new Date();
  const open = await readOpenSegmentIds(orgId);
  if (!open) return null;
  const summarize = (jobs: Parameters<typeof omittedTimeOfJobs>[0]) => ({
    approved: jobs.flatMap(({ jobId, entries }) => approvedTimeOfJob(jobId, entries, now, open)),
    omitted: omittedTimeOfJobs(jobs, open),
  });
  if (work.targetType === 'job') {
    const read = await getTimeEntriesForJob(work.targetId);
    return read.success ? summarize([{ jobId: work.targetId, entries: read.entries }]) : null;
  }
  const read = await getTimeEntriesForProjectJobs(work.targetId);
  if (!read.success || jobIds.some((jobId) => !read.jobs.some((job) => job.jobId === jobId))) return null;
  return summarize(read.jobs);
}

/**
 * The customer's condition of `day` by the order's offer, with its own price
 * of `leistungId` (null for material); null for none, `load_failed` on a
 * failed read.
 */
export async function readPriceCondition(
  orgId: string,
  offerId: string,
  day: string,
  leistungId: string | null,
): Promise<DayCondition | null | 'load_failed'> {
  try {
    const answer = await readOfferConditionOnDay(orgId, offerId, day, leistungId);
    return answer === 'offer_not_found' ? null : answer.condition;
  } catch (error) {
    logReadFailure('readBillingReview: price condition read failed', error);
    return 'load_failed';
  }
}

/** The hourly rate a time or travel source prefills: its Leistung, customer price and cost rate. */
type TimeRate = { leistungId: string; price: BillingPrice | null; cost: CostBasis | null };

const LEISTUNG_KIND_OF: Record<TimeSourceKind, 'arbeit' | 'anfahrt'> = { time: 'arbeit', travel: 'anfahrt' };

/**
 * The first active Leistung by number of the kind's Arbeit or Anfahrt, in
 * hours, with a list price on `day`, priced for the customer of the order's
 * offer by K8's rule: the customer's own price of it, else its list price less
 * the customer's discount; without an offer at its list price. Null without
 * such a Leistung; `load_failed` when a read fails.
 */
async function readTimeRate(
  orgId: string,
  kind: TimeSourceKind,
  offerId: string | null,
  day: string,
): Promise<TimeRate | null | 'load_failed'> {
  const query = createSupabaseAdminClient()
    .from('leistungen')
    .select('id')
    .eq('organization_id', orgId)
    .eq('kind', LEISTUNG_KIND_OF[kind])
    .eq('unit', 'hour')
    .is('archived_at', null)
    .order('leistung_number')
    .order('id');
  const answer = await readCompleteRows((from, to) => query.range(from, to), LIST_ROW_CAP);
  if (answer.error) {
    logReadFailure('readWorkTime: leistungen read failed', answer.error);
    return 'load_failed';
  }
  if (answer.data.length === 0) return null;
  const prices = await readLeistungPrices(
    answer.data.map((row) => row.id),
    day,
  );
  if (!prices.success) return 'load_failed';
  // A Leistung whose first price starts later prefills nothing, so the next one priced today does.
  const listed = answer.data
    .map((row) => prices.prices.find((price) => price.leistungId === row.id))
    .find((price) => price?.salePrice);
  if (!listed) return null;
  const leistungId = listed.leistungId;
  const condition = offerId ? await readPriceCondition(orgId, offerId, day, leistungId) : null;
  if (condition === 'load_failed') return 'load_failed';
  const price = resolveCatalogPrice({
    listPrice: listed.salePrice,
    lineKind: LEISTUNG_KIND_OF[kind],
    condition,
  });
  return {
    leistungId,
    price: price && {
      unitPriceCents: price.amountCents,
      priceQuantity: price.priceQuantity,
      taxRateBasisPoints: listed.taxRateBasisPoints,
    },
    cost: listed.costRate,
  };
}

/**
 * The first frozen rate by number of the kind's Arbeit or Anfahrt in hours of
 * an Abrechnungsgrundlage version, at its agreed price, with its Leistung's
 * cost rate of `day`, which the step keeps. Null without such a rate.
 */
async function readFrozenTimeRate(
  kind: TimeSourceKind,
  pricing: ChargingPricing,
  day: string,
): Promise<TimeRate | null | 'load_failed'> {
  const [rate] = pricing.rates
    .filter((candidate) => candidate.kind === LEISTUNG_KIND_OF[kind] && candidate.unit === 'hour')
    .sort(
      (left, right) =>
        left.number.localeCompare(right.number) || left.leistungId.localeCompare(right.leistungId),
    );
  if (!rate) return null;
  const prices = await readLeistungPrices([rate.leistungId], day);
  if (!prices.success) return 'load_failed';
  return {
    leistungId: rate.leistungId,
    price: { unitPriceCents: rate.priceCents, priceQuantity: 1, taxRateBasisPoints: rate.taxRateBasisPoints },
    cost: prices.prices.find((price) => price.leistungId === rate.leistungId)?.costRate ?? null,
  };
}

/**
 * What prices time and travel: the customer's condition by an order's offer,
 * the frozen rates of an Abrechnungsgrundlage version „nach Aufwand“, or the
 * list price (`offerId` null).
 */
export type TimePricing = { offerId: string | null } | { frozen: ChargingPricing };

/** The display names of the people by user id; null when the read fails. */
export async function readProfileNamesById(userIds: readonly string[]): Promise<Map<string, string> | null> {
  if (userIds.length === 0) return new Map();
  const { data, error } = await readInBatches([...new Set(userIds)], (batch) =>
    createSupabaseAdminClient()
      .from('profiles')
      .select('id, first_name, last_name, email')
      .in('id', [...batch]),
  );
  if (error) {
    logReadFailure('readWorkTime: profiles read failed', error);
    return null;
  }
  return new Map(data.map((profile) => [profile.id, formatProfileName(profile)]));
}

/** What the time sources of a work's review stand on. */
export type WorkTime = {
  /** The time revision read before the approved time. */
  revision: number;
  approved: ApprovedTime[];
  omitted: ReturnType<typeof omittedTimeOfJobs>;
  rates: Record<TimeSourceKind, TimeRate | null>;
};

/**
 * The approved time of the work's jobs at the revision read before it, and
 * the rates of `day` by `pricing`; null when a read fails. The caller has
 * checked Admin or Büro.
 */
export async function readWorkTime(
  orgId: string,
  work: BillingWork,
  jobIds: readonly string[],
  pricing: TimePricing,
  day: string,
): Promise<WorkTime | null> {
  const revision = await readTimeRevision(orgId);
  if (revision === null) return null;
  const rateOf = (kind: TimeSourceKind) =>
    'frozen' in pricing
      ? readFrozenTimeRate(kind, pricing.frozen, day)
      : readTimeRate(orgId, kind, pricing.offerId, day);
  const [jobs, time, travel] = await Promise.all([
    readJobTime(orgId, work, jobIds),
    rateOf('time'),
    rateOf('travel'),
  ]);
  if (!jobs || time === 'load_failed' || travel === 'load_failed') return null;
  return { revision, ...jobs, rates: { time, travel } };
}
