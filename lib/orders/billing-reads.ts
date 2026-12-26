import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { loggedRead, logReadFailure } from '@/lib/data/read-request-cache';
import { PRICE_QUANTITIES } from '@/lib/inventory/article-price-terms';
import { readArticlePrices, type ArticlePrice } from '@/lib/inventory/article-prices';
import { readJobMaterialConsumption } from '@/lib/inventory/material-line-reads';
import type { MaterialConsumptionLine } from '@/lib/inventory/types';
import { unitShortLabelOrStored } from '@/lib/inventory/article-terms-format';
import { INVENTORY_UNITS } from '@/lib/inventory/units';
import { jobDetailHref, projectDetailHref } from '@/lib/jobs/routes';
import { formatProfileName } from '@/lib/members/profile-name';
import type { ActionContext } from '@/lib/org/action-context';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { resolveCatalogPrice, type DayCondition } from '@/lib/price-catalog/customer-conditions';
import { workLeadTargetSchema } from '@/lib/projects/work-lead-types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import {
  newestCostBasis,
  positionCostsCents,
  remainingThousandths,
  thousandthsOf,
  usedThousandths,
} from './billing-quantities';
import { timeSourceId } from './billing-time';
import {
  readProfileNamesById,
  readPriceCondition,
  readWorkTime,
  type TimePricing,
  type WorkTime,
} from './billing-time-reads';
import {
  BILLING_DECISIONS,
  BILLING_SOURCE_KINDS,
  FESTPREIS_TAX_RATE_BASIS_POINTS,
  FESTPREIS_UNIT,
  TIME_SOURCE_KINDS,
  billingSourceIdSchema,
  isTimeKind,
  type BillingDecision,
  type BillingReview,
  type BillingSource,
  type BillingWork,
  type FestpreisSource,
  type ReviewedPosition,
  type TimeSourceKind,
} from './billing-types';
import type { ChargingBasisVersion } from './charging-basis';
import { readWorkChargingBases } from './charging-basis-reads';
import { personSchema } from './reads';

// The reads of the billing review (get_billing_review, newest in
// supabase/migrations/20271105120000_bill_work_by_its_charging_basis.sql).
// Only Admin and Büro read them. The office's review carries the kept costs,
// valued here from each position's frozen cost basis by E1's line rule; the
// reader for invoice drafts carries none. Approved time and travel come
// through lib/orders/billing-time-reads.ts. Work without an order is reviewed
// by its newest Abrechnungsgrundlage version, through K13's one reader.

const handedOnSchema = { billable: z.string(), excluded: z.string() };

const positionSchema = z.object({
  id: uuidSchema,
  sourceKind: z.enum(BILLING_SOURCE_KINDS),
  sourceId: billingSourceIdSchema,
  name: z.string(),
  quantity: z.string(),
  unit: z.string(),
  unitLabel: z.string(),
  decision: z.enum(BILLING_DECISIONS),
  exclusionReason: z.string().nullable(),
  unitPriceCents: z.number().int(),
  priceQuantity: z.literal(PRICE_QUANTITIES),
  taxRateBasisPoints: z.number().int(),
  amountCents: z.number().int(),
  costAmountCents: z.number().int().nullable(),
  costPriceQuantity: z.literal(PRICE_QUANTITIES).nullable(),
});

/** A position as the reader for invoice drafts passes it on: without its cost. */
const reviewedPositionSchema = positionSchema.omit({ costAmountCents: true, costPriceQuantity: true });

/** A priced line of an order or of a change, with what steps handed on of it. */
const fixedPriceLineSchema = z.object({
  id: uuidSchema,
  number: z.string().nullable(),
  name: z.string(),
  quantity: z.string(),
  unit: z.string(),
  unitLabel: z.string().nullable(),
  unitPriceCents: z.number().int(),
  priceQuantity: z.literal(PRICE_QUANTITIES),
  taxRateBasisPoints: z.number().int(),
  ...handedOnSchema,
});

