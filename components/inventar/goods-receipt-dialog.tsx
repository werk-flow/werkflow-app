'use client';

import { useState } from 'react';

import { useBanner } from '@/components/ui/banner';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-layout';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { usePendingTask } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { bookGoodsReceipt } from '@/lib/inventory/goods-receipt-actions';
import type { PurchaseOrderDetail } from '@/lib/inventory/order-schemas';
import type { ReceivableLine } from './use-goods-receipt';
import { formatInventoryQuantity, getInventoryUnitLabel } from '@/lib/inventory/types';
import { parseBoundedDecimalInput } from '@/lib/ui/decimal';

/** The named refusals; an article that cannot go into a Lager is offered the work, where the order has one. */
function receiptMessages(target: PurchaseOrderDetail['target']['kind']) {
  const ontoWork =
    target === 'job'
      ? ' Du kannst ihn direkt auf den Auftrag buchen. Ins Lager zurückbuchen lässt er sich von dort aber nicht.'
      : target === 'project'
        ? ' Du kannst ihn direkt auf das Projekt buchen. Ins Lager zurückbuchen lässt er sich von dort aber nicht.'
        : ' Lass die Position weg.';
  return {
    order_not_found: 'Diese Bestellung gibt es nicht mehr.',
    order_not_receivable:
      'Diese Bestellung nimmt keinen Wareneingang mehr an: Sie ist storniert oder schon ganz geliefert. Lade die Seite neu.',
    order_line_not_found: 'Eine Position gibt es in dieser Bestellung nicht mehr. Lade die Seite neu.',
    order_line_unmapped: 'Eine Position hat noch keinen Artikel. Sie lässt sich nicht buchen.',
    receipt_unit_mismatch:
      'Die Einheit einer Position passt nicht mehr zum Artikel. Lade die Seite neu und versuche es noch einmal.',
    receipt_unit_changed:
      'Die Einheit eines Artikels wurde nach der Bestellung geändert. Stell im Inventar wieder die Einheit der Bestellung ein und buche dann.',
    receipt_exceeds_order:
      'Inzwischen ist schon Ware eingegangen: Eine Menge ist jetzt größer als offen. Lade die Seite neu und prüfe die Mengen.',
    receipt_order_changed:
      'Seit du das Formular geöffnet hast, ist zu dieser Bestellung Ware gebucht worden. Lade die Seite neu und prüfe die offenen Mengen.',
    location_not_found: 'Dieses Lager ist nicht mehr aktiv. Wähle ein anderes.',
    item_archived: `Ein Artikel ist archiviert und lässt sich nicht ins Lager buchen.${ontoWork}`,
    item_not_tracked: `Für einen Artikel wird kein Bestand geführt, er lässt sich nicht ins Lager buchen.${ontoWork}`,
    work_changed: 'Der Auftrag wurde inzwischen in ein anderes Projekt verschoben. Versuche es noch einmal.',
    work_cancelled: 'Diese Arbeit ist abgebrochen. Buche die Ware in ein Lager.',
    material_line_not_found:
      'Eine Position ist auf dem Auftrag nicht mehr geplant. Buche die Ware in ein Lager.',
    material_line_cancelled: 'Eine Position wurde auf dem Auftrag entfernt. Buche die Ware in ein Lager.',
    goods_receipt_idempotency_conflict:
      'Dieser Wareneingang wurde schon mit anderen Angaben gebucht. Schließe das Formular und prüfe die Wareneingänge.',
  };
}
const FAILED = 'Der Wareneingang konnte nicht gebucht werden. Versuche es mit denselben Angaben erneut.';
/** The place value for straight onto the order's job or project. */
const ONTO_WORK = 'work';

const formatQuantityInput = (quantity: number): string =>
  new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3, useGrouping: false }).format(quantity);

