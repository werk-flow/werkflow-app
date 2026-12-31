import { FormPair } from '@/components/shared/form-layout';
import { Field } from '@/components/ui/field';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { Input } from '@/components/ui/input';
import { DatePicker } from '@/components/ui/date-picker';
import { Marker } from '@/components/ui/marker';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { NEW_SUPPLIER_VALUE } from '@/components/inventar/supplier-quick-create-dialog';
import type { IncomingSnapshot } from '@/lib/incoming-invoices/record-read';
import {
  invoiceNumberProblem,
  type buildInvoiceRevision,
  type InvoiceEdits,
} from '@/lib/incoming-invoices/typed-values';
import { centsToEuroInput } from '@/lib/price-catalog/money';
import { AMOUNT_KIND } from '@/lib/ui/amount-input';
import { inputKind } from '@/lib/ui/input-kind';
import { parseIsoLocalDate, toLocalDateString } from '@/lib/utils';
import { InvoiceSupplierField } from './supplier-dialog';
import { IncomingValues } from './values';

type Rate = NonNullable<InvoiceEdits['amounts']>['rate'];

function euros(cents: number | null | undefined) {
  return cents == null ? '' : (cents < 0 ? '-' : '') + centsToEuroInput(Math.abs(cents));
}
export function invoiceFields({ record: { values: v }, supplierMatch }: IncomingSnapshot, assign: boolean) {
  const rows = v?.taxes ?? [];
  const standard = rows.find((t) => t.tax_category === 'S' && t.tax_rate_basis_points === 1900);
  const reduced = rows.find((t) => t.tax_category === 'S' && t.tax_rate_basis_points === 700);
  const reverse =
    rows.length === 1 && rows[0]?.tax_category === 'AE' && rows[0].tax_rate_basis_points === null;
  const locked = !reverse && rows.some((t) => t !== standard && t !== reduced);
  const rate: Rate = reverse ? 'AE' : standard && reduced ? 'multiple' : reduced ? '7' : '19';
  const name = v?.seller_name?.trim() ?? '';
  const supplier = v?.supplier_id
    ? { id: v.supplier_id, name: v.supplier_name ?? '' }
    : assign
      ? (supplierMatch ?? { id: name ? NEW_SUPPLIER_VALUE : '', name })
      : { id: '', name: '' };
  return {
    supplier,
    invoiceNumber: v?.invoice_number ?? '',
    issueDate: v?.issue_date ?? '',
    dueDate: v?.due_date ?? '',
    skontoUntil: v?.skonto_until ?? '',
    kind: v?.kind ?? 'invoice',
    serviceStart: v?.service_start ?? '',
    serviceEnd: v?.service_end ?? '',
    orderNumber: v?.order_number ?? '',
    sellerVatId: v?.seller_vat_id ?? '',
    prepaid: euros(v?.prepaid_cents),
    gross: euros(v?.gross_cents),
    rate,
    net19: euros(standard?.net_cents),
    tax19: euros(standard?.tax_cents),
    net7: euros(reduced?.net_cents),
    tax7: euros(reduced?.tax_cents),
    locked,
    assign,
    reason: '',
  };
}
type Fields = ReturnType<typeof invoiceFields>;
export type ReviewErrors = Extract<ReturnType<typeof buildInvoiceRevision>, { ok: false }>['errors'] & {
  reason?: string;
};

export function changedInvoiceFields(initial: Fields, draft: Fields): InvoiceEdits {
  const { supplier, rate, gross, net19, tax19, net7, tax7 } = draft;
  const edits: InvoiceEdits = {};
  if (supplier.id && (draft.assign || supplier !== initial.supplier))
    edits.supplier = supplier.id === NEW_SUPPLIER_VALUE ? { name: supplier.name } : { id: supplier.id };
  if (draft.assign) return edits;
  for (const key of [
    'invoiceNumber',
    'issueDate',
    'dueDate',
    'skontoUntil',
    'serviceStart',
    'serviceEnd',
    'orderNumber',
    'sellerVatId',
    'prepaid',
  ] as const)
    if (initial[key] !== draft[key]) edits[key] = draft[key];
  if (initial.kind !== draft.kind) edits.kind = draft.kind;
  const changedRows = (['net19', 'tax19', 'net7', 'tax7'] as const).some(
    (key) => draft[key] !== initial[key],
  );
  if (
    !draft.locked &&
    (gross !== initial.gross || rate !== initial.rate || (rate === 'multiple' && changedRows))
  )
    edits.amounts = rate === 'multiple' ? { rate, gross, net19, tax19, net7, tax7 } : { rate, gross };
  return edits;
}