const reviewRowSchema = z.object({
  /** A job's project holds an order, which supersedes the job's own Abrechnungsgrundlage. */
  projectOrdered: z.boolean(),
  orders: z.array(
    z.object({
      id: uuidSchema,
      offerId: uuidSchema,
      offerNumber: z.string(),
      lines: z.array(fixedPriceLineSchema),
    }),
  ),
  changes: z.array(
    z.object({
      id: uuidSchema,
      offerNumber: z.string(),
      title: z.string(),
      lines: z.array(fixedPriceLineSchema),
    }),
  ),
  material: z.array(
    z.object({ lineId: uuidSchema, fromOrder: z.boolean(), articleBillable: z.boolean(), ...handedOnSchema }),
  ),
  timeJobs: z.array(
    z.object({ id: uuidSchema, number: z.string().nullable(), title: z.string().nullable() }),
  ),
  time: z.array(
    z.object({
      kind: z.enum(TIME_SOURCE_KINDS),
      jobId: uuidSchema,
      userId: uuidSchema,
      ...handedOnSchema,
      lastPrice: z
        .object({
          unitPriceCents: z.number().int(),
          priceQuantity: z.literal(PRICE_QUANTITIES),
          taxRateBasisPoints: z.number().int(),
          held: z.string(),
        })
        .nullable(),
    }),
  ),
  steps: z.array(
    z.object({
      id: uuidSchema,
      number: z.number().int().positive(),
      correctsStepId: uuidSchema.nullable(),
      createdAt: z.string(),
      createdBy: personSchema,
      positions: z.array(positionSchema),
    }),
  ),
});
type ReviewRow = z.infer<typeof reviewRowSchema>;

async function readReviewRow(orgId: string, work: BillingWork): Promise<ReviewRow | null> {
  const { data, error } = await createSupabaseAdminClient().rpc('get_billing_review', {
    p_organization_id: orgId,
    p_kind: work.targetType,
    p_work_id: work.targetId,
  });
  const row = reviewRowSchema.safeParse(data);
  if (error || !row.success) {
    logReadFailure('readBillingReview: get_billing_review failed', error ?? { code: 'malformed_result' });
    return null;
  }
  return row.data;
}

const clientSchema = z.object({ id: uuidSchema, name: z.string(), organization_id: uuidSchema }).nullable();

const projectHeaderSchema = z
  .object({
    id: uuidSchema,
    project_number: z.string().nullable(),
    name: z.string(),
    client: clientSchema,
  })
  .nullable();

const jobHeaderSchema = z
  .object({
    id: uuidSchema,
    job_number: z.string().nullable(),
    title: z.string().nullable(),
    job_project: z.object({ id: uuidSchema, project_number: z.string().nullable() }).nullable(),
    client: clientSchema,
  })
  .nullable();

type WorkHeader = Omit<BillingReview['work'], keyof BillingWork>;

/** The work's customer, or null without one. The admin client bypasses RLS, so another organization's is dropped here. */
function ownCustomer(orgId: string, client: z.infer<typeof clientSchema>): WorkHeader['customer'] {
  return client?.organization_id === orgId ? { id: client.id, name: client.name } : null;
}

/** The answer of a header read: null for no row, `load_failed` for a failed read or a malformed row. */
function parsedHeader<Row>(
  label: string,
  answer: { data: unknown; error: unknown },
  schema: z.ZodType<Row | null>,
  toHeader: (row: Row) => WorkHeader,
): WorkHeader | null | 'load_failed' {
  if (answer.error) return 'load_failed';
  const row = schema.safeParse(answer.data);
  if (!row.success) {
    logReadFailure(label, { code: 'malformed_result' });
    return 'load_failed';
  }
  return row.data && toHeader(row.data);
}

