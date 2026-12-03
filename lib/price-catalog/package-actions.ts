'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { isInventoryUnitCode } from '@/lib/inventory/units';
import { logError } from '@/lib/logging';
import { resolveActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import {
  readOfferPackageSchema,
  savePackageSchema,
  setPackageArchivedSchema,
  type ReadOfferPackageInput,
  type SavePackageInput,
  type SetPackageArchivedInput,
} from './action-schemas';
import { provenOfferCatalogLine, readOrganizationCatalogLine } from './catalog-lines';
import { readOrganizationPackage } from './package-reads';
import type { PackageInsert, PackageInsertLine, PackageLine, PackageSkipReason } from './packages';

// Admin and Büro keep the Leistungspakete and insert them into offers. Every
// action resolves the caller's organization and manager role on the server
// and passes only those; the database function checks the actor again and
// refuses every id outside the organization
// (supabase/migrations/20271003130000_fill_an_offer_from_leistungspakete.sql).

const PACKAGES_PATH = '/angebote/leistungspakete';

// The refusals save_offer_package raises.
const saveRefusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'package_not_found',
    'package_changed',
    'article_not_found',
    'leistung_not_found',
  ]),
);
const savedSchema = z.object({ packageId: uuidSchema, version: z.number().int().positive() });

/** The caller in the active organization, refused unless Admin or Büro. */
async function resolveManager() {
  const caller = await resolveActionContext();
  if (!caller.success) return caller;
  if (!caller.context.isManagerOrAbove) return { success: false as const, error: 'not_authorized' as const };
  return caller;
}

/**
 * Saves a Paket as its next version with all of its lines, in one database
 * call. A new Paket names no id; an archived one stays archived. Earlier versions, and every offer Position
 * inserted from them, stay as they are. A repeat under the same key answers
 * the first version.
 */
