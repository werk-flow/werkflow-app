import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { getBusinessTodayIso } from '@/lib/date-time/berlin';
import { loggedRead, logReadFailure } from '@/lib/data/read-request-cache';
import { PRICE_QUANTITIES } from '@/lib/inventory/article-price-terms';
import { readArticlePrices, type ArticlePrice } from '@/lib/inventory/article-prices';
import { readJobMaterialConsumption } from '@/lib/inventory/material-line-reads';
import type { MaterialConsumptionLine } from '@/lib/inventory/types';
import { INVENTORY_UNITS } from '@/lib/inventory/units';
import { jobDetailHref, projectDetailHref } from '@/lib/jobs/routes';
import { formatProfileName } from '@/lib/members/profile-name';
import type { ActionContext } from '@/lib/org/action-context';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { readOfferConditionOnDay } from '@/lib/price-catalog/customer-prices';
import { resolveCatalogPrice, type DayCondition } from '@/lib/price-catalog/customer-conditions';
import { workLeadTargetSchema } from '@/lib/projects/work-lead-types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { newestCostBasis, positionCostsCents, thousandthsOf, usedThousandths } from './billing-quantities';
import {
  BILLING_DECISIONS,
  BILLING_SOURCE_KINDS,
  type BillingReview,
  type BillingSource,
  type BillingWork,
  type ReviewedPosition,
} from './billing-types';
import { personSchema } from './reads';

// The reads of the billing review (get_billing_review in
// supabase/migrations/20271001090000_review_billable_work_per_billing_step.sql).
// Only Admin and Büro read them. The office's review carries the kept costs,
// valued here from each position's frozen cost basis by E1's line rule; the
// reader for invoice drafts carries none.

const handedOnSchema = { billable: z.string(), excluded: z.string() };

