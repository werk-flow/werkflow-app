import type { PriceQuantity } from '@/lib/inventory/line-amount';
import type { InventoryUnitCode } from '@/lib/inventory/units';
import type { CatalogPriceSource } from '@/lib/price-catalog/customer-conditions';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import type { InvoiceLineValues, InvoiceTaxRate } from './types';

// The source of an invoice line: the Leistung or article it was copied from
// with that day's price
// (supabase/migrations/20270112100000_keep_the_catalog_source_of_invoice_lines.sql),
// or the reviewed position of a billing step it bills
// (supabase/migrations/20271003100000_draft_an_invoice_from_a_billing_step.sql).
// The copied values are the line's own; the source only says where they came from.

/** The catalog kinds, which the office picks a new line from. */
export const INVOICE_LINE_SOURCE_KINDS = ['leistung', 'article'] as const;
export const invoiceLineSourceKindSchema = z.enum(INVOICE_LINE_SOURCE_KINDS);
export type InvoiceLineSourceKind = z.infer<typeof invoiceLineSourceKindSchema>;

/** Every kind a draft line keeps: a catalog entry, or a reviewed position, which only a draft from a step adds. */
const draftLineSourceKindSchema = z.enum([...INVOICE_LINE_SOURCE_KINDS, 'billing_position']);
type DraftLineSourceKind = z.infer<typeof draftLineSourceKindSchema>;

export const INVOICE_LINE_SOURCE_LABELS: Record<DraftLineSourceKind, string> = {
  leistung: 'Leistung',
  article: 'Artikel',
  billing_position: 'Abrechnungsschritt',
};

/** What a catalog pick sends: the kind and the id. */
export const invoiceLineSourceRefSchema = z.object({ kind: invoiceLineSourceKindSchema, id: uuidSchema });
export type InvoiceLineSourceRef = z.infer<typeof invoiceLineSourceRefSchema>;

/** What a draft save sends and stores: the kind and the id. */
export const draftLineSourceRefSchema = z.object({ kind: draftLineSourceKindSchema, id: uuidSchema });
type DraftLineSourceRef = z.infer<typeof draftLineSourceRefSchema>;

const sourceFacts = { number: z.string().nullable(), name: z.string(), archived: z.boolean() };

/** What the editor shows of a catalog entry: its number, name and whether it is archived now. */
export const invoiceLineSourceSchema = invoiceLineSourceRefSchema.extend(sourceFacts);
export type InvoiceLineSource = z.infer<typeof invoiceLineSourceSchema>;

/** What the editor shows of a line's source; a position's number is its step's. */
export const draftLineSourceSchema = draftLineSourceRefSchema.extend(sourceFacts);
export type DraftLineSource = z.infer<typeof draftLineSourceSchema>;

/** A line as the editor saves it: its values and its source, if it came from the catalog or a step. */
export type InvoiceDraftLine = InvoiceLineValues & { source: DraftLineSourceRef | null };

/** A new line from the catalog with today's price, as the server read it; the editor copies it. */
export type InvoiceCatalogLine = {
  name: string;
  description: string;
  unit: InventoryUnitCode;
  unitPriceCents: number;
  priceQuantity: PriceQuantity;
  taxRateBasisPoints: InvoiceTaxRate;
  source: InvoiceLineSource;
};

/**
 * A new offer Position from an article or a Leistung, as the server read it:
 * an invoice line's values, except that `unit` is null for a stored unit
 * outside the list („Einheit prüfen“), which the offer editor asks for before
 * it saves, and with the entry's net cost per price quantity on the same day
 * (an article's purchase price, a Leistung's cost rate), null when it keeps
 * none, and where its price came from: the list price or the offer's
 * customer's condition. An invoice line never carries a cost.
 */
export type OfferCatalogLine = Omit<InvoiceCatalogLine, 'unit'> & {
  unit: InventoryUnitCode | null;
  cost: { amountCents: number; priceQuantity: PriceQuantity } | null;
  /** With the server's proof, which a save needs to keep the source (lib/price-catalog/price-source-proof.ts). */
  priceSource: CatalogPriceSource & { proof: string };
};

/** „Leistung L-7 · Monteurstunde“, „Abrechnungsschritt 2 · Heizkörper tauschen“ */
export function lineSourceLabel(source: DraftLineSource): string {
  return `${INVOICE_LINE_SOURCE_LABELS[source.kind]} ${[source.number, source.name].filter(Boolean).join(' · ')}`;
}