export async function savePackage(
  rawInput: SavePackageInput,
): Promise<ActionResult<{ packageId: string; version: number }>> {
  const parsed = savePackageSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await resolveManager();
    if (!caller.success) return caller;
    const { orgId, userId } = caller.context;
    const { data, error } = await createSupabaseAdminClient().rpc(
      'save_offer_package',
      rpcArgs('save_offer_package', {
        p_actor_id: userId,
        p_organization_id: orgId,
        p_package_id: input.packageId,
        p_expected_version: input.expectedVersion,
        p_attempt_key: input.attemptKey,
        p_name: input.name,
        p_lines: input.lines,
      }),
    );
    const saved = savedSchema.safeParse(data);
    if (error || !saved.success)
      return saveRefusal(error, 'save_failed', 'savePackage: save_offer_package failed');
    revalidatePath(PACKAGES_PATH);
    return { success: true, ...saved.data };
  } catch (error) {
    logError('savePackage: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/** Archives or restores a Paket. A repeat of the recorded state succeeds. */
export async function setPackageArchived(rawInput: SetPackageArchivedInput): Promise<ActionResult> {
  const parsed = setPackageArchivedSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await resolveManager();
    if (!caller.success) return caller;
    const { orgId, userId } = caller.context;
    const admin = createSupabaseAdminClient();
    const changed = admin
      .from('offer_packages')
      .update({ archived_at: input.archived ? new Date().toISOString() : null, updated_by: userId })
      .eq('organization_id', orgId)
      .eq('id', input.packageId);
    // Only a Paket in the other state changes, so a repeat keeps the first archive time.
    const { data, error } = await (
      input.archived ? changed.is('archived_at', null) : changed.not('archived_at', 'is', null)
    ).select('id');
    if (error) {
      logError('setPackageArchived: update failed', error);
      return { success: false, error: 'save_failed' };
    }
    if (data.length === 0) {
      const existing = await admin
        .from('offer_packages')
        .select('id')
        .eq('organization_id', orgId)
        .eq('id', input.packageId)
        .maybeSingle();
      if (existing.error) {
        logError('setPackageArchived: package read failed', existing.error);
        return { success: false, error: 'load_failed' };
      }
      if (!existing.data) return { success: false, error: 'package_not_found' };
    }
    // Another session may have made the change: this caller's view still needs the new state.
    revalidatePath(PACKAGES_PATH);
    return { success: true };
  } catch (error) {
    logError('setPackageArchived: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

// What a catalog read's refusal of one line means for the insert: the line is left out, said why.
const SKIPPED: Readonly<Record<string, PackageSkipReason>> = {
  source_archived: 'archived',
  source_unpriced: 'unpriced',
  source_tax_rate_unsupported: 'tax_rate',
  source_not_found: 'not_found',
};

type LineRead = { line: PackageInsertLine } | { skipped: PackageSkipReason } | { failed: string };

/** One Paket line priced for the offer by the catalog line rule; a free line keeps its own values. */
async function insertLine(
  line: PackageLine,
  scope: { organizationId: string; offerId: string },
): Promise<LineRead> {
  if (line.kind === 'free') {
    if (line.unitPriceCents === null || line.taxRateBasisPoints === null) return { failed: 'load_failed' };
    return {
      line: {
        kind: 'free',
        quantity: line.quantity,
        name: line.name,
        description: line.description,
        unit: isInventoryUnitCode(line.unit) ? line.unit : null,
        unitPriceCents: line.unitPriceCents,
        taxRateBasisPoints: line.taxRateBasisPoints,
      },
    };
  }
  // The database keeps a catalog line's entry: a missing one is a broken read.
  if (!line.entryId) return { failed: 'load_failed' };
  // An archived entry is left out before its price is read.
  if (line.archived) return { skipped: 'archived' };
  const ref = { kind: line.kind, id: line.entryId };
  const read = await readOrganizationCatalogLine(
    scope.organizationId,
    ref,
    'ask',
    'readOfferPackage',
    scope.offerId,
  );
  if (!read.success) {
    const skipped = SKIPPED[read.error];
    return skipped ? { skipped } : { failed: read.error };
  }
  return {
    line: {
      kind: 'catalog',
      quantity: line.quantity,
      line: provenOfferCatalogLine(read.line, { ...scope, ref }),
    },
  };
}

/**
 * The newest version of a Paket of the caller's organization as new
 * Positionen of an offer of it, priced on today's Berlin date, the date a
 * draft offer carries, by the offer's customer's conditions, each with the
 * Paket's quantity. An archived article or Leistung, or one without a sale
 * price today, is left out and named. Nothing is written: the editor adds
 * every line or none, and its save stores them. Admin and Büro only, for an
 * offer in „Entwurf“.
 */
export async function readOfferPackage(
  rawInput: ReadOfferPackageInput,
): Promise<ActionResult<PackageInsert>> {
  const parsed = readOfferPackageSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const { offerId, packageId } = parsed.data;
  try {
    const caller = await resolveManager();
    if (!caller.success) return caller;
    const organizationId = caller.context.orgId;
    const [found, offer] = await Promise.all([
      readOrganizationPackage(organizationId, packageId),
      // A Paket of only free lines reads no condition of the offer: the offer is checked here.
      createSupabaseAdminClient()
        .from('offers')
        .select('id, status')
        .eq('organization_id', organizationId)
        .eq('id', offerId)
        .maybeSingle(),
    ]);
    if (offer.error) {
      logError('readOfferPackage: offer read failed', offer.error);
      return { success: false, error: 'load_failed' };
    }
    if (!offer.data) return { success: false, error: 'offer_not_found' };
    // Only a draft takes new Positionen; a stale editor learns now, not at its save.
    if (offer.data.status !== 'entwurf') return { success: false, error: 'offer_not_editable' };
    if (!found) return { success: false, error: 'package_not_found' };
    if (found.archived) return { success: false, error: 'package_archived' };
    const reads = await Promise.all(found.lines.map((line) => insertLine(line, { organizationId, offerId })));
    const failed = reads.find((read) => 'failed' in read);
    if (failed && 'failed' in failed) return { success: false, error: failed.failed };
    return {
      success: true,
      source: { packageId: found.id, versionId: found.versionId, version: found.version, name: found.name },
      lines: reads.flatMap((read) => ('line' in read ? [read.line] : [])),
      skipped: reads.flatMap((read, index) =>
        'skipped' in read ? [{ name: found.lines[index]?.name ?? '', reason: read.skipped }] : [],
      ),
    };
  } catch (error) {
    logError('readOfferPackage: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}
