import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { formatSiteAddress } from '@/lib/clients/types';
import { logReadFailure } from '@/lib/data/read-request-cache';
import { formatProfileName } from '@/lib/members/profile-name';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { workLeadTargetSchema, type WorkLeadTarget } from '@/lib/projects/work-lead-types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { constrainedValue } from '@/lib/validation/constrained-value';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { signPriceSource } from '@/lib/price-catalog/price-source-proof';
import { positionCostSchema, storedSectionSchema } from './action-schemas';
import { decisionsOf } from './decision-reads';
import { skontoTierSchema, skontoTiersSchema, type SkontoTier } from './skonto-tiers';
import type { OfferListQuery, OfferPage } from './list-page';
import {
  OFFER_CHANNELS,
  OFFER_STATUSES,
  offerWorkKindSchema,
  type OfferDecisions,
  type OfferDetail,
  type OfferFreePosition,
  type OfferPreview,
  type OfferPriceSource,
  type OfferRevision,
  type OfferWithCosts,
  type OfferWorkKind,
} from './types';

// Internal readers: the page authorizes the current manager and resolves the
// organization before it calls one. A failed or malformed read throws; it
// never becomes an empty list or a missing offer.

const offerPageSchema = z.object({
  total: z.number().int().nonnegative(),
  hasAny: z.boolean(),
  rows: z
    .array(
      z.object({
        id: uuidSchema,
        offerNumber: z.string(),
        title: z.string(),
        status: z.string(),
        clientId: uuidSchema,
        clientName: z.string(),
        recipientName: z.string().nullable(),
        validUntil: z.iso.date(),
      }),
    )
    .max(LIST_PAGE_SIZE),
});

/** One page of the organization's offers, or of one customer's, newest first. */
export async function readOfferPage(
  organizationId: string,
  query: OfferListQuery,
  pageSize: number = LIST_PAGE_SIZE,
): Promise<OfferPage> {
  const admin = createSupabaseAdminClient();
  const selected = await admin.rpc('list_offer_page', {
    p_organization_id: organizationId,
    ...(query.status ? { p_status: query.status } : {}),
    p_search: query.search,
    ...(query.clientId ? { p_client_id: query.clientId } : {}),
    p_page: query.page,
    p_page_size: pageSize,
  });
  const parsed = offerPageSchema.safeParse(selected.data);
  if (selected.error || !parsed.success) throw new Error('offer_page_read_failed');
  return {
    total: parsed.data.total,
    hasAnyOffer: parsed.data.hasAny,
    entries: parsed.data.rows.map((row) => ({
      ...row,
      status: constrainedValue(OFFER_STATUSES, row.status, 'offers.status'),
    })),
  };
}

/**
 * „Einsatzort“ and „Verantwortlich“ of the one offer the list previews, Admin and Büro only. Unlike the
 * readers around it, a background read calls this one, so it authorizes the caller itself. An offer
 * of another organization is not found, and a failed lookup is never an offer without a site or owner.
 */
export async function readOfferPreview(offerId: string): Promise<ActionResult<{ preview: OfferPreview }>> {
  const caller = await resolveManagerContext();
  if (!caller.success) return caller;
  const admin = createSupabaseAdminClient();
  const offer = await admin
    .from('offers')
    .select('owner_user_id, client_sites(name, street, postal_code, city)')
    .eq('organization_id', caller.context.orgId)
    .eq('id', offerId)
    .maybeSingle();
  if (offer.error) {
    logReadFailure('offers.preview.offer_read_failed', offer.error);
    return { success: false, error: 'load_failed' };
  }
  if (!offer.data) return { success: false, error: 'offer_not_found' };
  const { owner_user_id: ownerId, client_sites: site } = offer.data;
  const owner = ownerId
    ? await admin.from('profiles').select('first_name, last_name, email').eq('id', ownerId).maybeSingle()
    : null;
  if (owner?.error) {
    logReadFailure('offers.preview.owner_read_failed', owner.error);
    return { success: false, error: 'load_failed' };
  }
  return {
    success: true,
    preview: {
      site: site && {
        name: site.name,
        address: formatSiteAddress({ street: site.street, postalCode: site.postal_code, city: site.city }),
      },
      ownerName: owner?.data ? formatProfileName(owner.data) : null,
    },
  };
}

