import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { loggedRead, logReadFailure } from '@/lib/data/read-request-cache';
import { readJobAssignmentOfUser, readOrganizationJob } from '@/lib/jobs/job-access-reads';
import { formatProfileName } from '@/lib/members/profile-name';
import { acceptedScopeSchema, scopeTotals } from '@/lib/offers/accepted-scope';
import { resolveActionContext } from '@/lib/org/action-context';
import { workLeadTargetSchema, type WorkLeadTarget } from '@/lib/projects/work-lead-types';
import { isWorkLeadOf } from '@/lib/responsibilities/work-lead';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { Constants } from '@werkflow/database-types';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { chargingPricingSchema } from './charging-basis';
import { readOfficeWorkExtras } from './extra-reads';
import type { WorkExtras } from './extra-types';
import { fieldScopeFrom } from './field-scope';
import type { FieldScopeOrder, JobOrderPresence, OfferExtra, OfferWork, WorkOrder } from './types';

// The reads of orders (get_work_orders, get_work_scope and get_offer_order in
// supabase/migrations/20270701160000_convert_an_accepted_offer_into_work_once.sql,
// with their changes and get_offer_extra in
// 20271020130000_price_a_nachtrag_as_an_offer_and_add_its_change_to_the_order.sql).
// Only the server reads the order tables, with the service role, after it
// has established who may read what: the office reads an order with its
// prices; an assigned field worker and the project lead read its scope only.

type WorkTarget = WorkLeadTarget;

export const personSchema = z
  .object({ firstName: z.string().nullable(), lastName: z.string().nullable(), email: z.string().nullable() })
  .nullable();

const acceptedSchema = z.object({
  offerId: uuidSchema,
  offerNumber: z.string(),
  revision: z.number().int().positive(),
  acceptedByName: z.string(),
  acceptedOn: z.iso.date(),
  scope: acceptedScopeSchema,
  netCents: z.number().int(),
  taxCents: z.number().int(),
  grossCents: z.number().int(),
});

const ordersSchema = z.array(
  acceptedSchema.extend({
    id: uuidSchema,
    convertedAt: z.string(),
    convertedBy: personSchema,
    changes: z.array(
      acceptedSchema.extend({
        acceptanceId: uuidSchema,
        extraTitle: z.string(),
        decision: z.enum(Constants.public.Enums.order_extra_decision),
        priceStatus: z.enum(Constants.public.Enums.order_extra_price_status),
      }),
    ),
    rateChanges: z.array(
      z.object({
        agreementId: uuidSchema,
        priceDay: z.iso.date(),
        agreedAt: z.string(),
        agreedBy: personSchema,
        pricing: chargingPricingSchema,
        extraTitle: z.string(),
        decision: z.enum(Constants.public.Enums.order_extra_decision),
        priceStatus: z.enum(Constants.public.Enums.order_extra_price_status),
      }),
    ),
  }),
);

/** The frozen totals of an Annahme as one value. */
function totalsOf<Row extends { netCents: number; taxCents: number; grossCents: number }>({
  netCents,
  taxCents,
  grossCents,
  ...row
}: Row) {
  return { ...row, totals: { netCents, taxCents, grossCents } };
}

const offerWorkSchema = z
  .object({
    kind: z.enum(['job', 'project']),
    workId: uuidSchema,
    number: z.string(),
    title: z.string(),
    projectNumber: z.string().nullable(),
  })
  .nullable();

type WorkOrdersRead = ActionResult<{ orders: WorkOrder[]; extras: WorkExtras | null }>;

/**
 * The orders of a job or project with their prices, and its Nachträge with
 * theirs, for Admin and Büro. Work without an order reads no Nachtrag here,
 * so its `extras` are null. `withOrders` false reads the Nachträge only: a
 * job of an ordered project holds no order of its own, and work with a
 * Festpreis none at all. `ordered` says whether an order is the Nachträge's
 * baseline; only one agrees a Nachtrag „nach Aufwand“.
 */
