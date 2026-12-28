// What the reader of a received invoice gives back: the values the document
// states, in the shape `register_supplier_invoice` takes, and the findings.

/** A duplicate decision has to cover all matches in one registration request. */
export const MAX_DUPLICATE_INVOICES = 100;

export type SupplierInvoiceTax = {
  tax_category: string;
  /** Null when the document states no rate, as for a category outside the tax. */
  tax_rate_basis_points: number | null;
  net_cents: number;
  tax_cents: number;
};

/** A quantity and a unit price are decimal text, so no digit is lost on the way to the database. */
export type SupplierInvoiceLine = {
  article_number: string | null;
  name: string;
  description: string | null;
  order_number: string | null;
  quantity: string | null;
  unit: string | null;
  unit_price_cents: string | null;
  price_quantity: string | null;
  net_cents: number | null;
  tax_category: string | null;
  tax_rate_basis_points: number | null;
};

/** The values as stated, with the sign the document gives them; null where it states none. */
export type SupplierInvoiceValues = {
  kind: 'invoice' | 'credit_note';
  seller_name: string | null;
  seller_vat_id: string | null;
  seller_tax_number: string | null;
  invoice_number: string | null;
  issue_date: string | null;
  due_date: string | null;
  service_start: string | null;
  service_end: string | null;
  order_number: string | null;
  net_cents: number | null;
  tax_cents: number | null;
  gross_cents: number | null;
  /** The amount the document states as already paid (BT-113). */
  prepaid_cents: number | null;
  taxes: SupplierInvoiceTax[];
  lines: SupplierInvoiceLine[];
};

/** Why a document gave no values. Each is a fixed code: no text of the file or of a parser. */
export type FormatCode =
  /** A plain PDF, a photo or any other file without invoice data. */
  | 'no_structured_data'
  /** A profile without lines or VAT rows (MINIMUM, BASIC WL), or none of EN 16931. */
  | 'profile_not_accepted'
  /** Another XML, ZUGFeRD 1.0 included. */
  | 'syntax_not_accepted'
  /** Not a supplier's invoice or credit note, such as a self-billed one. */
  | 'document_type_not_accepted'
  | 'currency_not_accepted'
  | 'several_embedded_invoices'
  | 'pdf_unreadable'
  | 'dtd'
  | 'malformed'
  | 'too_large'
  | 'too_deep'
  | 'too_many_lines';

/** A total or a row that does not match its parts. */
export type AmountCode =
  | 'total_missing'
  | 'gross_total'
  | 'net_by_tax_rate'
  | 'tax_by_tax_rate'
  | 'line_total'
  | 'allowance_total'
  | 'charge_total'
  | 'net_total';

export type InvoiceFinding =
  | { kind: 'format'; code: FormatCode }
  /** A value the document states in a form that cannot be kept, such as an amount with half a cent. */
  | { kind: 'format'; code: 'value_unreadable'; field: string }
  | { kind: 'rule'; code: string; field: string }
  | { kind: 'amounts'; code: AmountCode }
  /** Stated in the document, but WerkFlow has no place for it yet. */
  | {
      kind: 'not_kept';
      code:
        | 'price_in_another_unit'
        | 'several_due_dates'
        | 'several_delivery_dates'
        /** BT-114: the document asks for its total with this amount added. */
        | 'rounding_amount'
        /** The payment terms grant a discount for early payment; its rate and day are not read. */
        | 'skonto_terms';
    };

/**
 * The EN 16931 rule check. `unavailable` could not run and may be asked for
 * again; the two `not_checked` codes never ran. None of the three says that
 * the invoice is valid or that a rule failed. `no_data` had nothing to check.
 */
export type RuleCheck =
  | 'passed'
  | 'failed'
  | 'unavailable'
  | 'not_checked_ubl'
  | 'not_checked_too_large'
  | 'no_data';

/** Ends the reading of one document with its finding. */
export class NotReadable extends Error {
  constructor(readonly finding: Extract<InvoiceFinding, { kind: 'format' }>) {
    super(finding.code);
  }
}

export function refuseInvoice(code: FormatCode): never {
  throw new NotReadable({ kind: 'format', code });
}