const positionSchema = z.object({
  id: uuidSchema,
  sourceKind: z.enum(BILLING_SOURCE_KINDS),
  sourceId: uuidSchema,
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

const reviewRowSchema = z.object({
  orders: z.array(
    z.object({
      id: uuidSchema,
      offerId: uuidSchema,
      offerNumber: z.string(),
      lines: z.array(
        z.object({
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
        }),
      ),
    }),
  ),
  material: z.array(
    z.object({ lineId: uuidSchema, fromOrder: z.boolean(), articleBillable: z.boolean(), ...handedOnSchema }),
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

const projectHeaderSchema = z
  .object({ id: uuidSchema, project_number: z.string().nullable(), name: z.string() })
  .nullable();

const jobHeaderSchema = z
  .object({
    id: uuidSchema,
    job_number: z.string().nullable(),
    title: z.string().nullable(),
    job_project: z.object({ id: uuidSchema, project_number: z.string().nullable() }).nullable(),
  })
  .nullable();

type WorkHeader = { number: string; title: string; href: string };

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

/** The job's or project's number, title and detail route; null for none of the organization. */
async function readWorkHeader(orgId: string, work: BillingWork): Promise<WorkHeader | null | 'load_failed'> {
  const admin = createSupabaseAdminClient();
  if (work.targetType === 'project') {
    const label = 'readBillingReview: projects read failed';
    const answer = await loggedRead(
      label,
      admin
        .from('projects')
        .select('id, project_number, name')
        .eq('organization_id', orgId)
        .eq('id', work.targetId)
        .maybeSingle(),
    );
    return parsedHeader(label, answer, projectHeaderSchema, (project) => ({
      number: project.project_number ?? '',
      title: project.name,
      href: projectDetailHref({ id: project.id, projectNumber: project.project_number }),
    }));
  }
  const label = 'readBillingReview: jobs read failed';
  const answer = await loggedRead(
    label,
    admin
      .from('jobs')
      .select('id, job_number, title, job_project:projects!jobs_project_id_fkey(id, project_number)')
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
  }));
}

function handedOnOf(row: { billable: string; excluded: string }) {
  return { billable: thousandthsOf(row.billable), excluded: thousandthsOf(row.excluded) };
}

/** A material line as a source, priced by the article's list price and the customer's condition. */
function materialSource(
  line: MaterialConsumptionLine,
  totals: ReviewRow['material'][number] | undefined,
  articlePrice: ArticlePrice | undefined,
  condition: DayCondition | null,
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
    unit,
    unitLabel: INVENTORY_UNITS.find((candidate) => candidate.code === unit)?.shortLabel ?? unit,
    available: usedThousandths(line.events),
    handedOn: totals ? handedOnOf(totals) : { billable: 0, excluded: 0 },
    price: price && {
      unitPriceCents: price.amountCents,
      priceQuantity: price.priceQuantity,
      taxRateBasisPoints,
    },
    taxRateBasisPoints,
    cost: newestCostBasis(line.events),
    inOrder: totals?.fromOrder ?? false,
    notBillable: totals ? !totals.articleBillable : false,
  };
}

/** The customer's condition of `day` by the order's offer; null for none, `load_failed` on a failed read. */
async function readMaterialCondition(
  orgId: string,
  offerId: string,
  day: string,
): Promise<DayCondition | null | 'load_failed'> {
  try {
    const answer = await readOfferConditionOnDay(orgId, offerId, day, null);
    return answer === 'offer_not_found' ? null : answer.condition;
  } catch (error) {
    logReadFailure('readBillingReview: price condition read failed', error);
    return 'load_failed';
  }
}

/** The material of the work with uses or with what steps handed on, priced for today. */
async function readMaterialSources(
  context: ActionContext,
  work: BillingWork,
  row: ReviewRow,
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
  const firstOrder = row.orders[0];
  const [prices, condition] = await Promise.all([
    readArticlePrices([...new Set(lines.map((line) => line.itemId))], today),
    firstOrder ? readMaterialCondition(context.orgId, firstOrder.offerId, today) : null,
  ]);
  if (!prices.success || condition === 'load_failed') return null;
  const pricesByArticle = new Map(prices.prices.map((price) => [price.articleId, price]));
  return lines.map((line) =>
    materialSource(line, totals.get(line.lineId), pricesByArticle.get(line.itemId), condition),
  );
}

/**
 * The billing review of a job or project for Admin and Büro: its orders' lines
 * and its used material with what earlier steps handed on, and its steps with
 * their positions and kept costs. Without `material`, the used material and
 * today's article prices stay unread: a correction or a step of order lines
 * needs neither.
 */
export async function readBillingReview(
  rawWork: BillingWork,
  { material: withMaterial = true }: { material?: boolean } = {},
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
  const material =
    row.orders.length && withMaterial ? await readMaterialSources(caller.context, work.data, row) : [];
  if (!material) return { success: false, error: 'load_failed' };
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
  return {
    success: true,
    review: {
      work: { ...work.data, ...header },
      orders: row.orders.map((order) => ({
        id: order.id,
        offerNumber: order.offerNumber,
        sources: order.lines.map((line) => ({
          kind: 'auftragsumfang',
          id: line.id,
          number: line.number,
          name: line.name,
          unit: line.unit,
          unitLabel: line.unitLabel ?? line.unit,
          available: thousandthsOf(line.quantity),
          handedOn: handedOnOf(line),
          price: {
            unitPriceCents: line.unitPriceCents,
            priceQuantity: line.priceQuantity,
            taxRateBasisPoints: line.taxRateBasisPoints,
          },
          taxRateBasisPoints: line.taxRateBasisPoints,
          cost: null,
          inOrder: true,
          notBillable: false,
        })),
      })),
      material,
      steps: steps.map(({ createdBy, positions, ...step }) => ({
        ...step,
        positions: positions.map((position) => ({ ...position, costCents: costs.get(position.id) ?? null })),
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
 * billable or excluded with its reason. Admin and Büro only; no cost. E2c's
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
        stepId: step.id,
        stepNumber: step.number,
      })),
    ),
  };
}
