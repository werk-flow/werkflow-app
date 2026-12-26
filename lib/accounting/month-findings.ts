import { formatTaxRate } from '@/lib/document-rendering/format';
import { formatBerlin, formatGermanDate } from '@/lib/utils';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { accountDigits, bookingCase } from './handover-changes';

export const exportKind = z.enum([
  'customer_invoice',
  'customer_payment',
  'supplier_invoice',
  'supplier_payment',
]);
export const documentRef = z.object({
  kind: exportKind,
  source_id: uuidSchema,
  is_reversal: z.boolean(),
  invoice_id: uuidSchema.nullable(),
  document_number: z.string().nullable(),
  document_date: z.iso.date().nullable(),
});
export const previewPartner = z.object({
  client_id: uuidSchema.nullable(),
  supplier_id: uuidSchema.nullable(),
  name: z.string().nullable(),
  account_number: accountDigits.nullable(),
});

const characters = z.array(z.string().min(1));
const textFault = {
  value: z.string().nullable(),
  length: z.number().int().nonnegative(),
  max_length: z.number().int().positive(),
  characters,
};
const addressLabels = {
  country_code: 'Land',
  street: 'Straße',
  address_addition: 'Adresszusatz',
  postal_code: 'Postleitzahl',
  city: 'Ort',
  address_lines: 'Adresszeilen',
};
const addressField = z
  .union([
    z.object({ field: z.literal('address_lines') }),
    z.object({ field: z.enum(['postal_code', 'country_code']), value: textFault.value }),
    z.object({ field: z.enum(['street', 'address_addition', 'city']), ...textFault }),
  ])
  .transform((part) => ({ ...part, label: addressLabels[part.field] }));

// accounting_export_review has already grouped and ordered these by the repair the office can make.
const causes = z.discriminatedUnion('reason', [
  z.object({ reason: z.enum(['partner_account_missing', 'account_used_twice']) }),
  z.object({
    reason: z.enum([
      'document_number_missing',
      'date_missing',
      'amounts_do_not_add_up',
      'amount_out_of_range',
      'tax_split_missing',
      'reduction_exceeds_invoice',
      'invoice_not_handed_over',
      'reduction_not_reversed',
    ]),
  }),
  z.object({
    reason: z.literal('partner_account_not_allowed'),
    required_length: z.number().int().positive(),
  }),
  z.object({
    reason: z.literal('partner_account_outside_range'),
    first_number: accountDigits,
    last_number: accountDigits,
  }),
  z.object({ reason: z.literal('account_missing'), ...bookingCase }),
  z.object({
    reason: z.literal('account_not_allowed'),
    ...bookingCase,
    account_number: accountDigits,
    max_length: z.number().int().positive(),
  }),
  z.object({ reason: z.literal('partner_name_not_allowed'), ...textFault }),
  z.object({ reason: z.literal('partner_address_not_allowed'), fields: z.array(addressField).min(1) }),
  z.object({
    reason: z.literal('document_number_not_allowed'),
    max_length: textFault.max_length,
    is_too_long: z.boolean(),
    characters,
  }),
  z.object({ reason: z.literal('earlier_period'), month: z.iso.date().refine((day) => day.endsWith('-01')) }),
]);
export const bookingProblem = z.union(causes.options.map((option) => option.shape.reason));
const finding = causes.and(
  z.object({ partners: z.array(previewPartner).min(1), documents: z.array(documentRef).min(1) }),
);
type Finding = z.output<typeof finding>;
type Repair = {
  kind: 'numbers' | 'number' | 'account' | 'name' | 'address' | 'numbering' | 'invoice' | 'month';
  label: string;
};
type Advice = { sentence: string; repair: Repair | null };