const party = z.object({ id: uuidSchema, name: z.string() });
const offerSchema = z.object({
  id: uuidSchema,
  offerNumber: z.string(),
  title: z.string(),
  status: z.string(),
  version: z.number().int().positive(),
  contentVersion: z.number().int().positive(),
  validUntil: z.iso.date(),
  openingText: z.string(),
  closingText: z.string(),
  skontoTiers: skontoTiersSchema,
  client: party,
  site: party
    .extend({ street: z.string().nullable(), postalCode: z.string().nullable(), city: z.string().nullable() })
    .nullable(),
  contact: party.nullable(),
  recipient: party.extend({ address: z.string().nullable(), isDefault: z.boolean() }),
  owner: z
    .object({
      userId: uuidSchema,
      firstName: z.string().nullable(),
      lastName: z.string().nullable(),
      email: z.string().nullable(),
    })
    .nullable(),
  work: z
    .object({ kind: offerWorkKindSchema, id: uuidSchema, number: z.string().nullable(), title: z.string() })
    .nullable(),
  sections: z.array(storedSectionSchema),
});

const WORK_LABELS: Record<OfferWorkKind, string> = { job: 'Auftrag', project: 'Projekt', request: 'Anfrage' };

/** The offer `get_offer` answered, with the names its header shows and no cost. Throws on a malformed answer. */
function offerDetailOf(data: unknown): OfferDetail {
  const parsed = offerSchema.safeParse(data);
  if (!parsed.success) throw new Error('offer_read_failed');
  const { site, owner, work, ...offer } = parsed.data;
  return {
    ...offer,
    status: constrainedValue(OFFER_STATUSES, offer.status, 'offers.status'),
    site: site ? { id: site.id, name: site.name, address: formatSiteAddress(site) } : null,
    owner: owner
      ? {
          userId: owner.userId,
          name: formatProfileName({
            first_name: owner.firstName,
            last_name: owner.lastName,
            email: owner.email,
          }),
        }
      : null,
    work: work
      ? {
          kind: work.kind,
          id: work.id,
          label: `${WORK_LABELS[work.kind]} ${[work.number, work.title].filter(Boolean).join(' · ')}`,
        }
      : null,
  };
}

const priceSourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('listenpreis'), condition: z.null() }),
  z.object({
    kind: z.literal('kundenkondition'),
    condition: z.object({ id: uuidSchema, version: z.number().int().positive(), validFrom: z.iso.date() }),
  }),
  z.object({ kind: z.literal('manuell'), condition: z.null() }),
]);
/**
 * One offer of the organization with the names its header shows and no cost:
 * the read for its document (preview and send), which must never carry a
 * cost or margin. `null` when there is none.
 */
export async function readOffer(organizationId: string, offerId: string): Promise<OfferDetail | null> {
  const admin = createSupabaseAdminClient();
  const selected = await admin.rpc('get_offer', { p_organization_id: organizationId, p_offer_id: offerId });
  if (selected.error) throw new Error('offer_read_failed');
  if (selected.data === null) return null;
  return offerDetailOf(selected.data);
}

/** The Kunden-Nr. of one customer of the organization, for its offers' PDF; null when it has none. Throws on a failed read. */
export async function readCustomerNumber(organizationId: string, clientId: string): Promise<string | null> {
  const { data, error } = await createSupabaseAdminClient()
    .from('clients')
    .select('customer_number')
    .eq('organization_id', organizationId)
    .eq('id', clientId)
    .maybeSingle();
  if (error) throw new Error('offer_customer_read_failed');
  return data?.customer_number ?? null;
}

const packageSourceSchema = z.object({
  packageId: uuidSchema,
  versionId: uuidSchema,
  version: z.number().int().positive(),
  name: z.string(),
});
const offerWithCostsSchema = z.object({
  offer: z.unknown(),
  costs: z.array(z.array(positionCostSchema.nullable())),
  priceSources: z.array(z.array(priceSourceSchema.nullable())),
  packageSources: z.array(z.array(packageSourceSchema.nullable())),
});

/**
 * A stored price source as the editor holds it, signed again for this
 * Position's entry and price, so the next save keeps it while the Position
 * does. A Position saved before sources were kept reads as „manuell“.
 */