export type GoodsReceiptDialogProps = {
  order: PurchaseOrderDetail;
  /** The lines with something open, as the opener found them. */
  lines: ReceivableLine[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/** „Wareneingang buchen“: what arrived of the order, into one Lager or straight onto its job or project. */
export function GoodsReceiptDialog(props: GoodsReceiptDialogProps) {
  // Keyed per opening, so each opening starts from the open quantities with its own operation id.
  const [opening, setOpening] = useState({ open: props.open, count: 0 });
  if (opening.open !== props.open)
    setOpening({ open: props.open, count: props.open ? opening.count + 1 : opening.count });
  return <ReceiptForm key={opening.count} {...props} />;
}

type ReceiptFormState = ReturnType<typeof useReceiptForm>;

/** Each field's error by its control id: the place, and each line's quantity within what is open. */
function receiptErrors(
  place: string,
  parsed: ReadonlyArray<{ line: ReceivableLine; amount: number | null | undefined }>,
): Record<string, string | undefined> {
  const errors: Record<string, string | undefined> = {
    'receipt-place': place ? undefined : 'Wähle, wohin die Ware geht.',
  };
  for (const { line, amount } of parsed)
    errors[`receipt-quantity-${line.id}`] =
      amount === undefined || (amount !== null && amount < 0)
        ? 'Gib eine Menge mit höchstens drei Nachkommastellen ein.'
        : amount !== null && amount > line.open
          ? `Höchstens ${formatInventoryQuantity(line.open, line.baseUnit, 3)} sind noch offen.`
          : undefined;
  const first = parsed[0]?.line;
  if (first && !parsed.some(({ amount }) => amount) && !errors[`receipt-quantity-${first.id}`])
    errors[`receipt-quantity-${first.id}`] = 'Gib bei mindestens einer Position eine Menge ein.';
  return errors;
}

/**
 * Focuses the form's first control with an error, in rendered order; true when the receipt must
 * not submit. The form walk stands in for `focusFirstInvalidField`, whose import made the bundler
 * regroup shared chunks and added a script to the office's Aufgaben and settings journeys
 * (audit:lab:office), as for the count view and the wholesaler login
 * (werk-flow/werkflow-planning#15, decisions 29 and 42).
 */
function focusFirstMarkedControl(form: HTMLFormElement, errors: Record<string, string | undefined>): boolean {
  if (!Object.values(errors).some(Boolean)) return false;
  for (const control of form.elements) {
    if (control instanceof HTMLElement && errors[control.id]) {
      control.focus();
      break;
    }
  }
  return true;
}

/** The receipt's typed state, its field errors and its submit. */
function useReceiptForm(order: PurchaseOrderDetail, lines: ReceivableLine[], onDone: () => void) {
  const { showBanner } = useBanner();
  const [operationId] = useState(() => crypto.randomUUID());
  const [place, setPlace] = useState(() =>
    order.target.kind !== 'location'
      ? ONTO_WORK
      : (order.locations.find((location) => location.id === order.target.id)?.id ?? ''),
  );
  const [deliveryNote, setDeliveryNote] = useState('');
  const [quantities, setQuantities] = useState<Record<string, string>>(() =>
    Object.fromEntries(lines.map((line) => [line.id, formatQuantityInput(line.open)])),
  );
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = usePendingTask();
  const parsed = lines.map((line) => ({
    line,
    amount: parseBoundedDecimalInput(quantities[line.id] ?? '', 3),
  }));
  const errors = receiptErrors(place, parsed);
  // The effect promises only what can be booked; submit stops at the first error before it reads this.
  const booked = parsed.flatMap(({ line, amount }) =>
    amount && !errors[`receipt-quantity-${line.id}`] ? [{ line, amount }] : [],
  );

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    setAttempted(true);
    if (focusFirstMarkedControl(event.currentTarget, errors)) return;
    setError(null);
    void run(async () => {
      const result = await bookGoodsReceipt({
        orderId: order.id,
        operationId,
        locationId: place === ONTO_WORK ? null : place,
        deliveryNoteNumber: deliveryNote,
        lines: booked.map(({ line, amount }) => ({
          orderLineId: line.id,
          quantity: amount,
          unit: line.baseUnit,
        })),
        expectedReceivedLines: lines.map((line) => ({
          orderLineId: line.id,
          receivedBaseQuantity: line.receivedBaseQuantity,
        })),
      }).catch(() => null);
      if (!result?.success) {
        setError(result ? describeFailure(result, receiptMessages(order.target.kind), FAILED) : FAILED);
        return;
      }
      showBanner({ variant: 'success', message: 'Der Wareneingang ist gebucht.' });
      onDone();
    });
  };
  const setQuantity = (lineId: string, value: string) =>
    setQuantities((current) => ({ ...current, [lineId]: value }));
  return {
    place,
    setPlace,
    deliveryNote,
    setDeliveryNote,
    quantities,
    setQuantity,
    booked,
    attempted,
    errors,
    error,
    isPending,
    submit,
  };
}

function ReceiptForm({ order, lines, open, onOpenChange }: GoodsReceiptDialogProps) {
  // The lines as this opening showed them: a refresh behind the dialog changes neither the
  // open quantities nor the premise the receipt sends.
  const [shown] = useState(lines);
  const close = () => onOpenChange(false);
  const form = useReceiptForm(order, shown, close);
  const effect = receiptEffect(order, form);
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      size="2xl"
      title="Wareneingang buchen"
      description="Trag ein, was angekommen ist. Was noch fehlt, buchst du später mit einem weiteren Wareneingang."
      state={{
        kind: 'form',
        cancel: false,
        secondaryAction: { variant: 'ghost', label: 'Abbrechen', onClick: close },
        form: {
          kind: 'ready',
          sections: [
            { fields: <ReceiptHeadFields order={order} form={form} /> },
            {
              title: 'Positionen',
              fields: (
                <ul className="divide-y" aria-label="Positionen">
                  {shown.map((line) => (
                    <ReceiptLineRow key={line.id} line={line} form={form} />
                  ))}
                </ul>
              ),
            },
            ...(effect ? [{ fields: <p className="text-sm text-muted-foreground">{effect}</p> }] : []),
          ],
          onSubmit: form.submit,
          submit: { label: 'Wareneingang buchen', pending: form.isPending },
          error: form.error,
        },
      }}
    />
  );
}