const purposes: Record<z.output<typeof bookingCase.purpose>, string> = {
  revenue: 'Rechnungen',
  deposit: 'Anzahlungsrechnungen',
  progress: 'Abschlagsrechnungen',
  expense: 'Lieferantenrechnungen',
  money: 'Zahlungen',
  customer_skonto: 'Skonto für Kunden',
  customer_reduction: 'Nachlass für Kunden',
  supplier_skonto: 'Skonto von Lieferanten',
  supplier_reduction: 'Nachlass von Lieferanten',
};
const list = new Intl.ListFormat('de-DE');

function numberFault(f: Extract<Finding, { reason: 'document_number_not_allowed' }>, number: string): string {
  const rejected = f.characters.map((c) =>
    c === ' ' ? 'ein Leerzeichen' : c === '.' ? 'ein Punkt' : `„${c}“`,
  );
  const reasons = [];
  if (rejected.length)
    reasons.push(`${list.format(rejected)} ${rejected.length === 1 ? 'ist' : 'sind'} nicht erlaubt`);
  if (f.is_too_long) reasons.push(`höchstens ${f.max_length} Zeichen sind erlaubt`);
  return `DATEV nimmt die Rechnungsnummer ${number} nicht: ${list.format(reasons)}`;
}

function nameFault(f: Extract<Finding, { reason: 'partner_name_not_allowed' }>): Advice {
  const shorten = f.length > f.max_length;
  const repair: Repair = { kind: 'name', label: shorten ? 'Name kürzen' : 'Name ändern' };
  if (shorten)
    return {
      sentence: `Der Name ist zu lang für DATEV: ${f.length} Zeichen, höchstens ${f.max_length}`,
      repair,
    };
  if (!f.value?.trim()) return { sentence: 'Gib einen Namen ein.', repair };
  const what = f.characters.length === 1 ? 'ein Zeichen, das' : 'Zeichen, die';
  return { sentence: `Der Name enthält ${what} DATEV nicht kennt: ${list.format(f.characters)}`, repair };
}

function partnerNumber(
  f: Extract<Finding, { reason: `partner_account_${string}` | 'account_used_twice' }>,
): Advice {
  const count = new Set(f.partners.map((p) => p.client_id ?? p.supplier_id ?? p.name)).size;
  const doc = f.documents[0];
  const supplier = doc?.kind.startsWith('supplier');
  const account = supplier ? 'Kreditorennummer' : 'Debitorennummer';
  const holders = supplier ? 'Lieferanten' : 'Kunden';
  const current = f.partners[0]?.account_number;
  const edit: Repair = { kind: 'number', label: 'Nummer ändern' };
  switch (f.reason) {
    case 'partner_account_missing': {
      const who = count === 1 ? `1 ${supplier ? 'Lieferant' : 'Kunde'} hat` : `${count} ${holders} haben`;
      return {
        sentence: `${who} noch keine ${account}`,
        repair: { kind: 'numbers', label: 'Nummern vergeben' },
      };
    }
    case 'partner_account_not_allowed': {
      const length = (current?.length ?? 0) < f.required_length ? 'wenige' : 'viele';
      return {
        sentence: `Die ${account} ${current} hat zu ${length} Stellen: ${f.required_length} sind nötig`,
        repair: edit,
      };
    }
    case 'partner_account_outside_range':
      return {
        sentence: `Die ${account} muss zwischen ${f.first_number} und ${f.last_number} liegen.`,
        repair: edit,
      };
    case 'account_used_twice':
      return {
        sentence: `Die ${account} ${current} haben ${count < 2 ? 'mehrere' : count === 2 ? 'zwei' : count} ${holders}`,
        repair: edit,
      };
    default: {
      const exhaustive: never = f;
      return exhaustive;
    }
  }
}