export async function readWorkOrders(
  rawTarget: WorkTarget,
  withOrders = true,
  ordered = withOrders,
): Promise<WorkOrdersRead> {
  const target = workLeadTargetSchema.safeParse(rawTarget);
  if (!target.success) return { success: false, error: 'invalid_input' };
  const caller = await resolveActionContext();
  if (!caller.success) return caller;
  if (!caller.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
  const { data, error } = withOrders
    ? await createSupabaseAdminClient().rpc('get_work_orders', {
        p_organization_id: caller.context.orgId,
        p_kind: target.data.targetType,
        p_work_id: target.data.targetId,
      })
    : { data: [], error: null };
  const orders = ordersSchema.safeParse(data);
  if (error || !orders.success) {
    logReadFailure('readWorkOrders: get_work_orders failed', error);
    return { success: false, error: 'load_failed' };
  }
  const items =
    withOrders && orders.data.length === 0
      ? null
      : await readOfficeWorkExtras(caller.context.orgId, target.data);
  if (items === 'load_failed') return { success: false, error: 'load_failed' };
  const read: WorkOrder[] = [];
  for (const { convertedBy, changes, rateChanges, ...order } of orders.data) {
    const released = changes.filter((change) => change.decision === 'released');
    // The sum over the order and its released changes, by the offer's line and VAT rule.
    const totalsWithChanges =
      released.length === 0 ? null : scopeTotals([order.scope, ...released.map((change) => change.scope)]);
    if (released.length > 0 && !totalsWithChanges) {
      logReadFailure('readWorkOrders: the order with its changes is beyond the amount rule', null);
      return { success: false, error: 'load_failed' };
    }
    read.push({
      ...totalsOf(order),
      work: target.data,
      convertedBy: convertedBy
        ? formatProfileName({
            first_name: convertedBy.firstName,
            last_name: convertedBy.lastName,
            email: convertedBy.email,
          })
        : null,
      changes: changes.map(totalsOf),
      rateChanges: rateChanges.map(({ agreedBy, ...change }) => ({
        ...change,
        agreedBy: agreedBy
          ? formatProfileName({
              first_name: agreedBy.firstName,
              last_name: agreedBy.lastName,
              email: agreedBy.email,
            })
          : null,
      })),
      totalsWithChanges,
    });
  }
  return { success: true, extras: items && { work: target.data, items, ordered }, orders: read };
}

/**
 * Whether the caller may read the work's scope: Admin and Büro; for a job, an
 * employee assigned to it; for either, its „Projektleitung“. `load_failed`
 * when a fact could not be read, which never counts as access.
 */
async function mayReadScope(
  context: { orgId: string; userId: string; isManagerOrAbove: boolean },
  target: WorkTarget,
): Promise<boolean | 'load_failed'> {
  const admin = createSupabaseAdminClient();
  const work =
    target.targetType === 'job'
      ? await readOrganizationJob(context.orgId, target.targetId)
      : await loggedRead(
          'readWorkScope: projects read failed',
          admin
            .from('projects')
            .select('id')
            .eq('organization_id', context.orgId)
            .eq('id', target.targetId)
            .maybeSingle(),
        );
  if (work.error) return 'load_failed';
  if (!work.data) return false;
  if (context.isManagerOrAbove) return true;
  if (target.targetType === 'job') {
    const assignment = await readJobAssignmentOfUser(context.orgId, target.targetId, context.userId);
    if (assignment.error) return 'load_failed';
    if (assignment.data) return true;
  }
  return isWorkLeadOf(context, target);
}

/**
 * The scope of a job or project for the field and the project lead: the
 * orders bound to it and, for a job, to its project, as text, quantity and
 * unit. The answer's type holds no price.
 */
export async function readWorkScope(
  rawTarget: WorkTarget,
): Promise<ActionResult<{ scope: FieldScopeOrder[] }>> {
  const target = workLeadTargetSchema.safeParse(rawTarget);
  if (!target.success) return { success: false, error: 'invalid_input' };
  const caller = await resolveActionContext();
  if (!caller.success) return caller;
  const allowed = await mayReadScope(caller.context, target.data);
  if (allowed === 'load_failed') return { success: false, error: 'load_failed' };
  if (!allowed) return { success: false, error: 'not_authorized' };
  const { data, error } = await createSupabaseAdminClient().rpc('get_work_scope', {
    p_organization_id: caller.context.orgId,
    p_kind: target.data.targetType,
    p_work_id: target.data.targetId,
  });
  if (error) {
    logReadFailure('readWorkScope: get_work_scope failed', error);
    return { success: false, error: 'load_failed' };
  }
  try {
    return { success: true, scope: fieldScopeFrom(data) };
  } catch (parseError) {
    logReadFailure('readWorkScope: malformed scope', parseError);
    return { success: false, error: 'load_failed' };
  }
}

/** The work the organization's offer became, for the offer's page; null before its conversion. Throws on a failed read. */
export async function readOfferWork(organizationId: string, offerId: string): Promise<OfferWork | null> {
  const { data, error } = await createSupabaseAdminClient().rpc('get_offer_order', {
    p_organization_id: organizationId,
    p_offer_id: offerId,
  });
  const work = offerWorkSchema.safeParse(data);
  if (error || !work.success) throw new Error('offer_order_read_failed');
  if (!work.data) return null;
  const { workId, ...rest } = work.data;
  return { ...rest, id: workId };
}

const offerExtraSchema = z
  .object({
    extraId: uuidSchema,
    title: z.string(),
    current: z.boolean(),
    /** Empty for a Nachtragsangebot on a Festpreis Abrechnungsgrundlage, which changes no order. */
    orderOfferNumber: z.string(),
    baseline: z.enum(['order', 'festpreis']),
    work: offerWorkSchema.unwrap(),
  })
  .nullable();

/** The Nachtrag and order an offer of the organization prices, for its page; null for any other offer. Throws on a failed read. */
export async function readOfferExtra(organizationId: string, offerId: string): Promise<OfferExtra | null> {
  const { data, error } = await createSupabaseAdminClient().rpc('get_offer_extra', {
    p_organization_id: organizationId,
    p_offer_id: offerId,
  });
  const extra = offerExtraSchema.safeParse(data);
  if (error || !extra.success) throw new Error('offer_extra_read_failed');
  if (!extra.data) return null;
  const { baseline, orderOfferNumber, work: offerWork, ...rest } = extra.data;
  const { workId, ...work } = offerWork;
  return {
    ...rest,
    orderOfferNumber: baseline === 'festpreis' ? null : orderOfferNumber,
    work: { ...work, id: workId },
  };
}

/**
 * A job's orders and Nachträge with prices; a job of an ordered project, or
 * one holding Nachträge, reads its Nachträge only, a job the job read found
 * without either reads none.
 */
export async function readJobOrders(
  jobId: string,
  presence: JobOrderPresence | undefined,
): Promise<WorkOrdersRead> {
  return presence?.job || presence?.project || presence?.extras
    ? readWorkOrders({ targetType: 'job', targetId: jobId }, presence.job, presence.job || presence.project)
    : { success: true, orders: [], extras: null };
}

/** A job's scope for the field; a job whose work the job read found without an order reads none. */
export async function readJobScope(
  jobId: string,
  presence: JobOrderPresence | undefined,
): Promise<ActionResult<{ scope: FieldScopeOrder[] }>> {
  return presence ? readWorkScope({ targetType: 'job', targetId: jobId }) : { success: true, scope: [] };
}