/** The job's or project's number, title, detail route and customer; null for none of the organization. */
async function readWorkHeader(orgId: string, work: BillingWork): Promise<WorkHeader | null | 'load_failed'> {
  const admin = createSupabaseAdminClient();
  if (work.targetType === 'project') {
    const label = 'readBillingReview: projects read failed';
    const answer = await loggedRead(
      label,
      admin
        .from('projects')
        .select('id, project_number, name, client:clients!projects_client_id_fkey(id, name, organization_id)')
        .eq('organization_id', orgId)
        .eq('id', work.targetId)
        .maybeSingle(),
    );
    return parsedHeader(label, answer, projectHeaderSchema, (project) => ({
      number: project.project_number ?? '',
      title: project.name,
      href: projectDetailHref({ id: project.id, projectNumber: project.project_number }),
      customer: ownCustomer(orgId, project.client),
    }));
  }
  const label = 'readBillingReview: jobs read failed';
  const answer = await loggedRead(
    label,
    admin
      .from('jobs')
      .select(
        'id, job_number, title, job_project:projects!jobs_project_id_fkey(id, project_number), client:clients!jobs_client_id_fkey(id, name, organization_id)',
      )
      .eq('organization_id', orgId)
      .eq('id', work.targetId)
      .maybeSingle(),
  );
  return parsedHeader(label, answer, jobHeaderSchema, (job) => ({
    number: job.job_number ?? '',
    title: job.title ?? 'Auftrag',
    href: jobDetailHref(
      { id: job.id, jobNumber: job.job_number },
      job.job_project && { id: job.job_project.id, projectNumber: job.job_project.project_number },
    ),
    customer: ownCustomer(orgId, job.client),
  }));
}

function handedOnOf(row: { billable: string; excluded: string }) {
  return { billable: thousandthsOf(row.billable), excluded: thousandthsOf(row.excluded) };
}

/**
 * What prices the review's material and time: the order's offer by the
 * customer's condition of today, or the newest Abrechnungsgrundlage version of
 * work without an order.
 */
type Baseline = { kind: 'order'; offerId: string } | { kind: 'basis'; version: ChargingBasisVersion };

/** The price that already covers time and material of the baseline: a Festpreis does. */
function includedInOf(baseline: Baseline): BillingSource['includedIn'] {
  return baseline.kind === 'basis' && baseline.version.basis.kind === 'festpreis' ? 'festpreis' : null;
}

/**
 * The condition a version „nach Aufwand“ froze for material, as a customer's
 * condition prices it: its discount off the list price. Null for a Festpreis
 * and for a version without a condition, which prices material at the list price.
 */
function frozenMaterialCondition({ basis }: ChargingBasisVersion): DayCondition | null {
  if (basis.kind === 'festpreis' || !basis.pricing.condition) return null;
  return {
    ...basis.pricing.condition,
    discountTenths: { material: basis.pricing.materialDiscountTenths, arbeit: 0, anfahrt: 0 },
    ownPriceCents: null,
  };
}

/** A material line as a source, priced by the article's list price and the customer's condition. */
function materialSource(
  line: MaterialConsumptionLine,
  totals: ReviewRow['material'][number] | undefined,
  articlePrice: ArticlePrice | undefined,
  condition: DayCondition | null,
  baseline: Baseline,
): BillingSource {
  const taxRateBasisPoints = articlePrice?.taxRateBasisPoints ?? 1900;
  // Material counts in the unit its uses were recorded in; a list price in another unit prefills nothing.
  const unit = line.events[0]?.unit ?? line.unit;
  const price = resolveCatalogPrice({
    listPrice: articlePrice?.unit === unit ? articlePrice.salePrice : null,
    lineKind: 'material',
    condition,
  });
  return {
    kind: 'material',
    id: line.lineId,
    number: null,
    name: line.itemName,
    detail: null,
    unit,
    unitLabel: INVENTORY_UNITS.find((candidate) => candidate.code === unit)?.shortLabel ?? unit,
    available: usedThousandths(line.events),
    handedOn: totals ? handedOnOf(totals) : { billable: 0, excluded: 0 },
    price: price && {
      unitPriceCents: price.amountCents,
      priceQuantity: price.priceQuantity,
      taxRateBasisPoints,
    },
    rateLeistungId: null,
    heldAtPrices: [],
    taxRateBasisPoints,
    cost: newestCostBasis(line.events),
    includedIn: totals?.fromOrder ? 'auftragsumfang' : includedInOf(baseline),
    notBillable: totals ? !totals.articleBillable : false,
  };
}