function advice(f: Finding): Advice {
  const doc = f.documents[0];
  const number = doc?.document_number || 'der Rechnung';
  const invoice: Repair | null = f.documents.some((d) => d.invoice_id !== null)
    ? { kind: 'invoice', label: 'Rechnung öffnen' }
    : null;
  const reason = f.reason;
  switch (reason) {
    case 'partner_account_missing':
    case 'partner_account_not_allowed':
    case 'partner_account_outside_range':
    case 'account_used_twice':
      return partnerNumber(f);
    case 'account_missing': {
      const vat =
        f.tax_rate_basis_points === null ? '' : ` mit ${formatTaxRate(f.tax_rate_basis_points)} USt.`;
      return {
        sentence: `Konto für ${purposes[f.purpose]}${vat} fehlt`,
        repair: { kind: 'account', label: 'Konto eintragen' },
      };
    }
    case 'account_not_allowed':
      return {
        sentence: `Das Konto ${f.account_number} hat mehr Stellen als eure Sachkonten`,
        repair: { kind: 'account', label: 'Konto ändern' },
      };
    case 'partner_name_not_allowed':
      return nameFault(f);
    case 'partner_address_not_allowed':
      return {
        sentence: 'Die Adresse passt nicht in die Datei',
        repair: { kind: 'address', label: 'Adresse ändern' },
      };
    case 'document_number_not_allowed':
      if (!doc?.document_number) return { sentence: 'Die Rechnungsnummer fehlt', repair: invoice };
      return { sentence: numberFault(f, number), repair: { kind: 'numbering', label: 'Einstellungen' } };
    case 'document_number_missing':
      return { sentence: 'Die Rechnungsnummer fehlt', repair: invoice };
    case 'date_missing':
      return { sentence: 'Das Rechnungsdatum fehlt', repair: invoice };
    case 'earlier_period': {
      const month = formatBerlin(f.month, 'monthYear').split(' ')[0];
      return {
        sentence: `${doc?.document_number ?? 'Der Beleg'} ist vom ${formatGermanDate(doc?.document_date, { empty: '' })} und gehört in den ${month}`,
        repair: { kind: 'month', label: `${month} öffnen` },
      };
    }
    case 'amounts_do_not_add_up':
    case 'amount_out_of_range':
      return {
        sentence: `Die Beträge von ${number} passen nicht zusammen. Bitte melde das dem Support.`,
        repair: null,
      };
    case 'tax_split_missing':
      return {
        sentence: 'Die Aufteilung nach Steuersätzen fehlt. Bitte melde das dem Support.',
        repair: null,
      };
    case 'reduction_exceeds_invoice':
      return {
        sentence: `Skonto und Nachlass auf ${number} sind höher als die Rechnung`,
        repair: invoice,
      };
    case 'invoice_not_handed_over':
      return {
        sentence: `Das Skonto auf ${number} geht erst, wenn die Rechnung übergeben ist`,
        repair: null,
      };
    case 'reduction_not_reversed':
      return {
        sentence: `${doc?.document_number ?? 'Die Rechnung'} ist storniert, das Skonto dazu ist noch nicht storniert`,
        repair: invoice,
      };
    default: {
      const exhaustive: never = reason;
      return exhaustive;
    }
  }
}

export const monthFindingSchema = finding
  .refine((f) => {
    if (f.reason === 'partner_account_not_allowed' || f.reason === 'account_used_twice')
      return !!f.partners[0]?.account_number;
    if (f.reason === 'earlier_period')
      return f.documents.every((d) => d.document_date?.slice(0, 7) === f.month.slice(0, 7));
    if (f.reason === 'document_number_not_allowed')
      return (
        f.documents.every((d) => d.document_number !== null) &&
        (f.is_too_long || f.characters.length > 0 || f.documents[0]?.document_number === '')
      );
    return true;
  })
  .transform((f) => {
    const clientIds = [...new Set(f.partners.flatMap((p) => (p.client_id ? [p.client_id] : [])))];
    const { sentence, repair } = advice(f);
    const needsCustomer = repair && ['number', 'numbers', 'address', 'name'].includes(repair.kind);
    return { ...f, clientIds, sentence, repair: needsCustomer && !clientIds.length ? null : repair };
  });
