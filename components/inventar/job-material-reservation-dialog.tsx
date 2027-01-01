'use client';

import { useState } from 'react';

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
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { QuantityStepper } from '@/components/ui/quantity-stepper';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { SectionError } from '@/components/ui/section-error';
import type { ReadFailure } from '@/hooks/use-client-read';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { setJobMaterialReservation } from '@/lib/inventory/reservation-actions';
import {
  formatInventoryQuantity,
  getInventoryUnitLabel,
  type InventoryLocation,
  type JobMaterialLine,
} from '@/lib/inventory/types';
import { parseBoundedDecimalInput } from '@/lib/ui/decimal';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import {
  initialReservationPlace,
  proposedReservation,
  reservationPlaces,
  type ReservationPlace,
} from './job-material-reservation-model';

type Reserve = typeof setJobMaterialReservation;

const MESSAGES = {
  work_cancelled: 'Diese Arbeit ist storniert. Für sie lässt sich nichts mehr reservieren.',
  line_not_found: 'Die Materialposition gibt es nicht mehr. Schließe das Fenster und lade die Seite neu.',
  item_not_found: 'Der Artikel ist archiviert oder führt keinen Bestand.',
  location_not_found: 'Das Lager ist archiviert. Wähle ein anderes.',
  material_line_item_changed:
    'Die Materialposition wurde inzwischen geändert. Schließe den Dialog, prüfe den Artikel und versuche es erneut.',
  quantity_required: 'Gib eine Menge von 0 oder mehr mit höchstens drei Nachkommastellen ein.',
};
const FAILED = 'Die Reservierung konnte nicht gespeichert werden. Versuche es noch einmal.';

/**
 * Admin and Büro set what a planned line holds at one Lager. The dialog names
 * article, quantity, unit, Lager and that the stock stays where it is before
 * the booking, and frees the line's reservation at a Lager with „Freigeben“.
 */