type FieldProps = {
  snapshot: IncomingSnapshot;
  draft: Fields;
  edit: (change: Partial<Fields>) => void;
  errors: ReviewErrors;
  disabled: boolean;
};
function invoiceControls({ snapshot, draft, edit, errors, disabled }: FieldProps) {
  const saved = snapshot.record.values;
  const invoiceNumberKind = inputKind({}, (value) => {
    const invalid = invoiceNumberProblem(saved, value === (saved?.invoice_number ?? '') ? undefined : value);
    return invalid ? { value, invalid } : { value };
  });
  type TextField = Exclude<keyof Fields, 'supplier' | 'assign' | 'locked'>;
  function text(key: TextField, label: string, money = false) {
    return (
      <Field
        density="form"
        label={label}
        htmlFor={key}
        required={key === 'invoiceNumber' ? !saved || !!saved.invoice_number : money && key !== 'prepaid'}
        error={errors[key]}
      >
        <Input
          kind={
            key === 'invoiceNumber'
              ? invoiceNumberKind
              : money && !draft[key].startsWith('-')
                ? AMOUNT_KIND
                : undefined
          }
          value={draft[key]}
          disabled={disabled}
          onChange={(event) => edit({ [key]: event.target.value })}
        />
      </Field>
    );
  }
  function date(key: 'issueDate' | 'dueDate' | 'skontoUntil' | 'serviceStart' | 'serviceEnd', label: string) {
    return (
      <Field density="form" label={label} htmlFor={key} required={key === 'issueDate'} error={errors[key]}>
        <DatePicker
          id={key}
          ariaLabel={label}
          value={parseIsoLocalDate(draft[key])}
          onChange={(value) => edit({ [key]: value ? toLocalDateString(value) : '' })}
          disabled={disabled}
        />
      </Field>
    );
  }
  return { text, date };
}

function invoiceAmounts(props: FieldProps) {
  const { draft, edit, disabled, errors } = props;
  const v = props.snapshot.record.values;
  const { text } = invoiceControls(props);
  const multiple = draft.rate === 'multiple';
  if (draft.locked && v)
    return (
      <>
        <Marker name="review" wrap>
          Diese Steueraufteilung lässt sich hier nicht ändern. Die Beträge bleiben erhalten.
        </Marker>
        <IncomingValues values={v} amountsOnly />
      </>
    );
  return (
    <>
      {text('gross', 'Brutto', true)}
      <Field
        density="form"
        label="USt.-Satz"
        htmlFor="rate"
        required
        error={errors.rate}
        description={
          multiple
            ? 'Trage die Beträge je Satz ein.'
            : draft.rate === 'AE'
              ? 'Auf der Rechnung steht „Steuerschuldnerschaft des Leistungsempfängers“.'
              : 'WerkFlow rechnet Netto und USt. aus.'
        }
      >
        <Select
          value={draft.rate}
          disabled={disabled}
          onValueChange={(rate) => {
            if (rate === '19' || rate === '7' || rate === 'multiple' || rate === 'AE') edit({ rate });
          }}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="19">19 %</SelectItem>
            <SelectItem value="7">7 %</SelectItem>
            <SelectItem value="multiple">Mehrere Sätze</SelectItem>
            <SelectItem value="AE">Ohne USt. (§ 13b UStG)</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      {multiple &&
        ([19, 7] as const).map((rate) => (
          <FormPair key={rate}>
            {text(`net${rate}`, `Netto ${rate} %`, true)}
            {text(`tax${rate}`, `USt. ${rate} %`, true)}
          </FormPair>
        ))}
    </>
  );
}

export function InvoiceFields(props: FieldProps) {
  const { snapshot, draft, edit, errors, disabled } = props;
  const { text, date } = invoiceControls(props);

  const v = snapshot.record.values;
  const supplier = (
    <InvoiceSupplierField
      supplier={draft.supplier}
      choose={(supplier) => edit({ supplier })}
      disabled={disabled}
      error={errors.supplier}
      initialName={v?.seller_name ?? ''}
    />
  );
  if (draft.assign) return supplier;
  const credit = draft.kind === 'credit_note';
  return (
    <>
      {supplier}
      {text('invoiceNumber', 'Rechnungsnummer')}
      {date('issueDate', 'Rechnungsdatum')}
      {!credit && date('dueDate', 'Fällig am')}
      {date('skontoUntil', 'Skonto bis')}
      {invoiceAmounts(props)}
      <FormDisclosure
        key={errors.serviceEnd || errors.prepaid ? 'invalid' : 'details'}
        defaultOpen={!!(errors.serviceEnd || errors.prepaid)}
      >
        <div className="grid gap-4">
          <Field density="form" label="Art" description={credit && 'Trage den Betrag ohne Minus ein.'}>
            <Select
              value={draft.kind}
              disabled={disabled}
              onValueChange={(kind) => {
                if (kind === 'invoice' || kind === 'credit_note') edit({ kind });
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="invoice">Rechnung</SelectItem>
                <SelectItem value="credit_note">Gutschrift</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          {date('serviceStart', 'Leistung von')}
          {date('serviceEnd', 'Leistung bis')}
          {text('orderNumber', 'Bestellnummer')}
          {text('sellerVatId', 'USt-IdNr. des Lieferanten')}
          {text('prepaid', 'Bereits bezahlt', true)}
        </div>
      </FormDisclosure>
    </>
  );
}