function priceSourceOf(
  stored: z.infer<typeof priceSourceSchema> | null,
  position: Pick<OfferFreePosition, 'source' | 'unit' | 'unitPriceCents' | 'priceQuantity'>,
  scope: { organizationId: string; offerId: string },
): OfferPriceSource {
  if (!stored || stored.kind === 'manuell' || !position.source) return { kind: 'manuell' };
  const proof = signPriceSource({
    ...scope,
    entry: { kind: position.source.kind, id: position.source.id },
    kind: stored.kind,
    conditionId: stored.condition?.id ?? null,
    unit: position.unit,
    unitPriceCents: position.unitPriceCents,
    priceQuantity: position.priceQuantity,
  });
  return stored.kind === 'listenpreis'
    ? { kind: 'listenpreis', proof }
    : { kind: 'kundenkondition', condition: stored.condition, proof };
}

function offerWithCostsOf(data: unknown, scope: { organizationId: string; offerId: string }): OfferWithCosts {
  const parsed = offerWithCostsSchema.safeParse(data);
  if (!parsed.success) throw new Error('offer_read_failed');
  const offer = offerDetailOf(parsed.data.offer);
  const { costs, priceSources, packageSources } = parsed.data;
  return {
    ...offer,
    sections: offer.sections.map((section, sectionIndex) => ({
      ...section,
      positions: section.positions.map((position, positionIndex) => {
        if (position.kind !== 'free') return position;
        const cost = costs[sectionIndex]?.[positionIndex];
        const priceSource = priceSources[sectionIndex]?.[positionIndex];
        const packageSource = packageSources[sectionIndex]?.[positionIndex];
        // The answers come from one statement: a missing entry is a broken read, never a cost of zero.
        if (cost === undefined || priceSource === undefined || packageSource === undefined) {
          throw new Error('offer_read_failed');
        }
        return {
          ...position,
          cost,
          priceSource: priceSourceOf(priceSource, position, scope),
          packageSource,
        };
      }),
    })),
  };
}

const revisionsSchema = z.array(
  z.object({
    revision: z.number().int().positive(),
    sentOn: z.iso.date(),
    channel: z.enum(OFFER_CHANNELS),
    validUntil: z.iso.date(),
    grossCents: z.number().int(),
    recipientName: z.string(),
    documentId: uuidSchema,
    sentBy: z
      .object({
        firstName: z.string().nullable(),
        lastName: z.string().nullable(),
        email: z.string().nullable(),
      })
      .nullable(),
  }),
);

/** The sent revisions as list_offer_revisions answers them, with who recorded each. */
function revisionsOf(data: unknown): OfferRevision[] {
  const parsed = revisionsSchema.safeParse(data);
  if (!parsed.success) throw new Error('offer_revisions_read_failed');
  return parsed.data.map(({ sentBy, ...revision }) => ({
    ...revision,
    sentBy: sentBy
      ? formatProfileName({ first_name: sentBy.firstName, last_name: sentBy.lastName, email: sentBy.email })
      : null,
  }));
}

/** The sent revisions of one offer of the organization, newest first; none for an offer never sent. */
export async function readOfferRevisions(organizationId: string, offerId: string): Promise<OfferRevision[]> {
  const admin = createSupabaseAdminClient();
  const selected = await admin.rpc('list_offer_revisions', {
    p_organization_id: organizationId,
    p_offer_id: offerId,
  });
  if (selected.error) throw new Error('offer_revisions_read_failed');
  return revisionsOf(selected.data);
}

const offerWithRevisionsSchema = z.object({
  offer: z.unknown(),
  revisions: z.unknown(),
  decisions: z.unknown(),
});

/**
 * One offer of the organization as the office's page reads it: its header
 * with the names it shows, its content with each priced Position's cost and price source,
 * its sent revisions and its decisions, all from one database snapshot, so a draft never shows
 * beside a revision sent after it. The caller has established Admin or Büro;
 * `null` when there is no such offer. A failed or malformed read throws.
 */
export async function readOfferWithRevisions(
  organizationId: string,
  offerId: string,
): Promise<{ offer: OfferWithCosts; revisions: OfferRevision[]; decisions: OfferDecisions } | null> {
  const admin = createSupabaseAdminClient();
  const selected = await admin.rpc('get_offer_with_revisions', {
    p_organization_id: organizationId,
    p_offer_id: offerId,
  });
  const parsed = offerWithRevisionsSchema.safeParse(selected.data);
  if (selected.error || !parsed.success) throw new Error('offer_read_failed');
  if (parsed.data.offer === null) return null;
  return {
    offer: offerWithCostsOf(parsed.data.offer, { organizationId, offerId }),
    revisions: revisionsOf(parsed.data.revisions),
    decisions: decisionsOf(parsed.data.decisions),
  };
}