export function JobMaterialReservationDialog({
  open,
  line,
  locations,
  catalogFailure,
  workCancelled,
  onOpenChange,
  reserve,
}: {
  open: boolean;
  line: JobMaterialLine;
  locations: InventoryLocation[];
  /** The Lager read failed; the dialog keeps the last known Lager, if any, and retries. */
  catalogFailure: ReadFailure | null;
  workCancelled: boolean;
  onOpenChange: (open: boolean) => void;
  reserve: Reserve;
}) {
  const locationsUnknown = catalogFailure !== null;
  const places = reservationPlaces(line, locations, { workCancelled, locationsUnknown });
  const form = useReservationForm({ line, places, onOpenChange, reserve });
  return (
    <Dialog open={open} onOpenChange={onOpenChange} pending={form.isPending}>
      <DialogContent size="sm">
        <form onSubmit={form.submit} noValidate className="contents">
          <DialogHeader>
            <DialogTitle>Material reservieren</DialogTitle>
            <DialogDescription>{line.itemName}</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            {catalogFailure && <SectionError failure={catalogFailure} />}
            {/* After a failed Lager read, „Kein freier Bestand“ would be a wrong answer. */}
            {(places.length > 0 || !locationsUnknown) && (
              <ReservationFields line={line} places={places} form={form} workCancelled={workCancelled} />
            )}
            <HeldPlaces line={line} places={places} form={form} />
            <ErrorText>{form.error}</ErrorText>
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
            {places.length > 0 && (
              <Button type="submit" pending={form.isPending}>
                {workCancelled ? 'Speichern' : 'Reservieren'}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The Lager and the quantity, with the sentence that names the booking's effect. */
function ReservationFields({
  workCancelled,
  line,
  places,
  form,
}: {
  workCancelled: boolean;
  line: JobMaterialLine;
  places: ReservationPlace[];
  form: ReturnType<typeof useReservationForm>;
}) {
  if (workCancelled && places.length === 0) return <p>{MESSAGES.work_cancelled}</p>;
  return places.length === 0 ? (
    <EmptyState
      size="compact"
      title="Kein freier Bestand."
      reason="In keinem Lager ist dieser Artikel frei."
      nextStep="Buche zuerst Bestand ein oder gib eine andere Reservierung frei."
    />
  ) : (
    <>
      {workCancelled && (
        <p>Das Projekt ist storniert. Du kannst die Reservierung verringern oder freigeben.</p>
      )}
      <Field label="Lager" htmlFor="reservation-place" required error={form.placeError}>
        <SearchableSelect
          disabled={form.isPending}
          value={form.place?.locationId ?? ''}
          onChange={form.choosePlace}
          options={places.map((place) => ({
            value: place.locationId,
            label: workCancelled
              ? `${place.name} · ${formatInventoryQuantity(place.held, line.unit, 3)} reserviert`
              : `${place.name} · ${formatInventoryQuantity(place.free, line.unit, 3)} frei`,
          }))}
          placeholder="Lager wählen"
          searchPlaceholder="Lager suchen …"
          emptyMessage="Kein Lager gefunden"
        />
      </Field>
      <Field label="Reservierte Menge" htmlFor="reservation-quantity" required error={form.quantityError}>
        <QuantityStepper
          min={0}
          disabled={form.isPending}
          value={form.quantity}
          onChange={form.setQuantity}
          unitLabel={getInventoryUnitLabel(line.unit)}
        />
      </Field>
      <p className="rounded-md bg-panel px-3 py-2 text-sm wrap-anywhere">
        {line.itemName}: {formatInventoryQuantity(form.amount ?? 0, line.unit, 3)} im Lager{' '}
        {form.place?.name ?? '…'} für diese Position. Der Bestand bleibt, wo er ist; für andere Aufträge ist
        die Menge nicht mehr verfügbar.
      </p>
    </>
  );
}

function HeldPlaces({
  line,
  places,
  form,
}: {
  line: JobMaterialLine;
  places: ReservationPlace[];
  form: ReturnType<typeof useReservationForm>;
}) {
  const held = places.filter((place) => place.held > 0);
  // Hidden while empty: the form above reserves; there is nothing to release.
  if (held.length === 0) return null;
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Reserviert für diese Position</p>
      <ul className="divide-y rounded-md border">
        {held.map((place) => (
          <li
            key={place.locationId}
            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
          >
            <span className="min-w-0 wrap-anywhere">
              {place.name}: {formatInventoryQuantity(place.held, line.unit, 3)}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={form.isPending}
              onClick={() => form.release(place)}
            >
              Freigeben
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

type ReserveResult = Awaited<ReturnType<Reserve>>;

/** The field errors of the form, before the first attempt marks them. */
function reservationErrors(place: ReservationPlace | undefined, amount: number | null, unit: string) {
  return {
    'reservation-place': place ? undefined : 'Wähle ein Lager.',
    'reservation-quantity':
      amount === null || amount < 0 || amount >= 1e9
        ? 'Gib eine Menge von 0 oder mehr mit höchstens drei Nachkommastellen ein.'
        : place && amount > place.limit
          ? `Höchstens ${formatInventoryQuantity(place.limit, unit, 3)} möglich.`
          : undefined,
  };
}

/** The sentence for a refused or limited save, or null when the reservation was saved. */
function reservationFailure(
  result: ReserveResult | null,
  target: ReservationPlace,
  unit: string,
): string | null {
  if (!result) return FAILED;
  if (!result.success) return describeFailure(result, MESSAGES, FAILED);
  if (result.status === 'saved') return null;
  const possible = formatInventoryQuantity(result.possibleQuantity, unit, 3);
  return result.limit === 'stock'
    ? `Im Lager ${target.name} sind nur noch ${possible} frei. Ein anderer Auftrag hat inzwischen reserviert.`
    : `Für diese Position sind nur noch ${possible} offen.`;
}

function useReservationForm({
  line,
  places,
  onOpenChange,
  reserve,
}: {
  line: JobMaterialLine;
  places: ReservationPlace[];
  onOpenChange: (open: boolean) => void;
  reserve: Reserve;
}) {
  const [placeId, setPlaceId] = useState(() => initialReservationPlace(line, places)?.locationId ?? '');
  const place = places.find((entry) => entry.locationId === placeId);
  const [quantity, setQuantity] = useState(() => String(proposedReservation(place)).replace('.', ','));
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { showBanner } = useBanner();
  const { run, isPending } = useServerAction(reserve);
  const amount = parseBoundedDecimalInput(quantity, 3) ?? null;
  const errors = reservationErrors(place, amount, line.unit);
  const placeError = attempted ? errors['reservation-place'] : undefined;
  const quantityError = attempted ? errors['reservation-quantity'] : undefined;

  function choosePlace(next: string) {
    setPlaceId(next);
    setQuantity(
      String(proposedReservation(places.find((entry) => entry.locationId === next))).replace('.', ','),
    );
  }

  async function save(target: ReservationPlace, next: number, success: string) {
    setError(null);
    const result = await run({
      lineId: line.id,
      itemId: line.itemId,
      locationId: target.locationId,
      quantity: next,
    }).catch(() => null);
    const failure = reservationFailure(result, target, line.unit);
    if (failure) {
      setError(failure);
      return;
    }
    onOpenChange(false);
    showBanner({ variant: 'success', message: success });
  }

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setAttempted(true);
    if (focusFirstInvalidField(errors) || !place || amount === null) return;
    void save(
      place,
      amount,
      amount === 0 ? 'Die Reservierung wurde freigegeben.' : 'Das Material ist reserviert.',
    );
  };

  const release = (target: ReservationPlace) => void save(target, 0, 'Die Reservierung wurde freigegeben.');

  return {
    place,
    choosePlace,
    quantity,
    setQuantity,
    amount,
    placeError,
    quantityError,
    error,
    isPending,
    submit,
    release,
  };
}
