'use client';

import { useEffect } from 'react';
import { X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { QuantityStepper } from '@/components/ui/quantity-stepper';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { SectionError } from '@/components/ui/section-error';
import { Textarea } from '@/components/ui/textarea';
import type { InventoryPickerOption } from '@/lib/inventory/types';
import {
  formatInventoryQuantity,
  getInventoryUnitLabel,
  INVENTORY_ITEM_TYPE_LABELS,
} from '@/lib/inventory/types';
import { parseDecimalInput } from '@/lib/ui/decimal';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { cn } from '@/lib/utils';
import type { getLocationOptions, MaterialDialogMode, MaterialDialogRow } from './job-material-dialog-model';

type MaterialDialogRowCardProps = {
  row: MaterialDialogRow;
  /** Undefined when the catalog page no longer holds the row's item. */
  item: InventoryPickerOption | undefined;
  locationOptions: ReturnType<typeof getLocationOptions>;
  stockUnknown: boolean;
  mode: MaterialDialogMode;
  canRemove: boolean;
  quantityError: { message: string } | null;
  canReportShortage: boolean;
  onChange: (patch: Partial<MaterialDialogRow>) => void;
  onRemove: () => void;
};

/** One selected position of the material dialog: quantity, location, note and its effect. */
export function MaterialDialogRowCard(props: MaterialDialogRowCardProps) {
  const { item, canRemove, onRemove, mode, locationOptions, stockUnknown, canReportShortage } = props;
  return (
    <div className="rounded-md border bg-background p-3">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{item?.name ?? 'Artikel'}</p>
          <p className="text-xs text-muted-foreground">
            {item?.categoryName ?? INVENTORY_ITEM_TYPE_LABELS[item?.itemType ?? 'material']}
          </p>
        </div>
        {canRemove && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            label="Position entfernen"
            className="shrink-0"
            onClick={onRemove}
          >
            <X className="size-3.5" />
          </Button>
        )}
      </div>

      {mode === 'take' && !locationOptions.length && !props.row.retryStock ? (
        <p className="text-sm">
          {stockUnknown ? (
            'Der Bestand ist unbekannt. Lade die Lager erneut.'
          ) : (
            <>
              Kein Lager hat diesen Artikel auf Vorrat.{' '}
              {canReportShortage
                ? 'Hält dich das auf, füge unter „Blocker & Parkplatz“ einen Blocker mit dem Grund „Material“ hinzu.'
                : 'Sag im Büro Bescheid.'}
            </>
          )}
        </p>
      ) : (
        <MaterialRowFields {...props} />
      )}
    </div>
  );
}

function MaterialRowFields({
  row,
  item,
  mode,
  locationOptions,
  onChange,
  quantityError,
}: MaterialDialogRowCardProps) {
  const unitLabel = item ? getInventoryUnitLabel(item.unit) : '';
  const effectQuantity = item
    ? formatInventoryQuantity(parseDecimalInput(row.quantity), item.unit)
    : row.quantity;
  const fieldIdPrefix = `material-row-${row.key}`;
  const quantityId = `${fieldIdPrefix}-quantity`;
  useEffect(() => {
    if (quantityError) focusFirstInvalidField({ [quantityId]: quantityError.message });
  }, [quantityError, quantityId]);

  return (
    <div className="space-y-3">
      {row.retryStock && (
        <SectionError title="Der Bestand konnte nicht geladen werden." onRetry={row.retryStock}>
          Menge und Notiz bleiben erhalten.
        </SectionError>
      )}
      <Field label="Menge" htmlFor={quantityId} required error={quantityError?.message}>
        <QuantityStepper
          value={row.quantity}
          onChange={(value) => onChange({ quantity: value })}
          unitLabel={unitLabel}
          min={0}
        />
      </Field>
      {mode !== 'use' && !row.retryStock && (
        <Field
          label="Lager"
          htmlFor={`${fieldIdPrefix}-location`}
          required={mode === 'take' || mode === 'return'}
        >
          <SearchableSelect
            options={locationOptions}
            value={row.locationId}
            onChange={(value) => onChange({ locationId: value })}
            placeholder={mode === 'plan' || mode === 'edit' ? 'Nicht festgelegt' : 'Lager wählen'}
            searchPlaceholder="Lager suchen …"
            emptyMessage="Kein Lager gefunden"
            allowNone={mode === 'plan' || mode === 'edit'}
            noneLabel="Nicht festgelegt"
          />
        </Field>
      )}
      <Field label="Notiz" htmlFor={`${fieldIdPrefix}-notes`}>
        <Textarea value={row.notes} onChange={(event) => onChange({ notes: event.target.value })} />
      </Field>
      {!row.retryStock && <MaterialRowEffect mode={mode} effectQuantity={effectQuantity} />}
    </div>
  );
}

/** What saving this row does to the stock, in words. */
function MaterialRowEffect({ mode, effectQuantity }: { mode: MaterialDialogMode; effectQuantity: string }) {
  return (
    <p
      className={cn(
        'rounded-md px-3 py-2 text-xs',
        mode === 'take' && 'bg-muted text-muted-foreground',
        mode === 'return' && 'bg-success-soft text-success-soft-foreground',
        mode === 'use' && 'bg-muted text-muted-foreground',
        (mode === 'plan' || mode === 'edit') && 'bg-info-soft text-info-soft-foreground',
      )}
    >
      {mode === 'take'
        ? `Diese Zeile zieht ${effectQuantity} aus dem Lager ab.`
        : mode === 'use'
          ? `Diese Zeile bucht ${effectQuantity} als verbraucht. Der Lagerbestand bleibt gleich.`
          : mode === 'return'
            ? `Diese Zeile legt ${effectQuantity} zurück ins Lager.`
            : 'Diese Zeile plant Bedarf. Der Bestand bleibt unverändert.'}
    </p>
  );
}
