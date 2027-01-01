'use client';

import { Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatEuroCents, formatTaxRate } from '@/lib/document-rendering/format';
import { INVENTORY_UNITS, OFFERED_INVENTORY_UNITS } from '@/lib/inventory/units';
import { lineFieldId, type DraftLineForm } from '@/lib/invoices/draft-form';
import { INVOICE_TAX_RATES } from '@/lib/invoices/types';
import { DraftLineFrame } from './invoice-draft-frame';
import { InvoiceLineSourceNote } from './invoice-line-source-note';
import { AMOUNT_KIND } from '@/lib/ui/amount-input';

type LineProps = {
  index: number;
  line: DraftLineForm;
  /** The line's net amount, or null while it cannot be read. */
  netCents: number | null;
  onChange: (line: DraftLineForm) => void;
  onRemove: () => void;
  errors: Record<string, string | undefined>;
  disabled: boolean;
  /** A draft that waits for release: its lines show without a way to remove them. */
  readOnly: boolean;
};

/** The units a line offers: every unit in use, and a retired one the line already has. */
function unitOptions(current: string) {
  return INVENTORY_UNITS.filter(
    (unit) => OFFERED_INVENTORY_UNITS.includes(unit) || unit.code === current,
  ).map((unit) => ({ value: unit.code, label: unit.label }));
}

/** The draft's lines, free text each: name, quantity, unit, net price, VAT rate. */
export function InvoiceLinesFields({
  lines,
  lineNetCents,
  onChange,
  errors,
  disabled,
  readOnly = false,
}: {
  lines: DraftLineForm[];
  lineNetCents: Array<number | null>;
  onChange: (lines: DraftLineForm[]) => void;
  errors: Record<string, string | undefined>;
  disabled: boolean;
  readOnly?: boolean;
}) {
  if (lines.length === 0)
    return (
      <EmptyState
        size="compact"
        title="Noch keine Positionen"
        reason="Die Rechnung ist noch leer."
        nextStep="Füge die erste über „Position hinzufügen“ hinzu."
      />
    );
  return (
    <ol className="grid gap-4 md:gap-4.5">
      {lines.map((line, index) => (
        <InvoiceLineFields
          key={line.key}
          index={index}
          line={line}
          netCents={lineNetCents[index] ?? null}
          onChange={(next) => onChange(lines.map((current, at) => (at === index ? next : current)))}
          onRemove={() => onChange(lines.filter((_line, at) => at !== index))}
          errors={errors}
          disabled={disabled}
          readOnly={readOnly}
        />
      ))}
    </ol>
  );
}

function InvoiceLineFields({
  index,
  line,
  netCents,
  onChange,
  onRemove,
  errors,
  disabled,
  readOnly,
}: LineProps) {
  return (
    <DraftLineFrame
      index={index}
      name={
        <Field
          density="form"
          label="Bezeichnung"
          htmlFor={lineFieldId(index, 'name')}
          required
          error={errors[lineFieldId(index, 'name')]}
        >
          <Input
            value={line.name}
            onChange={(event) => onChange({ ...line, name: event.target.value })}
            maxLength={200}
            autoComplete="off"
            disabled={disabled}
          />
        </Field>
      }
      remove={
        readOnly ? null : (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            label={`Position ${index + 1} entfernen`}
            onClick={onRemove}
            disabled={disabled}
          >
            <Trash2 className="size-4" />
          </Button>
        )
      }
      amounts={
        <LineAmountFields index={index} line={line} onChange={onChange} errors={errors} disabled={disabled} />
      }
      net={
        <p>
          <span className="sr-only">Netto: </span>
          {netCents === null ? '–' : formatEuroCents(netCents)}
        </p>
      }
    >
      <Field density="form" label="Beschreibung" htmlFor={`invoice-line-${index}-description`}>
        <Input
          value={line.description}
          onChange={(event) => onChange({ ...line, description: event.target.value })}
          maxLength={2000}
          autoComplete="off"
          disabled={disabled}
        />
      </Field>
      {line.source && <InvoiceLineSourceNote source={line.source} />}
    </DraftLineFrame>
  );
}

/** Menge, Einheit, Netto-Preis and USt. of one line. */
function LineAmountFields({
  index,
  line,
  onChange,
  errors,
  disabled,
}: Omit<LineProps, 'onRemove' | 'netCents' | 'readOnly'>) {
  return (
    <>
      <Field
        density="form"
        label="Menge"
        htmlFor={lineFieldId(index, 'quantity')}
        required
        error={errors[lineFieldId(index, 'quantity')]}
      >
        <Input
          inputMode="decimal"
          autoComplete="off"
          value={line.quantity}
          onChange={(event) => onChange({ ...line, quantity: event.target.value })}
          disabled={disabled}
        />
      </Field>
      <Field density="form" label="Einheit" htmlFor={`invoice-line-${index}-unit`}>
        <SearchableSelect
          id={`invoice-line-${index}-unit`}
          value={line.unit}
          onChange={(unit) => onChange({ ...line, unit })}
          options={unitOptions(line.unit)}
          searchPlaceholder="Einheit suchen…"
          emptyMessage="Keine Einheit gefunden"
          disabled={disabled}
        />
      </Field>
      <Field
        density="form"
        label={line.priceQuantity === 1 ? 'Einzelpreis netto' : `Netto je ${line.priceQuantity}`}
        htmlFor={lineFieldId(index, 'price')}
        required
        error={errors[lineFieldId(index, 'price')]}
      >
        <Input
          kind={AMOUNT_KIND}
          value={line.price}
          onChange={(event) => onChange({ ...line, price: event.target.value })}
          placeholder="0,00"
          disabled={disabled}
        />
      </Field>
      <Field density="form" label="USt." htmlFor={`invoice-line-${index}-tax`}>
        <Select
          value={String(line.taxRateBasisPoints)}
          onValueChange={(value) => {
            const rate = INVOICE_TAX_RATES.find((candidate) => String(candidate) === value);
            if (rate !== undefined) onChange({ ...line, taxRateBasisPoints: rate });
          }}
          disabled={disabled}
        >
          <SelectTrigger id={`invoice-line-${index}-tax`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {INVOICE_TAX_RATES.map((rate) => (
              <SelectItem key={rate} value={String(rate)}>
                {formatTaxRate(rate)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </>
  );
}