/** The material of the work with uses or with what steps handed on, priced for today by its baseline. */
async function readMaterialSources(
  context: ActionContext,
  work: BillingWork,
  row: ReviewRow,
  baseline: Baseline,
): Promise<BillingSource[] | null> {
  const consumption = await readJobMaterialConsumption(
    work.targetType === 'job' ? { jobId: work.targetId } : { projectId: work.targetId },
  );
  if (!consumption.success) return null;
  const totals = new Map(row.material.map((line) => [line.lineId, line]));
  const lines = consumption.lines.filter((line) => {
    const handed = totals.get(line.lineId);
    return line.events.length > 0 || (handed && (handed.billable !== '0' || handed.excluded !== '0'));
  });
  if (lines.length === 0) return [];
  const today = getBusinessTodayIso();
  const [prices, condition] = await Promise.all([
    readArticlePrices([...new Set(lines.map((line) => line.itemId))], today),
    baseline.kind === 'order'
      ? readPriceCondition(context.orgId, baseline.offerId, today, null)
      : frozenMaterialCondition(baseline.version),
  ]);
  if (!prices.success || condition === 'load_failed') return null;
  const pricesByArticle = new Map(prices.prices.map((price) => [price.articleId, price]));
  return lines.map((line) =>
    materialSource(line, totals.get(line.lineId), pricesByArticle.get(line.itemId), condition, baseline),
  );
}

const TIME_NAMES: Record<TimeSourceKind, string> = { time: 'Arbeitszeit', travel: 'Fahrtzeit' };
const HOUR_LABEL = INVENTORY_UNITS.find((unit) => unit.code === 'hour')?.shortLabel ?? 'Std';

/** Frozen billable positions supply every price balance, including credits and corrections. */
function heldTimePrices(
  row: ReviewRow,
  kind: TimeSourceKind,
  sourceId: string,
): BillingSource['heldAtPrices'] {
  return row.steps.flatMap((step) =>
    step.positions
      .filter(
        (position) =>
          position.sourceKind === kind && position.sourceId === sourceId && position.decision === 'billable',
      )
      .map((position) => ({
        unitPriceCents: position.unitPriceCents,
        priceQuantity: position.priceQuantity,
        taxRateBasisPoints: position.taxRateBasisPoints,
        thousandths: thousandthsOf(position.quantity),
      })),
  );
}

/**
 * Each person's approved time and travel on the work's jobs as sources, with
 * what steps handed on of it, also once a Zeitkorrektur took all of it back.
 * In a project, a source names its job. Time a Zeitkorrektur lowered below
 * what steps handed on prefills the price a step billed it at, so its credit
 * takes back what was billed.
 */
