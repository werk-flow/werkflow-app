import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { readArticlePrices, readArticlePricesAs } from '@/lib/inventory/article-prices';
import type { PriceQuantity } from '@/lib/inventory/line-amount';
import type { InventoryUnitCode } from '@/lib/inventory/units';
import type { InvoiceLineSourceRef, OfferCatalogLine } from '@/lib/invoices/line-sources';
import { INVOICE_TAX_RATES, type InvoiceTaxRate } from '@/lib/invoices/types';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { constrainedValue } from '@/lib/validation/constrained-value';
import {
  conditionLineKind,
  resolveCatalogPrice,
  type CatalogPriceSource,
  type DayCondition,
} from './customer-conditions';
import { readOfferConditionOnDay } from './customer-prices';
import { readLeistungPrices, readLeistungPricesAs } from './leistung-prices';
import { signPriceSource } from './price-source-proof';
import { LEISTUNG_KINDS, type LeistungKind } from './types';

// A new line from the catalog: a Leistung or an article with its name, unit,
// tax rate and today's net sale price (Berlin), read through the readers of
// E2a (readLeistungPrices) and E1 (readArticlePrices). An invoice line, an
// offer Position (lib/invoices/line-source-actions.ts) and each line of a
// Leistungspaket inserted into an offer (package-actions.ts) take this one
// rule. For an offer its customer's conditions apply (resolveCatalogPrice),
// and the line names where its price came from with the server's proof of it
// (price-source-proof.ts). The caller has established Admin or Büro of the
// organization.

/** A line before an offer's proof: invoices drop the source, offers sign it. */
export type CatalogLine = Omit<OfferCatalogLine, 'priceSource'> & { priceSource: CatalogPriceSource };
/** A unit outside the list: an invoice refuses the entry, an offer asks the office for a unit. */
export type UnitOutsideList = 'refuse' | 'ask';

/** The longest name and description a line keeps (the invoice_lines checks). */
const NAME_MAX = 200;
const DESCRIPTION_MAX = 2000;

type SourceFacts = {
  number: string | null;
  name: string;
  description: string;
  archived: boolean;
  /** A Leistung's kind, which picks its customer discount; null for an article. */
  leistungKind: LeistungKind | null;
};
type SourceAmount = { amountCents: number; priceQuantity: PriceQuantity };
type SourcePrice = {
  unit: InventoryUnitCode | null;
  salePrice: SourceAmount | null;
  /** An article's purchase price or a Leistung's cost rate on the day. */
  cost: SourceAmount | null;
  taxRateBasisPoints: number;
};

function taxRateOf(basisPoints: number): InvoiceTaxRate | null {
  return INVOICE_TAX_RATES.find((rate) => rate === basisPoints) ?? null;
}

/**
 * The line, or the reason the catalog entry cannot become one today. With a
 * customer's condition, its own price or discount sets the price.
 */
function catalogLine(
  ref: InvoiceLineSourceRef,
  facts: SourceFacts,
  price: SourcePrice,
  unitOutsideList: UnitOutsideList,
  condition: DayCondition | null,
): ActionResult<{ line: CatalogLine }> {
  if (facts.archived) return { success: false, error: 'source_archived' };
  const resolved = resolveCatalogPrice({
    listPrice: price.salePrice,
    lineKind: conditionLineKind(
      facts.leistungKind ? { kind: 'leistung', leistungKind: facts.leistungKind } : { kind: 'article' },
    ),
    condition,
  });
  if (!resolved) return { success: false, error: 'source_unpriced' };
  if (!price.unit && unitOutsideList === 'refuse') return { success: false, error: 'source_unit_unknown' };
  const taxRateBasisPoints = taxRateOf(price.taxRateBasisPoints);
  if (taxRateBasisPoints === null) return { success: false, error: 'source_tax_rate_unsupported' };
  return {
    success: true,
    line: {
      name: facts.name.trim().slice(0, NAME_MAX),
      description: facts.description.trim().slice(0, DESCRIPTION_MAX),
      unit: price.unit,
      unitPriceCents: resolved.amountCents,
      priceQuantity: resolved.priceQuantity,
      taxRateBasisPoints,
      source: { ...ref, number: facts.number, name: facts.name, archived: facts.archived },
      priceSource: resolved.source,
      cost: price.cost && { amountCents: price.cost.amountCents, priceQuantity: price.cost.priceQuantity },
    },
  };
}

async function leistungFacts(organizationId: string, id: string): Promise<SourceFacts | null | 'failed'> {
  const { data, error } = await createSupabaseAdminClient()
    .from('leistungen')
    .select('leistung_number, name, description, kind, archived_at')
    .eq('organization_id', organizationId)
    .eq('id', id)
    .maybeSingle();
  if (error) return 'failed';
  return data
    ? {
        number: data.leistung_number,
        name: data.name,
        description: data.description,
        archived: data.archived_at !== null,
        leistungKind: constrainedValue(LEISTUNG_KINDS, data.kind, 'leistungen.kind'),
      }
    : null;
}

