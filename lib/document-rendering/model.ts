// The plain model of a generated business document. A caller maps its own
// records into it; the renderer knows no offer, customer or database type.
// Amounts arrive computed: the renderer formats and places them, it never
// adds, rounds or taxes.

/** A logo or an image stationery page. */
export type DocumentImage = { format: 'png' | 'jpeg'; bytes: Uint8Array };

/** A stationery page: an image, or the first page of a PDF. */
export type StationeryFile = DocumentImage | { format: 'pdf'; bytes: Uint8Array };

/** Distances from the paper's edges, in millimetres, that the content keeps clear. */
export type PageMargins = { topMm: number; rightMm: number; bottomMm: number; leftMm: number };

type StationeryPage = { file: StationeryFile; margins: PageMargins };

type DocumentStationery = {
  firstPage: StationeryPage;
  /** Without it, the following pages get no underlay and the plain margins. */
  followingPages: StationeryPage | null;
};

export type DocumentPosition = {
  /** As printed, for example `1.3`. */
  number: string;
  text: string;
  /** Paragraphs separated by line breaks; empty for none. */
  description: string;
  /** A decimal string with up to three decimals, for example `12.5`. */
  quantity: string;
  unitLabel: string;
  unitPriceCents: number;
  /** The units `unitPriceCents` is for when not one, for example `100`; printed after the price. */
  priceQuantity?: number;
  amountCents: number;
  kind: 'standard' | 'bedarf' | 'alternative';
  /** An Alternativposition's Position as printed and its amount less that Position's; printed in its mark. */
  alternativeTo?: { number: string; differenceCents: number };
};

/** A text line between the positions: its text and description, without number, quantity or amount. */
export type DocumentTextLine = { kind: 'text'; text: string; description: string };

/**
 * A Nachlass or Zuschlag: its number, text and description, its amount in the
 * sum (negative for a Nachlass), no quantity or price, and a mark printed below
 * its text, such as what it is a percentage of.
 */
export type DocumentAdjustmentLine = {
  kind: 'adjustment';
  number: string;
  text: string;
  description: string;
  amountCents: number;
  mark: string | null;
};

export type DocumentSection = {
  /** Empty for a document whose lines are not numbered by section, such as an invoice. */
  number: string;
  title: string;
  positions: Array<DocumentPosition | DocumentTextLine | DocumentAdjustmentLine>;
  subtotalCents: number;
};

type TaxRateTotal = {
  rateBasisPoints: number;
  /** Printed instead of the rate, for example for a tax exemption; without it the rate prints. */
  label?: string;
  netCents: number;
  vatCents: number;
  grossCents: number;
};

export type DocumentTotals = {
  byRate: TaxRateTotal[];
  netCents: number;
  vatCents: number;
  grossCents: number;
};

export type BusinessDocument = {
  /** The document's date as `YYYY-MM-DD`; it also dates the PDF, so a render repeats byte for byte. */
  issuedOn: string;
  sender: {
    name: string;
    addressLines: string[];
    logo: DocumentImage | null;
  };
  recipientLines: string[];
  /** A report without an address window. Each illustration keeps its caption. */
  blocks?: DocumentBlock[];
  title: string;
  metaRows: Array<{ label: string; value: string }>;
  /** Printed in one line at the head of every page after the first, such as the number, the Kunden-Nr. and the date. */
  followingPageHead?: Array<{ label: string; value: string }>;
  /**
   * Prints the running sum of the amounts in the sum („Übertrag“) at the foot
   * of each page the table continues from and at the head of the next, and,
   * for two or more sections, each section's sum before the totals.
   */
  runningSums?: boolean;
  openingText: string;
  sections: DocumentSection[];
  /** Null for a document without amounts, such as a service report: no totals block prints. */
  totals: DocumentTotals | null;
  closingText: string;
  /** Small print columns at the foot of each page; stationery carries its own, so they print only without it. */
  footerColumns: string[][];
  stationery: DocumentStationery | null;
};

/** Text in reading order, optionally illustrated with the original JPEG. */
export type DocumentBlock = { heading?: string; text: string; jpeg?: Uint8Array };