function timeSources(
  work: BillingWork,
  row: ReviewRow,
  { workTime, names, includedIn }: WorkTimeSources,
): BillingSource[] {
  const jobs = row.timeJobs.map((job) => job.id);
  const sources = new Map<
    string,
    {
      kind: TimeSourceKind;
      jobId: string;
      userId: string;
      available: number;
      totals?: ReviewRow['time'][number];
    }
  >();
  const keyOf = (unit: { kind: string; jobId: string; userId: string }) =>
    `${unit.kind}:${timeSourceId(unit.jobId, unit.userId)}`;
  for (const unit of workTime.approved) sources.set(keyOf(unit), { ...unit, available: unit.thousandths });
  for (const totals of row.time) {
    const known = sources.get(keyOf(totals));
    sources.set(keyOf(totals), { ...totals, available: known?.available ?? 0, totals });
  }
  return (
    [...sources.values()]
      // A source any step handed on stays, also once settled to 0: a retried save still finds it.
      .filter(({ available, totals }) => available !== 0 || totals !== undefined)
      .sort(
        (left, right) =>
          jobs.indexOf(left.jobId) - jobs.indexOf(right.jobId) ||
          (names.get(left.userId) ?? '').localeCompare(names.get(right.userId) ?? '', 'de') ||
          left.kind.localeCompare(right.kind),
      )
      .map(({ kind, jobId, userId, available, totals }): BillingSource => {
        const job = row.timeJobs.find((candidate) => candidate.id === jobId);
        const handedOn = totals ? handedOnOf(totals) : { billable: 0, excluded: 0 };
        const rate = workTime.rates[kind];
        const credited = remainingThousandths(available, handedOn) < 0 ? totals?.lastPrice : null;
        const price = credited
          ? {
              unitPriceCents: credited.unitPriceCents,
              priceQuantity: credited.priceQuantity,
              taxRateBasisPoints: credited.taxRateBasisPoints,
            }
          : rate?.price;
        return {
          kind,
          id: timeSourceId(jobId, userId),
          number: null,
          name:
            work.targetType === 'project' && job
              ? `${TIME_NAMES[kind]} – ${job.title ?? job.number ?? 'Auftrag'}`
              : TIME_NAMES[kind],
          detail: names.get(userId) ?? null,
          unit: 'hour',
          unitLabel: HOUR_LABEL,
          available,
          handedOn,
          price: price ?? null,
          rateLeistungId: rate?.leistungId ?? null,
          heldAtPrices: heldTimePrices(row, kind, timeSourceId(jobId, userId)),
          taxRateBasisPoints: price?.taxRateBasisPoints ?? 1900,
          cost: rate?.cost ?? null,
          includedIn,
          notBillable: false,
        };
      })
  );
}

type WorkTimeSources = {
  workTime: WorkTime;
  names: Map<string, string>;
  includedIn: BillingSource['includedIn'];
};

/**
 * What prices time by the baseline: the order's offer, a version's frozen
 * rates „nach Aufwand“, or for a Festpreis the list price.
 */
function timePricingOf(baseline: Baseline): TimePricing {
  if (baseline.kind === 'order') return { offerId: baseline.offerId };
  const { basis } = baseline.version;
  return basis.kind === 'nach_aufwand' ? { frozen: basis.pricing } : { offerId: null };
}

/** The approved time of the work's jobs and its rates, priced for today by its baseline; null when a read fails. */
async function readTimeSources(
  orgId: string,
  work: BillingWork,
  row: ReviewRow,
  baseline: Baseline,
): Promise<WorkTimeSources | null> {
  const workTime = await readWorkTime(
    orgId,
    work,
    row.timeJobs.map((job) => job.id),
    timePricingOf(baseline),
    getBusinessTodayIso(),
  );
  if (!workTime) return null;
  const positions = row.steps.flatMap((step) => step.positions);
  const names = await readProfileNamesById([
    ...workTime.approved.map((unit) => unit.userId),
    ...row.time.map((totals) => totals.userId),
    ...positions.flatMap((position) =>
      isTimeKind(position.sourceKind) ? [personOf(position.sourceId)] : [],
    ),
  ]);
  return names && { workTime, names, includedIn: includedInOf(baseline) };
}

function omittedTimeLink(
  omitted: WorkTime['omitted'] | undefined,
  work: BillingReview['work'],
  jobs: ReviewRow['timeJobs'],
): BillingReview['omittedTime'] {
  if (!omitted) return null;
  const { withoutEnd, pending, jobId } = omitted;
  const job = jobs.find(({ id }) => id === jobId);
  if (work.targetType === 'project' && job) {
    const href = jobDetailHref(
      { id: job.id, jobNumber: job.number },
      { id: work.targetId, projectNumber: work.number || null },
    );
    return { withoutEnd, pending, targetType: 'job', href };
  }
  return { withoutEnd, pending, targetType: work.targetType, href: work.href };
}

/** The person of a time source's `jobId:userId`. */
function personOf(sourceId: string): string {
  return sourceId.split(':')[1] ?? '';
}