/** Where the whole receipt goes, and the delivery note's number. */
function ReceiptHeadFields({ order, form }: { order: PurchaseOrderDetail; form: ReceiptFormState }) {
  const options = [
    ...(order.target.kind === 'location'
      ? []
      : [
          {
            value: ONTO_WORK,
            label: order.target.kind === 'job' ? 'Direkt auf den Auftrag' : 'Direkt auf das Projekt',
          },
        ]),
    ...order.locations.map((location) => ({ value: location.id, label: location.name })),
  ];
  return (
    <FormPair>
      <Field
        density="form"
        label="Wohin geht die Ware?"
        htmlFor="receipt-place"
        required
        error={form.attempted ? form.errors['receipt-place'] : undefined}
      >
        <SearchableSelect
          id="receipt-place"
          disabled={form.isPending}
          value={form.place}
          onChange={form.setPlace}
          options={options}
          placeholder="Lager wählen"
          searchPlaceholder="Lager suchen …"
          emptyMessage="Kein Lager gefunden"
        />
      </Field>
      <Field density="form" label="Lieferschein-Nr." htmlFor="receipt-note">
        <Input
          id="receipt-note"
          disabled={form.isPending}
          value={form.deliveryNote}
          onChange={(event) => form.setDeliveryNote(event.target.value)}
          maxLength={100}
        />
      </Field>
    </FormPair>
  );
}

function ReceiptLineRow({ line, form }: { line: ReceivableLine; form: ReceiptFormState }) {
  const id = `receipt-quantity-${line.id}`;
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-4">
      <div className="min-w-0 text-sm wrap-anywhere sm:flex-1">
        <p className="font-semibold">
          {line.position}. {line.shortText}
        </p>
        <p className="text-xs text-muted-foreground">
          Offen: {formatInventoryQuantity(line.open, line.baseUnit, 3)}
        </p>
      </div>
      <Field
        density="form"
        label={`Eingegangene Menge von ${line.shortText}`}
        htmlFor={id}
        error={form.attempted ? form.errors[id] : undefined}
        className="w-full sm:w-48"
        hideLabel
      >
        <div className="flex items-center gap-2">
          <Input
            id={id}
            inputMode="decimal"
            className="text-right tabular-nums"
            disabled={form.isPending}
            value={form.quantities[line.id] ?? ''}
            onChange={(event) => form.setQuantity(line.id, event.target.value)}
          />
          {/* Short units take the same room, so the quantities stand under each other. */}
          <span className="shrink-0 text-sm text-muted-foreground" style={{ minWidth: 48 }}>
            {getInventoryUnitLabel(line.baseUnit)}
          </span>
        </div>
      </Field>
    </li>
  );
}

/** Before booking: article, quantity, unit, place and what changes. Null until a quantity and a place are chosen. */
function receiptEffect(order: PurchaseOrderDetail, form: ReceiptFormState): string | null {
  const placeName =
    form.place === ONTO_WORK
      ? order.target.label
      : order.locations.find((location) => location.id === form.place)?.name;
  if (!placeName || form.booked.length === 0) return null;
  const items = form.booked
    .map(({ line, amount }) => `${formatInventoryQuantity(amount, line.baseUnit, 3)} ${line.shortText}`)
    .join(', ');
  return form.place === ONTO_WORK
    ? `Auf ${placeName} gilt als entnommen: ${items}. Der Lagerbestand ändert sich nicht.`
    : `Der Bestand in ${placeName} steigt um: ${items}.`;
}
