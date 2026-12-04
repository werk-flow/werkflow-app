import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { logReadFailure } from '@/lib/data/read-request-cache';
import { formatProfileName } from '@/lib/members/profile-name';
import { resolveActionContext } from '@/lib/org/action-context';
import { skontoTiersSchema } from '@/lib/offers/skonto-tiers';
import { workLeadTargetSchema, type WorkLeadTarget } from '@/lib/projects/work-lead-types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { chargingPricingSchema, ORDER_CHANNELS, type ChargingBasisVersion } from './charging-basis';

// The one reader of a work's Abrechnungsgrundlage (get_work_charging_bases in
// supabase/migrations/20271003160000_record_skonto_tiers_with_the_charging_basis.sql),
// for Admin and Büro. Only the server reads the table, with the service role,
// after the manager check: a field worker reads no rate and no price.

const versionsSchema = z.array(
  z.object({
    id: uuidSchema,
    version: z.number().int().positive(),
    reason: z.string().nullable(),
    kind: z.enum(['nach_aufwand', 'festpreis']),
    fixedPriceCents: z.number().int().nullable(),
    fixedPriceText: z.string().nullable(),
    pricing: chargingPricingSchema.nullable(),
    skontoTiers: skontoTiersSchema,
    orderedByName: z.string(),
    orderedOn: z.iso.date(),
    orderChannel: z.enum(ORDER_CHANNELS),
    note: z.string(),
    recordedAt: z.string(),
    recordedBy: z
      .object({
        firstName: z.string().nullable(),
        lastName: z.string().nullable(),
        email: z.string().nullable(),
      })
      .nullable(),
  }),
);
type VersionRow = z.infer<typeof versionsSchema>[number];

function basisOf(row: VersionRow): ChargingBasisVersion['basis'] | null {
  if (row.kind === 'nach_aufwand') return row.pricing && { kind: 'nach_aufwand', pricing: row.pricing };
  return row.fixedPriceCents === null || row.fixedPriceText === null
    ? null
    : { kind: 'festpreis', fixedPriceCents: row.fixedPriceCents, fixedPriceText: row.fixedPriceText };
}

/** A job's versions; a job the job read found without one reads none. */
export async function readJobChargingBases(
  jobId: string,
  hasChargingBasis: boolean | undefined,
): Promise<ActionResult<{ versions: ChargingBasisVersion[] }>> {
  return hasChargingBasis
    ? readWorkChargingBases({ targetType: 'job', targetId: jobId })
    : { success: true, versions: [] };
}

/**
 * The charging basis versions of a job or project, newest first, each with a
 * stable id: the newest is the work's baseline, the others its history.
 */
export async function readWorkChargingBases(
  rawTarget: WorkLeadTarget,
): Promise<ActionResult<{ versions: ChargingBasisVersion[] }>> {
  const target = workLeadTargetSchema.safeParse(rawTarget);
  if (!target.success) return { success: false, error: 'invalid_input' };
  const caller = await resolveActionContext();
  if (!caller.success) return caller;
  if (!caller.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
  const { data, error } = await createSupabaseAdminClient().rpc('get_work_charging_bases', {
    p_organization_id: caller.context.orgId,
    p_kind: target.data.targetType,
    p_work_id: target.data.targetId,
  });
  const rows = versionsSchema.safeParse(data);
  if (error || !rows.success) {
    logReadFailure('readWorkChargingBases: get_work_charging_bases failed', error);
    return { success: false, error: 'load_failed' };
  }
  const versions: ChargingBasisVersion[] = [];
  for (const row of rows.data) {
    const basis = basisOf(row);
    if (!basis) {
      logReadFailure('readWorkChargingBases: malformed version', null);
      return { success: false, error: 'load_failed' };
    }
    versions.push({
      id: row.id,
      version: row.version,
      reason: row.reason,
      basis,
      skontoTiers: row.skontoTiers,
      orderedByName: row.orderedByName,
      orderedOn: row.orderedOn,
      orderChannel: row.orderChannel,
      note: row.note,
      recordedAt: row.recordedAt,
      recordedBy: row.recordedBy
        ? formatProfileName({
            first_name: row.recordedBy.firstName,
            last_name: row.recordedBy.lastName,
            email: row.recordedBy.email,
          })
        : null,
    });
  }
  return { success: true, versions };
}