/** An order's or a change's priced lines as sources, each at its own fixed price. */
function fixedPriceSources(
  kind: 'auftragsumfang' | 'nachtrag',
  lines: readonly z.infer<typeof fixedPriceLineSchema>[],
): BillingSource[] {
  return lines.map((line) => ({
    kind,
    id: line.id,
    number: line.number,
    name: line.name,
    detail: null,
    unit: line.unit,
    unitLabel: line.unitLabel ?? line.unit,
    available: thousandthsOf(line.quantity),
    handedOn: handedOnOf(line),
    price: {
      unitPriceCents: line.unitPriceCents,
      priceQuantity: line.priceQuantity,
      taxRateBasisPoints: line.taxRateBasisPoints,
    },
    rateLeistungId: null,
    heldAtPrices: [],
    taxRateBasisPoints: line.taxRateBasisPoints,
    cost: null,
    includedIn: null,
    notBillable: false,
  }));
}

/**
 * A Festpreis version as the review's source: what every step handed on of
 * the work's Festpreis, of every version, by decision, in cents.
 */
function festpreisSource(version: ChargingBasisVersion, steps: ReviewRow['steps']): FestpreisSource | null {
  const { basis } = version;
  if (basis.kind !== 'festpreis') return null;
  const parts = steps.flatMap((step) => step.positions).filter((part) => part.sourceKind === 'festpreis');
  const handedOn = (decision: BillingDecision) =>
    parts.filter((part) => part.decision === decision).reduce((sum, part) => sum + part.amountCents, 0);
  return {
    id: version.id,
    version: version.version,
    name: basis.fixedPriceText,
    fixedPriceCents: basis.fixedPriceCents,
    handedOn: { billable: handedOn('billable'), excluded: handedOn('excluded') },
    taxRateBasisPoints: FESTPREIS_TAX_RATE_BASIS_POINTS,
    unitLabel: unitShortLabelOrStored(FESTPREIS_UNIT),
  };
}

/**
 * The baseline of a work: its first order's offer, else the newest
 * Abrechnungsgrundlage version; null for neither, `load_failed` when the
 * versions' read fails.
 */
async function readBaseline(work: BillingWork, row: ReviewRow): Promise<Baseline | null | 'load_failed'> {
  const [firstOrder] = row.orders;
  if (firstOrder) return { kind: 'order', offerId: firstOrder.offerId };
  // A job of a project with an order is covered by the project's Auftragsumfang, as K13 reads it.
  if (row.projectOrdered) return null;
  const bases = await readWorkChargingBases(work);
  if (!bases.success) return 'load_failed';
  const [newest] = bases.versions;
  return newest ? { kind: 'basis', version: newest } : null;
}

/**
 * The billing review of a job or project for Admin and Büro: its orders' lines,
 * or for work without an order the Festpreis of its newest
 * Abrechnungsgrundlage version, and its used material with what earlier steps
 * handed on, and its steps with their positions and kept costs, and each
 * person's approved time and travel, priced by the order's customer or the
 * version's frozen rates. Without `material`, the used material and today's
 * article prices stay unread; without `time`, the approved time, its revision
 * and the rates: a correction or a step of order lines needs neither.
 */
