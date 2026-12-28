import { tradeUnitOf } from '@/lib/inventory/trade-unit-codes';
import { ListResultRow } from '@/components/shared/list-rows';
import { MetadataSection, type MetadataField } from '@/components/shared/metadata-section';
import { formatEuroCents, formatTaxRate } from '@/lib/document-rendering/format';
import type { SupplierInvoiceValues, SupplierInvoiceLine } from '@/lib/incoming-invoices/model';
import type { InvoiceRecord } from '@/lib/incoming-invoices/record-schema';
import { formatGermanDate, formatGermanDateRange } from '@/lib/utils';

const incomingCents = (value: number | null) => (value === null ? '–' : formatEuroCents(value));
const day = (value: string | null) => value && formatGermanDate(value);
function invoiceTaxLabel({
  tax_category: category,
  tax_rate_basis_points: basis,
}: Pick<SupplierInvoiceLine, 'tax_category' | 'tax_rate_basis_points'>) {
  const rate = basis === null ? '' : formatTaxRate(basis);
  return [category === 'S' && rate ? '' : category, rate].filter(Boolean).join(' ');
}

export function IncomingValues({
  values: v,
  skontoField,
  amountsOnly,
}: {
  amountsOnly?: boolean;
  skontoField?: MetadataField | null;
  values: SupplierInvoiceValues | NonNullable<InvoiceRecord['values']>;
}) {
  const saved = 'supplier_name' in v;
  const identity = [
    { label: 'Lieferant', value: saved ? (v.supplier_id ? null : 'Noch nicht zugeordnet') : v.seller_name },
    {
      label: 'Auf der Rechnung',
      value: saved && v.supplier_name && v.supplier_name !== v.seller_name ? v.seller_name : null,
    },
    { label: 'Art', value: v.kind === 'credit_note' ? 'Gutschrift' : null },
    { label: 'Nummer', value: v.invoice_number },
    { label: 'Datum', value: day(v.issue_date) },
  ];
  const amounts = [
    { label: 'Brutto', value: incomingCents(v.gross_cents) },
    { label: 'Netto', value: incomingCents(v.net_cents) },
    {
      label: 'USt.',
      value:
        v.taxes.length !== 1 || v.taxes[0]?.tax_cents !== v.tax_cents ? incomingCents(v.tax_cents) : null,
    },
    ...v.taxes.flatMap((tax) => {
      const label = invoiceTaxLabel(tax);
      return [
        {
          label: 'Netto ' + label,
          value: v.taxes.length > 1 || tax.net_cents !== v.net_cents ? incomingCents(tax.net_cents) : null,
        },
        { label: 'USt. ' + label, value: incomingCents(tax.tax_cents) },
      ];
    }),
  ];
  const additional = [
    { label: 'Bereits bezahlt', value: v.prepaid_cents === null ? null : incomingCents(v.prepaid_cents) },
    ...(v.kind === 'credit_note'
      ? []
      : [
          { label: 'Fällig am', value: day(v.due_date) },
          skontoField ?? { label: 'Skonto bis', value: saved ? day(v.skonto_until) : null },
        ]),
    {
      label: 'Leistung',
      value:
        v.service_start && v.service_end
          ? formatGermanDateRange(v.service_start, v.service_end)
          : day(v.service_start ?? v.service_end),
    },
    { label: 'Bestellnummer', shortLabel: 'Bestell\u00adnummer', value: v.order_number },
    { label: 'USt-IdNr.', value: v.seller_vat_id },
    { label: 'Steuernummer', shortLabel: 'Steuer\u00adnummer', value: v.seller_tax_number },
  ];
  const fields = (amountsOnly ? amounts : [...identity, ...amounts, ...additional]).filter(
    (field) => field.value !== null,
  );
  return <MetadataSection variant="compact" isEditable={!!skontoField} fields={fields} />;
}

// A printed price can contain fractions of a cent. Move the decimal point without rounding.
function invoiceUnitPrice(cents: string) {
  const [whole = '', fraction = ''] = cents.replace(/^-/, '').split('.');
  const digits = whole.padStart(3, '0');
  return (
    (cents.startsWith('-') ? '-' : '') +
    digits.slice(0, -2) +
    ',' +
    digits.slice(-2) +
    fraction.replace(/0+$/, '') +
    ' €'
  );
}

export function IncomingLines({ lines }: { lines: SupplierInvoiceLine[] }) {
  return lines.map((line, index) => {
    const price = line.unit_price_cents && invoiceUnitPrice(line.unit_price_cents);
    const per = line.price_quantity?.replace('.', ',');
    const quantity = line.quantity?.replace('.', ',');
    const tax = invoiceTaxLabel(line);
    const detail = [
      line.article_number,
      line.description,
      quantity && [quantity, line.unit && tradeUnitOf(line.unit).label].join(' '),
      price && (per && !/^1(,0+)?$/.test(per) ? price + ' / ' + per : price),
      line.order_number && 'Bestellnummer ' + line.order_number,
      tax && 'USt. ' + tax,
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <ListResultRow key={index} title={line.name} meta={detail} status={incomingCents(line.net_cents)} />
    );
  });
}
