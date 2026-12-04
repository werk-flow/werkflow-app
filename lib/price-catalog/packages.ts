import type { InvoiceCatalogLine, OfferCatalogLine } from '@/lib/invoices/line-sources';
import type { InvoiceTaxRate } from '@/lib/invoices/types';

// A Leistungspaket: a named, ordered set of lines that fills an offer's Titel
// in one step (supabase/migrations/20271003130000_fill_an_offer_from_leistungspakete.sql).
// A line is an article or a Leistung with a quantity, or a free line with its
// own text, unit, net price and VAT rate. Every save is a new version that
// never changes, so a Paket changed later never changes an offer that used it.

/** The most lines one Paket holds, as the database checks it. */
export const MAX_PACKAGE_LINES = 50;

export const PACKAGE_LINE_KINDS = ['article', 'leistung', 'free'] as const;
export type PackageLineKind = (typeof PACKAGE_LINE_KINDS)[number];

export const PACKAGE_LINE_KIND_LABELS: Record<PackageLineKind, string> = {
  article: 'Artikel',
  leistung: 'Leistung',
  free: 'Freie Position',
};

/** A line of a Paket's newest version, as the list and the insert read it. */
export type PackageLine = {
  kind: PackageLineKind;
  /** The article or Leistung; null for a free line. */
  entryId: string | null;
  /** The article's or Leistung's number now; null for a free line or an article without one. */
  number: string | null;
  /** A free line's own, a catalog line's entry's now. */
  name: string;
  /** A free line's own; empty for a catalog line, which takes its entry's at insert. */
  description: string;
  /** A unit code: a free line's own, a catalog line's entry's now. */
  unit: string;
  /** A decimal string with at most three decimals, in that unit. */
  quantity: string;
  /** A free line's net cents per one unit and its VAT rate; null for a catalog line. */
  unitPriceCents: number | null;
  taxRateBasisPoints: InvoiceTaxRate | null;
  /** The article or Leistung is archived now; an insert leaves the line out. */
  archived: boolean;
};

export type PackageListEntry = {
  id: string;
  name: string;
  /** The newest version's number, which a save names as the one its form was filled from. */
  version: number;
  archived: boolean;
  lines: PackageLine[];
};

/** The Paket version an offer Position was inserted from, as the office's editor shows it. */
export type PackageSource = { packageId: string; versionId: string; version: number; name: string };

/**
 * A line of a Paket inserted into an offer, priced on the server: a catalog
 * line as an article or Leistung pick reads it (lib/price-catalog/catalog-lines.ts),
 * or a free line with its own values; each with the Paket's quantity.
 */
export type PackageInsertLine = { quantity: string } & (
  | { kind: 'catalog'; line: OfferCatalogLine }
  | ({ kind: 'free' } & Pick<
      InvoiceCatalogLine,
      'name' | 'description' | 'unitPriceCents' | 'taxRateBasisPoints'
    > & {
        /** Null for a stored code outside the unit list, which the office picks before the save. */
        unit: InvoiceCatalogLine['unit'] | null;
      })
);

/** Why an insert left a catalog line out. */
export type PackageSkipReason = 'archived' | 'unpriced' | 'tax_rate' | 'not_found';

export type PackageInsert = {
  source: PackageSource;
  lines: PackageInsertLine[];
  /** The lines left out, by their name, in the Paket's order. */
  skipped: Array<{ name: string; reason: PackageSkipReason }>;
};