export async function readBillingReview(
  rawWork: BillingWork,
  { material: withMaterial = true, time: withTime = true }: { material?: boolean; time?: boolean } = {},
): Promise<ActionResult<{ review: BillingReview }>> {
  const work = workLeadTargetSchema.safeParse(rawWork);
  if (!work.success) return { success: false, error: 'invalid_input' };
  const caller = await resolveManagerContext();
  if (!caller.success) return caller;
  const [header, row] = await Promise.all([
    readWorkHeader(caller.context.orgId, work.data),
    readReviewRow(caller.context.orgId, work.data),
  ]);
  if (header === 'load_failed' || !row) return { success: false, error: 'load_failed' };
  if (!header) return { success: false, error: 'work_not_found' };
  const baseline = await readBaseline(work.data, row);
  if (baseline === 'load_failed') return { success: false, error: 'load_failed' };
  const [material, time] = await Promise.all([
    baseline && withMaterial ? readMaterialSources(caller.context, work.data, row, baseline) : [],
    baseline && withTime ? readTimeSources(caller.context.orgId, work.data, row, baseline) : null,
  ]);
  if (!material || (baseline && withTime && !time)) return { success: false, error: 'load_failed' };
  const basis = baseline?.kind === 'basis' ? baseline.version : null;
  const steps = row.steps.map(({ positions, ...step }) => ({
    ...step,
    positions: positions.map(({ costAmountCents, costPriceQuantity, ...position }) => ({
      ...position,
      costBasis:
        costAmountCents !== null && costPriceQuantity !== null
          ? { amountCents: costAmountCents, priceQuantity: costPriceQuantity }
          : null,
    })),
  }));
  const costs = positionCostsCents(steps);
  const reviewedWork = { ...work.data, ...header };
  return {
    success: true,
    review: {
      projectOrdered: row.projectOrdered,
      work: reviewedWork,
      orders: row.orders.map(({ id, offerNumber, lines }) => ({
        id,
        offerNumber,
        sources: fixedPriceSources('auftragsumfang', lines),
      })),
      changes: row.changes.map(({ id, offerNumber, title, lines }) => ({
        id,
        offerNumber,
        title,
        sources: fixedPriceSources('nachtrag', lines),
      })),
      chargingBasis: basis && { kind: basis.basis.kind, version: basis.version },
      festpreis: basis && festpreisSource(basis, row.steps),
      material,
      time: time ? timeSources(work.data, row, time) : [],
      timeRevision: time?.workTime.revision ?? null,
      omittedTime: omittedTimeLink(time?.workTime.omitted, reviewedWork, row.timeJobs),
      steps: steps.map(({ createdBy, positions, ...step }) => ({
        ...step,
        positions: positions.map((position) => ({
          ...position,
          costCents: costs.get(position.id) ?? null,
          detail: isTimeKind(position.sourceKind)
            ? (time?.names.get(personOf(position.sourceId)) ?? null)
            : null,
        })),
        createdBy: createdBy
          ? formatProfileName({
              first_name: createdBy.firstName,
              last_name: createdBy.lastName,
              email: createdBy.email,
            })
          : null,
      })),
    },
  };
}

/**
 * Every reviewed position of a job or project, in step order, for an invoice
 * draft: each with its step, source, quantity, frozen net price and VAT rate,
 * billable or excluded with its reason. Admin and Büro only; no cost and no
 * person: time and travel name their job as their source, a released
 * change's line (`nachtrag`) its own id. E2c's
 * invoice draft (werk-flow/werkflow-planning#462) is its first caller; until
 * it lands, only the boundary test calls it.
 * @internal
 */
export async function readReviewedPositions(
  rawWork: BillingWork,
): Promise<ActionResult<{ positions: ReviewedPosition[] }>> {
  const work = workLeadTargetSchema.safeParse(rawWork);
  if (!work.success) return { success: false, error: 'invalid_input' };
  const caller = await resolveManagerContext();
  if (!caller.success) return caller;
  const [header, row] = await Promise.all([
    readWorkHeader(caller.context.orgId, work.data),
    readReviewRow(caller.context.orgId, work.data),
  ]);
  if (header === 'load_failed' || !row) return { success: false, error: 'load_failed' };
  if (!header) return { success: false, error: 'work_not_found' };
  return {
    success: true,
    positions: row.steps.flatMap((step) =>
      step.positions.map((position) => ({
        ...reviewedPositionSchema.parse(position),
        // Time and travel name their job only: the invoice draft learns no person.
        sourceId: isTimeKind(position.sourceKind)
          ? (position.sourceId.split(':')[0] ?? '')
          : position.sourceId,
        stepId: step.id,
        stepNumber: step.number,
      })),
    ),
  };
}
