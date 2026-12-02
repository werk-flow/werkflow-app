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
import { resolveActionContext, type ActionContext } from '@/lib/org/action-context';
import { readOfferConditionOnDay } from '@/lib/price-catalog/customer-prices';
import { resolveCatalogPrice, type DayCondition } from '@/lib/price-catalog/customer-conditions';
import { workLeadTargetSchema } from '@/lib/projects/work-lead-types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { newestCostBasis, thousandthsOf, usedThousandths } from './billing-quantities';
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
// supabase/migrations/20270801120000_review_billable_work_per_billing_step.sql).
// Only Admin and Büro read them. The office's review carries the kept costs;
// the reader for invoice drafts carries none.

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
  costCents: z.number().int().nullable(),
  costAmountCents: z.number().int().nullable(),
  costPriceQuantity: z.literal(PRICE_QUANTITIES).nullable(),
});

/** A position as the reader for invoice drafts passes it on: without its cost. */
const reviewedPositionSchema = positionSchema.omit({
  costCents: true,
  costAmountCents: true,
  costPriceQuantity: true,
});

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

type Failure = { success: false; error: string };

async function managerContext(): Promise<{ success: true; context: ActionContext } | Failure> {
  const caller = await resolveActionContext();
  if (!caller.success) return caller;
  if (!caller.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
  return caller;
}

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

/** The job's or project's number, title and detail route; null for none of the organization. */
async function readWorkHeader(orgId: string, work: BillingWork) {
  const admin = createSupabaseAdminClient();
  if (work.targetType === 'project') {
    const { data, error } = await loggedRead(
      'readBillingReview: projects read failed',
      admin
        .from('projects')
        .select('id, project_number, name')
        .eq('organization_id', orgId)
        .eq('id', work.targetId)
        .maybeSingle(),
    );
    if (error) return 'load_failed';
    return (
      data && {
        number: data.project_number ?? '',
        title: data.name,
        href: projectDetailHref({ id: data.id, projectNumber: data.project_number }),
      }
    );
  }
  const { data, error } = await loggedRead(
    'readBillingReview: jobs read failed',
    admin
      .from('jobs')
      .select('id, job_number, title, job_project:projects!jobs_project_id_fkey(id, project_number)')
      .eq('organization_id', orgId)
      .eq('id', work.targetId)
      .maybeSingle(),
  );
  if (error) return 'load_failed';
  return (
    data && {
      number: data.job_number ?? '',
      title: data.title ?? 'Auftrag',
      href: jobDetailHref(
        { id: data.id, jobNumber: data.job_number },
        data.job_project && { id: data.job_project.id, projectNumber: data.job_project.project_number },
      ),
    }
  );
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
 * their positions and kept costs.
 */
export async function readBillingReview(
  rawWork: BillingWork,
): Promise<ActionResult<{ review: BillingReview }>> {
  const work = workLeadTargetSchema.safeParse(rawWork);
  if (!work.success) return { success: false, error: 'invalid_input' };
  const caller = await managerContext();
  if (!caller.success) return caller;
  const [header, row] = await Promise.all([
    readWorkHeader(caller.context.orgId, work.data),
    readReviewRow(caller.context.orgId, work.data),
  ]);
  if (header === 'load_failed' || !row) return { success: false, error: 'load_failed' };
  if (!header) return { success: false, error: 'work_not_found' };
  const material = row.orders.length ? await readMaterialSources(caller.context, work.data, row) : [];
  if (!material) return { success: false, error: 'load_failed' };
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
      steps: row.steps.map(({ createdBy, positions, ...step }) => ({
        ...step,
        positions: positions.map(({ costAmountCents, costPriceQuantity, ...position }) => ({
          ...position,
          costBasis:
            costAmountCents !== null && costPriceQuantity !== null
              ? { amountCents: costAmountCents, priceQuantity: costPriceQuantity }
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
  const caller = await managerContext();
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
