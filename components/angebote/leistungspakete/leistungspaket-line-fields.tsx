'use client';

import { OrderButtons } from '@/components/angebote/editor/offer-section-fields';
import { Badge } from '@/components/ui/badge';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useJobEntityOptions } from '@/hooks/use-job-entity-options';
import { formatTaxRate } from '@/lib/document-rendering/format';
import { INVOICE_TAX_RATES } from '@/lib/invoices/types';
import { OFFERED_INVENTORY_UNITS } from '@/lib/inventory/units';
import type { JobEntityOption } from '@/lib/jobs/option-types';
import { packageLineFieldId, type PackageLineForm } from '@/lib/price-catalog/package-form';
import { PACKAGE_LINE_KIND_LABELS } from '@/lib/price-catalog/packages';
import { AMOUNT_KIND } from '@/lib/ui/amount-input';

// E1's units; more than nine, so the choice searches.
const UNIT_OPTIONS = OFFERED_INVENTORY_UNITS.map((unit) => ({ value: unit.code, label: unit.label }));

type LineProps = {
  index: number;
  line: PackageLineForm;
  onChange: (line: PackageLineForm) => void;
  errors: Record<string, string | undefined>;
  disabled: boolean;
};

/** One line of a Paket: its kind, its article, Leistung or own values, its quantity and its order buttons. */
export function PackageLineFields({
  count,
  known,
  onMove,
  onRemove,
  ...props
}: LineProps & {
  count: number;
  /** Names of the stored lines' articles and Leistungen. */
  known: JobEntityOption[];
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}) {
  const label = `Zeile ${String(props.index + 1)}`;
  return (
    <li aria-label={label} className="space-y-3 p-3 sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm text-muted-foreground tabular-nums">
          {props.index + 1}
          <Badge variant="outline">{PACKAGE_LINE_KIND_LABELS[props.line.kind]}</Badge>
        </span>
        <OrderButtons
          label={label}
          index={props.index}
          count={count}
          onMove={onMove}
          onRemove={onRemove}
          disabled={props.disabled}
        />
      </div>
      {props.line.kind === 'free' ? (
        <FreeLineFields {...props} />
      ) : (
        <CatalogLineFields {...props} known={known} />
      )}
    </li>
  );
}

function QuantityField({ index, line, onChange, errors, disabled }: LineProps) {
  const id = packageLineFieldId(index, 'quantity');
  return (
    <Field label="Menge" htmlFor={id} required error={errors[id]}>
      <Input
        inputMode="decimal"
        autoComplete="off"
        value={line.quantity}
        onChange={(event) => onChange({ ...line, quantity: event.target.value })}
        disabled={disabled}
      />
    </Field>
  );
}

/** An article or a Leistung of the organization, and its quantity in the entry's unit. */
function CatalogLineFields(props: LineProps & { known: JobEntityOption[] }) {
  const { index, line, onChange, errors, disabled, known } = props;
  const id = packageLineFieldId(index, 'entry');
  const article = line.kind === 'article';
  const search = useJobEntityOptions(
    { kind: article ? 'inventory-items' : 'leistungen' },
    line.entryId ? [line.entryId] : [],
    // Only this line's own stored entry: another line's may be of the other kind.
    known.filter((option) => option.value === line.entryId),
  );
  return (
    <div className="grid gap-3 sm:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]">
      <Field label={article ? 'Artikel' : 'Leistung'} htmlFor={id} required error={errors[id]}>
        <SearchableSelect
          id={id}
          value={line.entryId}
          onChange={(entryId) => onChange({ ...line, entryId })}
          options={search.options}
          onSearchChange={search.onSearchChange}
          loading={search.loading}
          loadFailure={search.loadFailure}
          onLoadMore={search.onLoadMore}
          disabled={disabled}
          placeholder={article ? 'Artikel wählen…' : 'Leistung wählen…'}
          searchPlaceholder="Nummer oder Name…"
          emptyMessage={article ? 'Kein Artikel gefunden' : 'Keine Leistung gefunden'}
        />
      </Field>
      <QuantityField {...props} />
    </div>
  );
}

/** A free line's own Bezeichnung, Beschreibung, quantity, unit, net price and VAT rate. */
function FreeLineFields(props: LineProps) {
  const { index, line, onChange, errors, disabled } = props;
  const fieldId = (field: 'name' | 'unit' | 'price') => packageLineFieldId(index, field);
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Bezeichnung" htmlFor={fieldId('name')} required error={errors[fieldId('name')]}>
          <Input
            value={line.name}
            onChange={(event) => onChange({ ...line, name: event.target.value })}
            maxLength={200}
            autoComplete="off"
            disabled={disabled}
          />
        </Field>
        <Field label="Beschreibung" htmlFor={`${fieldId('name')}-description`}>
          <Input
            value={line.description}
            onChange={(event) => onChange({ ...line, description: event.target.value })}
            maxLength={2000}
            autoComplete="off"
            disabled={disabled}
          />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <QuantityField {...props} />
        <Field label="Einheit" htmlFor={fieldId('unit')} required error={errors[fieldId('unit')]}>
          <SearchableSelect
            id={fieldId('unit')}
            options={UNIT_OPTIONS}
            value={line.unit}
            placeholder="Einheit wählen"
            onChange={(unit) => onChange({ ...line, unit })}
            searchPlaceholder="Einheit suchen …"
            emptyMessage="Keine Einheit gefunden"
            disabled={disabled}
          />
        </Field>
        <Field label="Einzelpreis netto" htmlFor={fieldId('price')} required error={errors[fieldId('price')]}>
          <Input
            kind={AMOUNT_KIND}
            value={line.price}
            onChange={(event) => onChange({ ...line, price: event.target.value })}
            placeholder="0,00"
            disabled={disabled}
          />
        </Field>
        <Field label="MwSt." htmlFor={`${fieldId('price')}-tax`} required>
          <Select
            value={String(line.taxRateBasisPoints)}
            onValueChange={(value) => {
              const rate = INVOICE_TAX_RATES.find((candidate) => String(candidate) === value);
              if (rate !== undefined) onChange({ ...line, taxRateBasisPoints: rate });
            }}
            disabled={disabled}
          >
            <SelectTrigger>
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
      </div>
    </>
  );
}
