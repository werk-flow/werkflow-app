'use server';

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveActionContext } from '@/lib/org/action-context';
import {
  provenOfferCatalogLine,
  readOrganizationCatalogLine,
  type CatalogLine,
  type UnitOutsideList,
} from '@/lib/price-catalog/catalog-lines';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import {
  invoiceLineSourceRefSchema,
  type InvoiceCatalogLine,
  type InvoiceLineSourceRef,
  type OfferCatalogLine,
} from './line-sources';

// A draft line from the catalog: the office picks a Leistung or an article,
// and the server reads its name, unit, tax rate and today's net sale price
// by the one catalog line rule (lib/price-catalog/catalog-lines.ts). The
// editor copies the answer into a new line, where the office can still change
// every value before the save. An offer Position from an article or a
// Leistung takes the same rule (readOfferArticleLine, readOfferLeistungLine),
// except that an offer's customer's conditions apply: the offer's answer
// names where its price came from, with the server's proof of it, and adds
// the entry's cost, for the office's calculation. An invoice line keeps the
// list price.

type CatalogLineResult = ActionResult<{ line: InvoiceCatalogLine }>;
type OfferCatalogLineResult = ActionResult<{ line: OfferCatalogLine }>;
type CatalogLineRead = ActionResult<{ line: CatalogLine; organizationId: string }>;

/**
 * A new line from the source on today's Berlin date, for Admin and Büro of
 * its organization; for an offer (`offerId`) with its customer's conditions
 * of that day.
 */
async function readCatalogLine(
  ref: InvoiceLineSourceRef,
  unitOutsideList: UnitOutsideList,
  action: string,
  offerId: string | null,
): Promise<CatalogLineRead> {
  try {
    const caller = await resolveActionContext();
    if (!caller.success) return caller;
    if (!caller.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
    const { orgId } = caller.context;
    const line = await readOrganizationCatalogLine(orgId, ref, unitOutsideList, action, offerId);
    return line.success ? { ...line, organizationId: orgId } : line;
  } catch (error) {
    logError(`${action}: unexpected error`, error);
    return { success: false, error: 'unexpected_error' };
  }
}

/** An offer's line from the entry, with the server's proof of its price source. */
async function readOfferCatalogLine(
  ref: InvoiceLineSourceRef,
  offerId: string,
  action: string,
): Promise<OfferCatalogLineResult> {
  const read = await readCatalogLine(ref, 'ask', action, offerId);
  if (!read.success) return read;
  return {
    success: true,
    line: provenOfferCatalogLine(read.line, { organizationId: read.organizationId, offerId, ref }),
  };
}

/**
 * A new draft line from a Leistung or an article of the caller's
 * organization, priced on today's Berlin date. Admin and Büro only. Refuses
 * an archived entry, one without a sale price today, one with a unit outside
 * the list and one with a VAT rate a line does not offer.
 */
export async function readInvoiceLineSource(rawInput: InvoiceLineSourceRef): Promise<CatalogLineResult> {
  const parsed = invoiceLineSourceRefSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const read = await readCatalogLine(parsed.data, 'refuse', 'readInvoiceLineSource', null);
  if (!read.success) return read;
  // An invoice line takes no cost: the answer stays as before offers kept one.
  // Nor a price source: without a customer's condition it is the list price.
  const { unit, name, description, unitPriceCents, priceQuantity, taxRateBasisPoints, source } = read.line;
  return unit
    ? {
        success: true,
        line: { name, description, unit, unitPriceCents, priceQuantity, taxRateBasisPoints, source },
      }
    : { success: false, error: 'source_unit_unknown' };
}

/**
 * A new Position of an offer of the caller's organization from an article of
 * it, by the rule of an invoice line and priced on today's Berlin date, the
 * date a draft offer carries, by the offer's customer's conditions of that
 * day, with the article's purchase cost of that day. Admin and Büro only.
 * Unlike an invoice line, an article whose stored unit is outside the list
 * answers with `unit: null`: the offer editor asks the office for a unit
 * before it saves.
 */
export async function readOfferArticleLine(rawInput: {
  offerId: string;
  articleId: string;
}): Promise<OfferCatalogLineResult> {
  const parsed = z.object({ offerId: uuidSchema, articleId: uuidSchema }).safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const { offerId, articleId } = parsed.data;
  return readOfferCatalogLine({ kind: 'article', id: articleId }, offerId, 'readOfferArticleLine');
}

/**
 * A new offer Position from a Leistung of the caller's organization, as
 * readOfferArticleLine reads an article, with the cost rate of the price
 * version that applies today.
 */
export async function readOfferLeistungLine(rawInput: {
  offerId: string;
  leistungId: string;
}): Promise<OfferCatalogLineResult> {
  const parsed = z.object({ offerId: uuidSchema, leistungId: uuidSchema }).safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const { offerId, leistungId } = parsed.data;
  return readOfferCatalogLine({ kind: 'leistung', id: leistungId }, offerId, 'readOfferLeistungLine');
}