async function articleFacts(organizationId: string, id: string): Promise<SourceFacts | null | 'failed'> {
  const { data, error } = await createSupabaseAdminClient()
    .from('inventory_items')
    .select('internal_sku, name, description, is_active')
    .eq('organization_id', organizationId)
    .eq('id', id)
    .maybeSingle();
  if (error) return 'failed';
  return data
    ? {
        number: data.internal_sku,
        name: data.name,
        description: data.description ?? '',
        archived: !data.is_active,
        leistungKind: null,
      }
    : null;
}

/** The readers that price a source on a day: the session's, or a named caller's. */
type PriceReaders = {
  leistungen: typeof readLeistungPrices;
  articles: typeof readArticlePrices;
};

const SESSION_READERS: PriceReaders = { leistungen: readLeistungPrices, articles: readArticlePrices };

/** Today's price of the source, through its domain's reader; null when the reader left it out. */
async function sourcePrice(
  ref: InvoiceLineSourceRef,
  today: string,
  readers: PriceReaders,
): Promise<SourcePrice | null | 'failed'> {
  if (ref.kind === 'leistung') {
    const read = await readers.leistungen([ref.id], today);
    if (!read.success) return 'failed';
    const price = read.prices.find((entry) => entry.leistungId === ref.id);
    return price ? { ...price, cost: price.costRate } : null;
  }
  const read = await readers.articles([ref.id], today);
  if (!read.success) return 'failed';
  const price = read.prices.find((entry) => entry.articleId === ref.id);
  return price ? { ...price, cost: price.purchaseCost } : null;
}

/**
 * A new line from the source of the organization on today's Berlin date; for
 * an offer (`offerId`) with its customer's conditions of that day.
 */
export async function readOrganizationCatalogLine(
  organizationId: string,
  ref: InvoiceLineSourceRef,
  unitOutsideList: UnitOutsideList,
  action: string,
  offerId: string | null,
): Promise<ActionResult<{ line: CatalogLine }>> {
  return readCatalogLineWith(SESSION_READERS, organizationId, ref, unitOutsideList, action, offerId);
}

/**
 * `readOrganizationCatalogLine` for a caller the server established without
 * the session's active organization, such as a WerkFlow KI turn's: its
 * organization and role price the line.
 */
export async function readCatalogLineAs(
  caller: ActionContext,
  ref: InvoiceLineSourceRef,
  unitOutsideList: UnitOutsideList,
  action: string,
  offerId: string | null,
): Promise<ActionResult<{ line: CatalogLine }>> {
  const readers: PriceReaders = {
    leistungen: (ids, onDate) => readLeistungPricesAs(caller, ids, onDate),
    articles: (ids, onDate) => readArticlePricesAs(caller, ids, onDate),
  };
  return readCatalogLineWith(readers, caller.orgId, ref, unitOutsideList, action, offerId);
}

async function readCatalogLineWith(
  readers: PriceReaders,
  organizationId: string,
  ref: InvoiceLineSourceRef,
  unitOutsideList: UnitOutsideList,
  action: string,
  offerId: string | null,
): Promise<ActionResult<{ line: CatalogLine }>> {
  const today = getBusinessTodayIso();
  const [facts, price, customer] = await Promise.all([
    ref.kind === 'leistung' ? leistungFacts(organizationId, ref.id) : articleFacts(organizationId, ref.id),
    sourcePrice(ref, today, readers),
    offerId
      ? readOfferConditionOnDay(
          organizationId,
          offerId,
          today,
          ref.kind === 'leistung' ? ref.id : null,
        ).catch(() => 'failed' as const)
      : { condition: null },
  ]);
  if (facts === 'failed' || price === 'failed' || customer === 'failed') {
    logError(`${action}: catalog read failed`, { code: ref.kind });
    return { success: false, error: 'load_failed' };
  }
  if (customer === 'offer_not_found') return { success: false, error: 'offer_not_found' };
  if (!facts || !price) return { success: false, error: 'source_not_found' };
  return catalogLine(ref, facts, price, unitOutsideList, customer.condition);
}

/** An offer's line with the server's proof of its price source for this offer and entry. */
export function provenOfferCatalogLine(
  line: CatalogLine,
  scope: { organizationId: string; offerId: string; ref: InvoiceLineSourceRef },
): OfferCatalogLine {
  const { organizationId, offerId, ref } = scope;
  const proof = signPriceSource({
    organizationId,
    offerId,
    entry: { kind: ref.kind, id: ref.id },
    kind: line.priceSource.kind,
    conditionId: line.priceSource.kind === 'kundenkondition' ? line.priceSource.condition.id : null,
    unit: line.unit,
    unitPriceCents: line.unitPriceCents,
    priceQuantity: line.priceQuantity,
  });
  return { ...line, priceSource: { ...line.priceSource, proof } };
}
