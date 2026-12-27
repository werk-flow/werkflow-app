'use client';

import { useContext, useState } from 'react';
import { StaleRegion } from '@/components/shared/stale-region';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { QuantityStepper } from '@/components/ui/quantity-stepper';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Textarea } from '@/components/ui/textarea';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { transferInventoryStock } from '@/lib/inventory/transfer-actions';
import {
  formatInventoryQuantity,
  getInventoryUnitLabel,
  type InventoryLocation,
  type InventoryOverviewItem,
} from '@/lib/inventory/types';
import { parseBoundedDecimalInput } from '@/lib/ui/decimal';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { StaleStockContext } from './inventory-read';

const MESSAGES = {
  item_not_found: 'Der Artikel ist nicht mehr für Bestandsbuchungen verfügbar.',
  location_not_found: 'Ein Lager ist nicht mehr verfügbar. Wähle die Lager erneut.',
  same_location: 'Wähle zwei verschiedene Lager.',
  quantity_required: 'Gib eine Menge größer als 0 mit höchstens drei Nachkommastellen ein.',
  stock_would_go_negative: 'Im Ausgangslager ist nicht genug Bestand. Prüfe die Menge.',
  stock_reserved:
    'Im Ausgangslager ist dieser Bestand für geplante Aufträge reserviert. Gib zuerst die Reservierung im Auftrag frei oder lagere weniger um.',
  material_idempotency_conflict:
    'Diese Buchung wurde schon mit anderen Angaben gespeichert. Schließe das Formular und prüfe die Bestände.',
};

export function InventoryTransferDialog({
  open,
  onOpenChange,
  item,
  locations,
  fromLocationId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: Pick<InventoryOverviewItem, 'id' | 'name' | 'unit'>;
  locations: Array<Pick<InventoryLocation, 'id' | 'name' | 'isActive'>>;
  fromLocationId: string;
}) {
  const stale = useContext(StaleStockContext);
  const form = useTransferForm({ onOpenChange, item, locations, fromLocationId });
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!stale) form.submit();
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} pending={form.isPending}>
      <DialogContent size="sm">
        <form onSubmit={submit} noValidate className="contents">
          <DialogHeader>
            <DialogTitle>Bestand umlagern</DialogTitle>
            <DialogDescription>{item.name}</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            {stale && (
              <StaleRegion stale {...stale}>
                {null}
              </StaleRegion>
            )}
            <TransferFields form={form} item={item} />
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={form.isPending}
            >
              Abbrechen
            </Button>
            {!stale && (
              <Button type="submit" pending={form.isPending}>
                Umlagern
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function useTransferForm({
  onOpenChange,
  item,
  locations,
  fromLocationId,
}: Omit<Parameters<typeof InventoryTransferDialog>[0], 'open'>) {
  const [from, setFromState] = useState(fromLocationId);
  const [to, setTo] = useState('');
  // A destination that becomes the source is cleared, so the form never shows one place twice.
  const setFrom = (next: string) => {
    setFromState(next);
    if (next === to) setTo('');
  };
  const [quantity, setQuantity] = useState('1');
  const [note, setNote] = useState('');
  const [operationId] = useState(() => crypto.randomUUID());
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { showBanner } = useBanner();
  const { run, isPending } = useServerAction(transferInventoryStock);
  const amount = parseBoundedDecimalInput(quantity, 3);
  const activeLocations = locations.filter((location) => location.isActive);
  const fromLocation = activeLocations.find((location) => location.id === from);
  const toLocation = activeLocations.find((location) => location.id === to);
  const errors = {
    'transfer-from': !fromLocation ? 'Wähle das Ausgangslager.' : undefined,
    'transfer-to': !toLocation
      ? 'Wähle das Ziellager.'
      : from === to
        ? 'Wähle ein anderes Ziellager.'
        : undefined,
    'transfer-quantity':
      !amount || amount <= 0 || amount >= 1e9
        ? 'Gib eine Menge größer als 0 mit höchstens drei Nachkommastellen ein.'
        : undefined,
  };
  const submit = () => {
    setAttempted(true);
    if (focusFirstInvalidField(errors) || !amount) return;
    setError(null);
    void run({ itemId: item.id, fromLocationId: from, toLocationId: to, quantity: amount, note, operationId })
      .then((result) => {
        if (!result.success) {
          setError(
            describeFailure(
              result,
              MESSAGES,
              'Die Umlagerung konnte nicht bestätigt werden. Versuche es mit denselben Angaben erneut.',
            ),
          );
          return;
        }
        onOpenChange(false);
        showBanner({ variant: 'success', message: 'Der Bestand wurde umgelagert.' });
      })
      .catch(() =>
        setError('Die Umlagerung konnte nicht bestätigt werden. Versuche es mit denselben Angaben erneut.'),
      );
  };
  return {
    from,
    setFrom,
    to,
    setTo,
    quantity,
    setQuantity,
    note,
    setNote,
    attempted,
    errors,
    error,
    amount,
    fromLocation,
    toLocation,
    activeLocations,
    isPending,
    submit,
  };
}

function TransferPlaces({ form }: { form: ReturnType<typeof useTransferForm> }) {
  const { from, setFrom, to, setTo, activeLocations, attempted, errors } = form;
  return (
    <>
      <Field
        label="Von"
        htmlFor="transfer-from"
        required
        error={attempted ? errors['transfer-from'] : undefined}
      >
        <SearchableSelect
          disabled={form.isPending}
          value={from}
          onChange={setFrom}
          options={activeLocations.map((location) => ({ value: location.id, label: location.name }))}
          placeholder="Ausgangslager wählen"
          searchPlaceholder="Lager suchen …"
          emptyMessage="Kein Lager gefunden"
        />
      </Field>
      <Field
        label="Nach"
        htmlFor="transfer-to"
        required
        error={attempted ? errors['transfer-to'] : undefined}
      >
        <SearchableSelect
          disabled={form.isPending}
          value={to}
          onChange={setTo}
          options={activeLocations
            .filter((location) => location.id !== from)
            .map((location) => ({ value: location.id, label: location.name }))}
          placeholder="Ziellager wählen"
          searchPlaceholder="Lager suchen …"
          emptyMessage="Kein anderes Lager vorhanden"
        />
      </Field>
    </>
  );
}
function TransferFields({
  form,
  item,
}: {
  form: ReturnType<typeof useTransferForm>;
  item: Pick<InventoryOverviewItem, 'id' | 'name' | 'unit'>;
}) {
  const { quantity, setQuantity, note, setNote, attempted, errors, amount, fromLocation, toLocation, error } =
    form;
  return (
    <>
      <TransferPlaces form={form} />
      <Field
        label="Menge"
        htmlFor="transfer-quantity"
        required
        error={attempted ? errors['transfer-quantity'] : undefined}
      >
        <QuantityStepper
          disabled={form.isPending}
          value={quantity}
          onChange={setQuantity}
          unitLabel={getInventoryUnitLabel(item.unit)}
        />
      </Field>
      <Field label="Notiz" htmlFor="transfer-note">
        <Textarea
          disabled={form.isPending}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={2000}
        />
      </Field>
      <p className="rounded-md bg-panel px-3 py-2 text-sm wrap-anywhere">
        {item.name}: {formatInventoryQuantity(amount ?? 0, item.unit, 3)} von {fromLocation?.name ?? '…'} nach{' '}
        {toLocation ? `${toLocation.name}.` : '…'} Der Gesamtbestand bleibt gleich.
      </p>
      <ErrorText>{error}</ErrorText>
    </>
  );
}