// The work's „Skonto für Anzahlung“ for the Schlussrechnung
// (get_work_skonto_terms in
// supabase/migrations/20271020140000_record_skonto_tiers_with_the_charging_basis.sql).
// Unlike the readers above, it establishes the caller itself, as E2c calls it.
// E2a computes no deduction: the Schlussrechnung picks the tier the work's
// Anzahlungsrechnungen reached, among the tiers answered here.

/**
 * A job's or project's Skonto terms. `tiers` ordered by share, empty when
 * none were agreed. `source`: `angebot` when they come from the Annahme of
 * the work's orders: the one tier the customer ticked, none when the office
 * recorded „Keine Stufe angekreuzt“ (20271211140000), else, for an Annahme
 * without a choice, the accepted revision's tiers (20271204110000);
 * `abrechnungsgrundlage` when they are the newest version's of the charging
 * basis of work without an order; null for work without either.
 */
type WorkSkontoTerms = {
  tiers: SkontoTier[];
  source: 'angebot' | 'abrechnungsgrundlage' | null;
  /**
   * The tier the customer ticked at the Annahme, when every order of the
   * work ticked it. Null for work without an order, an Annahme of a revision
   * without tiers, with none ticked or of the previous build, or orders that
   * did not all tick one: then `tiers` holds what the Schlussrechnung may
   * pick from.
   */
  chosenTier: SkontoTier | null;
};

const workSkontoTermsSchema = z
  .object({
    orders: z.array(
      z.object({ tiers: skontoTiersSchema, chosenTier: skontoTierSchema.nullable().default(null) }),
    ),
    /** Null without a version, or when an order superseded the charging basis. */
    chargingBasis: z.object({ tiers: skontoTiersSchema }).nullable(),
  })
  .nullable();

/**
 * The Skonto terms of a job or project of the caller's organization, for
 * Admin and Büro: E2c's Schlussrechnung (werk-flow/werkflow-planning#650)
 * deducts by them, and the work's page shows them. `work_not_found` for any
 * other work. Its orders' Annahmen agree on one list of tiers; when
 * two orders' differ, `skonto_terms_conflict`, so no deduction rests on a
 * guess.
 */
export async function readWorkSkontoTerms(rawWork: WorkLeadTarget): Promise<ActionResult<WorkSkontoTerms>> {
  const work = workLeadTargetSchema.safeParse(rawWork);
  if (!work.success) return { success: false, error: 'invalid_input' };
  const caller = await resolveManagerContext();
  if (!caller.success) return caller;
  const { data, error } = await createSupabaseAdminClient().rpc('get_work_skonto_terms', {
    p_organization_id: caller.context.orgId,
    p_kind: work.data.targetType,
    p_work_id: work.data.targetId,
  });
  const answer = workSkontoTermsSchema.safeParse(data);
  if (error || !answer.success) {
    logReadFailure('readWorkSkontoTerms: get_work_skonto_terms failed', error);
    return { success: false, error: 'load_failed' };
  }
  if (!answer.data) return { success: false, error: 'work_not_found' };
  const [first, ...others] = answer.data.orders;
  if (!first) {
    const { chargingBasis } = answer.data;
    return chargingBasis
      ? { success: true, tiers: chargingBasis.tiers, source: 'abrechnungsgrundlage', chosenTier: null }
      : { success: true, tiers: [], source: null, chosenTier: null };
  }
  const agreed = JSON.stringify(first.tiers);
  if (others.some((order) => JSON.stringify(order.tiers) !== agreed)) {
    return { success: false, error: 'skonto_terms_conflict' };
  }
  // Orders that agree on their tiers but not all on a ticked one tick none together.
  const ticked = JSON.stringify(first.chosenTier);
  const chosenTier = others.every((order) => JSON.stringify(order.chosenTier) === ticked)
    ? first.chosenTier
    : null;
  return { success: true, tiers: first.tiers, source: 'angebot', chosenTier };
}
