import { z } from '@/lib/zod';
import type { DraftLineSource } from './line-sources';
import type { PrepaymentSkonto } from './prepayment-skonto';

// A Rechnung as the office keeps it: customer, recipient, the work it bills,
// terms, lines and the totals the server computed
// (supabase/migrations/20261219100000_keep_invoice_drafts_with_their_lines_and_totals.sql).

/** The retryable refusal shared by invoice feedback and the sample download. */
export const INVOICE_CHECK_UNAVAILABLE_MESSAGE =
  'Die E-Rechnung konnte gerade nicht geprüft werden. Versuch es gleich noch einmal.';

/** Where every invoice's page leads back to. */
export const INVOICES_CRUMB = { label: 'Rechnungen', href: '/rechnungen' };

/** Every status the database check allows. `storniert`: an issued invoice a Stornorechnung cancels. */
export const INVOICE_STATUSES = ['entwurf', 'ausgestellt', 'storniert'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

/** The statuses of an issued invoice. */
export const ISSUED_STATUSES = ['ausgestellt', 'storniert'] as const satisfies readonly InvoiceStatus[];

/**
 * What the list filters by: a status, or „Zur Freigabe“, a draft submitted
 * for the Admin's release, which „Entwurf“ then leaves out.
 */
const INVOICE_LIST_FILTERS = ['entwurf', 'zur_freigabe', 'ausgestellt', 'storniert'] as const;
export type InvoiceListFilter = (typeof INVOICE_LIST_FILTERS)[number];
export const invoiceListFilterSchema = z.enum(INVOICE_LIST_FILTERS);

export const INVOICE_STATUS_LABELS: Record<InvoiceListFilter, string> = {
  entwurf: 'Entwurf',
  zur_freigabe: 'Zur Freigabe',
  ausgestellt: 'Ausgestellt',
  storniert: 'Storniert',
};

/**
 * The longest Bestellnummer and buyer reference: the invoice head prints both
 * beside the address, and a head that leaves no room for the lines is refused.
 */
export const INVOICE_REFERENCE_MAX_LENGTH = 60;

/** The work a draft can bill. */
export const INVOICE_WORK_KINDS = ['job', 'project', 'service_case'] as const;
export const invoiceWorkKindSchema = z.enum(INVOICE_WORK_KINDS);
export type InvoiceWorkKind = z.infer<typeof invoiceWorkKindSchema>;

export const INVOICE_WORK_LABELS: Record<InvoiceWorkKind, string> = {
  job: 'Auftrag',
  project: 'Projekt',
  service_case: 'Servicefall',
};

/** The table each kind of work stands in, whose changes an invoice page follows. */
export const INVOICE_WORK_TABLES = {
  job: 'jobs',
  project: 'projects',
  service_case: 'service_cases',
} as const satisfies Record<InvoiceWorkKind, string>;

/**
 * What an invoice bills: a plain Rechnung, an Anzahlungsrechnung before the
 * work, an Abschlagsrechnung for a part of work done, or the Schlussrechnung
 * over the whole work that deducts them. The kind is chosen at creation and
 * never changes; a Stornorechnung and a correction keep the kind of the
 * invoice they refer to.
 */
export const INVOICE_KINDS = [
  'rechnung',
  'anzahlungsrechnung',
  'abschlagsrechnung',
  'schlussrechnung',
] as const;
export const invoiceKindSchema = z.enum(INVOICE_KINDS);
export type InvoiceKind = z.infer<typeof invoiceKindSchema>;

/** The kinds that bill a part of an Auftrag or Projekt. */
export const INSTALMENT_KINDS = [
  'anzahlungsrechnung',
  'abschlagsrechnung',
] as const satisfies readonly InvoiceKind[];
export type InstalmentKind = (typeof INSTALMENT_KINDS)[number];

export const INVOICE_KIND_LABELS: Record<InvoiceKind, string> = {
  rechnung: 'Rechnung',
  anzahlungsrechnung: 'Anzahlungsrechnung',
  abschlagsrechnung: 'Abschlagsrechnung',
  schlussrechnung: 'Schlussrechnung',
};

/** An instalment's and a Schlussrechnung's work: an Auftrag or a Projekt, never a Servicefall or none. */
export const INSTALMENT_WORK_KINDS = ['job', 'project'] as const satisfies readonly InvoiceWorkKind[];

/** Whether an invoice of this kind is an instalment, which bills a part of an Auftrag or Projekt. */
export function isInstalment(kind: InvoiceKind): kind is InstalmentKind {
  return INSTALMENT_KINDS.some((instalmentKind) => instalmentKind === kind);
}

/** Whether an invoice of this kind belongs to the chain of one Auftrag or Projekt: an instalment or a Schlussrechnung. */
export function billsWorkChain(kind: InvoiceKind): kind is Exclude<InvoiceKind, 'rechnung'> {
  return kind !== 'rechnung';
}

/** What a draft's page is called: a work's chain by its kind, its status badge says „Entwurf“. */
export function invoiceDraftTitle(kind: InvoiceKind): string {
  return billsWorkChain(kind) ? INVOICE_KIND_LABELS[kind] : 'Rechnungsentwurf';
}

/** The most instalments one Schlussrechnung deducts. */
export const MAX_DEDUCTED_INSTALMENTS = 100;

/** The VAT rates a line offers, as the Leistungen do: 19 and 7 % standard, 0 % a zero rate. */
export const INVOICE_TAX_RATES = [1900, 700, 0] as const;
export type InvoiceTaxRate = (typeof INVOICE_TAX_RATES)[number];

/** What an invoice is in its chain: an invoice, the Stornorechnung of one, or the correction of one. */
export const INVOICE_CHAIN_KINDS = ['rechnung', 'storno', 'korrektur'] as const;
export type InvoiceChainKind = (typeof INVOICE_CHAIN_KINDS)[number];

export type InvoiceListEntry = {
  id: string;
  /** Null while it is a draft. */
  invoiceNumber: string | null;
  status: InvoiceStatus;
  /** A draft submitted for the Admin's release. */
  submitted: boolean;
  kind: InvoiceKind;
  clientName: string;
  /** The Rechnungsempfänger's name when it is not the customer. */
  recipientName: string | null;
  grossCents: number;
  updatedAt: string;
  /** The invoice a Stornorechnung cancels or a correction corrects. */
  refersTo: { kind: Exclude<InvoiceChainKind, 'rechnung'>; invoiceNumber: string | null } | null;
};

/** One invoice of a chain: the original, its Stornorechnung, its correction, and theirs. */
export type InvoiceChainEntry = {
  id: string;
  invoiceNumber: string | null;
  status: InvoiceStatus;
  kind: InvoiceChainKind;
  issueDate: string | null;
};

/** One issued instalment of a work, as an instalment's page lists them. */
type InvoiceInstalment = {
  id: string;
  invoiceNumber: string;
  issueDate: string;
  kind: InstalmentKind;
  status: (typeof ISSUED_STATUSES)[number];
  lineNetCents: number;
  grossCents: number;
};

/**
 * What a Schlussrechnung deducts of one instalment at one VAT rate: its net
 * and VAT as the instalment was issued. Once issued they are frozen; a
 * draft's are what the work's issued, uncancelled instalments give now.
 */
export type InvoiceDeductionEntry = {
  invoiceId: string;
  invoiceNumber: string;
  issueDate: string;
  kind: InstalmentKind;
  taxRateBasisPoints: InvoiceTaxRate;
  netCents: number;
  taxCents: number;
};

/**
 * What a Schlussrechnung takes off one VAT rate as „Skonto für Anzahlung“:
 * the percentage of the whole work's net of that rate before the instalments
 * are deducted, and the amount. Once issued they are frozen; a draft's are
 * what the reached tier gives now.
 */
export type InvoiceAllowanceEntry = {
  taxRateBasisPoints: number;
  percentBasisPoints: number;
  basisCents: number;
  amountCents: number;
};

export const MAX_INVOICE_UNIT_PRICE_CENTS = 100_000_000;

/** One line as the editor and the database keep it. */
export type InvoiceLineValues = {
  name: string;
  description: string;
  /** A decimal string with at most three decimals; negative for a credit. */
  quantity: string;
  /** A code of `lib/inventory/units.ts`. */
  unit: string;
  unitPriceCents: number;
  priceQuantity: 1 | 10 | 100 | 1000;
  taxRateBasisPoints: InvoiceTaxRate;
};

/** The terms of a draft. */
export type InvoiceTerms = {
  /** Leistungsdatum (start = end) or Leistungszeitraum, `YYYY-MM-DD`; both null while open. */
  serviceStart: string | null;
  serviceEnd: string | null;
  paymentDueDays: number;
  /** Skonto; both null for none. */
  discountDays: number | null;
  discountBasisPoints: number | null;
  orderReference: string;
  buyerReference: string;
  openingText: string;
  closingText: string;
};

export type InvoiceTotals = { lineNetCents: number; taxCents: number; grossCents: number };

export type InvoiceDetail = InvoiceTerms &
  InvoiceTotals & {
    id: string;
    invoiceNumber: string | null;
    status: InvoiceStatus;
    kind: InvoiceKind;
    version: number;
    /** The Rechnungsdatum; null while it is a draft. */
    issueDate: string | null;
    /** The registered original and whether it is filed; null while none is registered. */
    original: { documentId: string; filed: boolean } | null;
    /** A Stornorechnung's invoice it cancels, and the reason; both null otherwise. */
    cancels: { id: string; invoiceNumber: string; issueDate: string } | null;
    cancellationReason: string | null;
    /** Every invoice linked through Stornos and corrections, this one included; itself alone when none. */
    chain: InvoiceChainEntry[];
    client: { id: string; name: string };
    recipient: { id: string; name: string; address: string | null };
    /** The work it bills, with its label and detail route. */
    work: { kind: InvoiceWorkKind; label: string; href: string } | null;
    /** For an instalment, the oldest issued instalments of its work (up to 200), itself included once issued; empty otherwise. */
    instalments: InvoiceInstalment[];
    /** How many issued instalments the work has; more than `instalments` lists when the list is capped. */
    instalmentCount: number;
    /**
     * A Schlussrechnung's deductions, oldest instalment first; a Stornorechnung
     * of one has those of the invoice it cancels, as issued. Empty otherwise.
     */
    deductions: InvoiceDeductionEntry[];
    /** For a Schlussrechnung draft, how many instalments it would deduct now; above the cap it is not issued. */
    deductibleCount: number;
    /** The work's standing instalments for another customer or recipient, oldest first (up to 100), on a draft only. */
    nonDeductible: Array<{
      invoiceNumber: string;
      kind: InstalmentKind;
      recipientName: string;
    }>;
    /** How many are excluded, including any the capped list leaves out. */
    nonDeductibleCount: number;
    /**
     * A Schlussrechnung's „Skonto für Anzahlung“ per VAT rate; a Stornorechnung
     * of one has those of the invoice it cancels, as issued. Empty otherwise.
     */
    allowances: InvoiceAllowanceEntry[];
    /** For a Schlussrechnung draft, the work's tiers and the tier its Anzahlungen reached; null otherwise. */
    prepaymentSkonto: PrepaymentSkonto | null;
    /** Each line with its amount and the catalog entry or reviewed position it came from, if any. */
    lines: Array<InvoiceLineValues & { netCents: number; source: DraftLineSource | null }>;
  };
