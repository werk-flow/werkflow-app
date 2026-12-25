'use client';

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { Field } from '@/components/ui/field';
import { Label } from '@/components/ui/label';
import { QuantityStepper } from '@/components/ui/quantity-stepper';
import { Textarea } from '@/components/ui/textarea';
import type { InventoryLocation } from '@/lib/inventory/types';
import { formatInventoryQuantity, getInventoryUnitLabel } from '@/lib/inventory/types';
import { parseDecimalInput } from '@/lib/ui/decimal';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { type StockDialogState } from './inventory-form-state';
import { LocationSelectWithCreate } from './location-select-with-create';

type StockAdjustmentDialogProps = {
  state: StockDialogState;
  setState: (state: StockDialogState) => void;
  locations: InventoryLocation[];
  isSaving: boolean;
  error: string | null;
  onSave: () => void;
};

/** An open adjustment: the item, the Lager, the direction and the entered values. */
type OpenStockDialogState = NonNullable<StockDialogState>;

export function StockAdjustmentDialog({
  state,
  setState,
  locations,
  isSaving,
  error,
  onSave,
}: StockAdjustmentDialogProps) {
  const quantity = state ? parseDecimalInput(state.quantity) : 0;
  const selectedLocation = state ? locations.find((location) => location.id === state.locationId) : null;
  const [attempted, setAttempted] = useState(false);
  // Another item starts without the previous item's errors (adjust state on prop change).
  const itemId = state?.item.id ?? null;
  const [attemptedItemId, setAttemptedItemId] = useState(itemId);
  if (itemId !== attemptedItemId) {
    setAttemptedItemId(itemId);
    setAttempted(false);
  }
  // Keyed by control id in visual order; shown after the first submit attempt.
  const validationErrors = {
    'inventory-stock-location': state && !state.locationId ? 'Bitte wähle ein Lager.' : undefined,
    'inventory-stock-quantity': state && quantity <= 0 ? 'Bitte gib eine Menge größer als 0 ein.' : undefined,
  };
  const locationError = attempted ? validationErrors['inventory-stock-location'] : undefined;
  const quantityError = attempted ? validationErrors['inventory-stock-quantity'] : undefined;

  const close = () => setState(null);
  return (
    <DialogLayout
      open={!!state}
      onOpenChange={(open) => !open && close()}
      title="Bestand ändern"
      description={state?.item.name ?? ''}
      state={{
        kind: 'form',
        cancel: false,
        secondaryAction: { variant: 'ghost', label: 'Abbrechen', onClick: close },
        form: {
          kind: 'ready',
          sections: [
            {
              fields: state ? (
                <StockAdjustmentFields
                  state={state}
                  setState={setState}
                  locations={locations}
                  locationError={locationError}
                  quantityError={quantityError}
                />
              ) : (
                <></>
              ),
            },
          ],
          feedback: state && (
            <StockEffectNote state={state} quantity={quantity} selectedLocation={selectedLocation} />
          ),
          error,
          onSubmit: () => {
            setAttempted(true);
            if (!state || focusFirstInvalidField(validationErrors)) return;
            onSave();
          },
          submit: { label: 'Speichern', pending: isSaving },
        },
      }}
    />
  );
}

/** The direction, Lager, quantity and reason of an open adjustment. */
function StockAdjustmentFields({
  state,
  setState,
  locations,
  locationError,
  quantityError,
}: {
  state: OpenStockDialogState;
  setState: (state: StockDialogState) => void;
  locations: InventoryLocation[];
  locationError: string | undefined;
  quantityError: string | undefined;
}) {
  return (
    <>
      <div className="grid gap-1.5">
        <Label className="text-action leading-normal" id="inventory-stock-action-label">
          Aktion
        </Label>
        <div className="grid grid-cols-2 gap-2" role="group" aria-labelledby="inventory-stock-action-label">
          <Button
            type="button"
            aria-pressed={state.direction === 'add'}
            variant={state.direction === 'add' ? 'selected' : 'outline'}
            onClick={() => setState({ ...state, direction: 'add' })}
          >
            Hinzufügen
          </Button>
          <Button
            type="button"
            aria-pressed={state.direction === 'remove'}
            variant={state.direction === 'remove' ? 'selected' : 'outline'}
            onClick={() => setState({ ...state, direction: 'remove' })}
          >
            Entnehmen
          </Button>
        </div>
      </div>
      <Field density="form" label="Lager" htmlFor="inventory-stock-location" required error={locationError}>
        <LocationSelectWithCreate
          locations={locations}
          value={state.locationId}
          onValueChange={(value) => setState({ ...state, locationId: value })}
          placeholder="Lager wählen oder erstellen"
        />
      </Field>
      <Field
        density="form"
        label={`Menge (${getInventoryUnitLabel(state.item.unit)})`}
        htmlFor="inventory-stock-quantity"
        required
        error={quantityError}
      >
        <QuantityStepper
          value={state.quantity}
          onChange={(value) => setState({ ...state, quantity: value })}
          unitLabel={getInventoryUnitLabel(state.item.unit)}
          min={0}
        />
      </Field>
      <Field density="form" label="Grund" htmlFor="inventory-stock-reason">
        <Textarea
          value={state.reason}
          onChange={(event) => setState({ ...state, reason: event.target.value })}
        />
      </Field>
    </>
  );
}

/** What the booking will do, in words, before it is saved. */
function StockEffectNote({
  state,
  quantity,
  selectedLocation,
}: {
  state: OpenStockDialogState;
  quantity: number;
  selectedLocation: InventoryLocation | null | undefined;
}) {
  return (
    <p className="text-sm tabular-nums">
      {state.direction === 'add'
        ? `Diese Aktion fügt ${formatInventoryQuantity(
            quantity,
            state.item.unit,
          )} ${selectedLocation ? `zu ${selectedLocation.name}` : 'zum Inventar'} hinzu.`
        : `Diese Aktion zieht ${formatInventoryQuantity(
            quantity,
            state.item.unit,
          )} ${selectedLocation ? `aus ${selectedLocation.name}` : 'aus dem Inventar'} ab.`}
    </p>
  );
}
