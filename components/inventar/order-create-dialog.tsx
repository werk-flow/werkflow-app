'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';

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
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useJobEntityOptions } from '@/hooks/use-job-entity-options';
import { useReportPending } from '@/hooks/use-report-pending';
import { untilPageLeaves, usePendingTask } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { createPurchaseOrder } from '@/lib/inventory/order-actions';
import { PURCHASE_ORDER_LINE_LIMIT, type PurchaseOrderTarget } from '@/lib/inventory/order-schemas';
import { getInventoryUnitLabel } from '@/lib/inventory/types';
import { isInventoryUnitCode } from '@/lib/inventory/units';
import { parseBoundedDecimalInput } from '@/lib/ui/decimal';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

const UNIT_UNKNOWN =
  'Dieser Artikel hat eine Einheit außerhalb der Liste („Einheit prüfen“). Wähle im Inventar beim Artikel eine Einheit aus der Liste, dann bestelle ihn.';
const MESSAGES = {
  supplier_not_found: 'Diesen Großhändler gibt es nicht mehr. Wähle einen anderen.',
  job_not_found: 'Diesen Auftrag gibt es nicht mehr. Wähle einen anderen.',
  project_not_found: 'Dieses Projekt gibt es nicht mehr. Wähle ein anderes.',
  location_not_found: 'Dieses Lager ist nicht mehr aktiv. Wähle ein anderes.',
  work_changed: 'Der Auftrag wurde inzwischen in ein anderes Projekt verschoben. Versuche es noch einmal.',
  work_cancelled: 'Diese Arbeit ist abgebrochen. Für sie lässt sich nichts mehr bestellen.',
  item_not_found: 'Ein Artikel ist archiviert oder gelöscht. Entferne ihn aus der Bestellung.',
  unit_unknown: UNIT_UNKNOWN,
  unit_changed:
    'Die Einheit eines Artikels wurde inzwischen geändert. Entferne ihn und füge ihn neu hinzu, damit die Menge in der richtigen Einheit zählt.',
  purchase_order_idempotency_conflict:
    'Diese Bestellung wurde schon mit anderen Angaben gespeichert. Schließe das Formular und prüfe die Bestellungen.',
};
const FAILED = 'Die Bestellung konnte nicht gespeichert werden. Versuche es mit denselben Angaben erneut.';

const TARGET_KINDS: Record<PurchaseOrderTarget['kind'], string> = {
  job: 'Auftrag',
  project: 'Projekt',
  location: 'Lager',
};
const TARGET_REQUIRED: Record<PurchaseOrderTarget['kind'], string> = {
  job: 'Wähle den Auftrag.',
  project: 'Wähle das Projekt.',
  location: 'Wähle das Lager.',
};

type DraftLine = { itemId: string; name: string; unit: string; quantity: string };

/** „Bestellung anlegen“: what the office ordered from one wholesaler, for one job, project or Lager. */
export function PurchaseOrderCreateDialog({
  open,
  onOpenChange,
  suppliers,
  locations,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  suppliers: ReadonlyArray<{ id: string; name: string }>;
  locations: ReadonlyArray<{ id: string; name: string; isActive: boolean }>;
}) {
  const [pending, setPending] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} pending={pending}>
      <DialogContent size="2xl">
        {/* Mounted per opening, so each opening starts empty with its own operation id. */}
        <OrderForm
          suppliers={suppliers}
          locations={locations}
          onCancel={() => onOpenChange(false)}
          onPendingChange={setPending}
        />
      </DialogContent>
    </Dialog>
  );
}

type OrderForm = ReturnType<typeof useOrderForm>;

/** The order's typed state, its field errors and its submit. */
function useOrderForm(onPendingChange: (pending: boolean) => void) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const [operationId] = useState(() => crypto.randomUUID());
  const [supplierId, setSupplierId] = useState('');
  const [targetKind, setTargetKindState] = useState<PurchaseOrderTarget['kind']>('job');
  const [targetId, setTargetId] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [kommission, setKommission] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = usePendingTask();
  useReportPending(isPending, onPendingChange);
  const quantities = lines.map((line) => parseBoundedDecimalInput(line.quantity, 3));
  const errors = orderErrors({ supplierId, targetKind, targetId, lines, quantities });
  // Another kind of target starts its choice again.
  const setTargetKind = (kind: PurchaseOrderTarget['kind']) => {
    setTargetKindState(kind);
    setTargetId('');
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setAttempted(true);
    if (focusFirstInvalidField(errors)) return;
    setError(null);
    void run(async () => {
      const result = await createPurchaseOrder({
        operationId,
        supplierId,
        target: { kind: targetKind, id: targetId },
        supplierOrderNumber: orderNumber,
        kommission,
        lines: lines.map((line, index) => ({
          itemId: line.itemId,
          quantity: quantities[index] ?? 0,
          unit: line.unit,
        })),
      }).catch(() => null);
      if (!result?.success) {
        setError(result ? describeFailure(result, MESSAGES, FAILED) : FAILED);
        return;
      }
      showBanner({ variant: 'success', message: 'Die Bestellung ist angelegt.' });
      router.push(`/inventar/bestellungen/${result.orderId}`);
      return untilPageLeaves();
    });
  };
  return {
    supplierId,
    setSupplierId,
    targetKind,
    setTargetKind,
    targetId,
    setTargetId,
    orderNumber,
    setOrderNumber,
    kommission,
    setKommission,
    lines,
    setLines,
    attempted,
    errors,
    error,
    isPending,
    submit,
  };
}

/** Each field's error by its control id; a line's quantity by its article. */
function orderErrors({
  supplierId,
  targetKind,
  targetId,
  lines,
  quantities,
}: {
  supplierId: string;
  targetKind: PurchaseOrderTarget['kind'];
  targetId: string;
  lines: DraftLine[];
  quantities: Array<number | null | undefined>;
}): Record<string, string | undefined> {
  const errors: Record<string, string | undefined> = {
    'order-supplier': supplierId ? undefined : 'Wähle den Großhändler.',
    'order-target': targetId ? undefined : TARGET_REQUIRED[targetKind],
    'order-article': lines.length > 0 ? undefined : 'Füge mindestens einen Artikel hinzu.',
  };
  lines.forEach((line, index) => {
    const amount = quantities[index];
    errors[`order-quantity-${line.itemId}`] =
      !amount || amount <= 0 || amount >= 1e9
        ? 'Gib eine Menge größer als 0 mit höchstens drei Nachkommastellen ein.'
        : undefined;
  });
  return errors;
}

function OrderForm({
  suppliers,
  locations,
  onCancel,
  onPendingChange,
}: {
  suppliers: ReadonlyArray<{ id: string; name: string }>;
  locations: ReadonlyArray<{ id: string; name: string; isActive: boolean }>;
  onCancel: () => void;
  onPendingChange: (pending: boolean) => void;
}) {
  const form = useOrderForm(onPendingChange);
  return (
    <form onSubmit={form.submit} noValidate className="contents">
      <DialogHeader>
        <DialogTitle>Bestellung anlegen</DialogTitle>
        <DialogDescription>
          Halte fest, was du beim Großhändler bestellt hast. Material für einen Auftrag oder ein Projekt
          erscheint dort gleich als geplant; der Bestand ändert sich erst beim Wareneingang.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <OrderHeadFields form={form} suppliers={suppliers} locations={locations} />
        <OrderLines form={form} />
        <ErrorText>{form.error}</ErrorText>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={form.isPending}>
          Abbrechen
        </Button>
        <Button type="submit" pending={form.isPending}>
          Bestellung anlegen
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Supplier, target, the supplier's order number and the Kommission. */
function OrderHeadFields({
  form,
  suppliers,
  locations,
}: {
  form: OrderForm;
  suppliers: ReadonlyArray<{ id: string; name: string }>;
  locations: ReadonlyArray<{ id: string; name: string; isActive: boolean }>;
}) {
  const { attempted, errors, isPending } = form;
  return (
    <>
      <Field
        label="Großhändler"
        htmlFor="order-supplier"
        required
        error={attempted ? errors['order-supplier'] : undefined}
      >
        <SearchableSelect
          disabled={isPending}
          value={form.supplierId}
          onChange={form.setSupplierId}
          options={suppliers.map((supplier) => ({ value: supplier.id, label: supplier.name }))}
          placeholder="Großhändler wählen"
          searchPlaceholder="Großhändler suchen …"
          emptyMessage="Kein Großhändler gefunden. Lege ihn beim Artikel unter „Lieferanten“ an."
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
        <Field label="Bestellt für" htmlFor="order-target-kind">
          <Select
            disabled={isPending}
            value={form.targetKind}
            onValueChange={(kind) => {
              if (kind === 'job' || kind === 'project' || kind === 'location') form.setTargetKind(kind);
            }}
          >
            <SelectTrigger id="order-target-kind">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="job">{TARGET_KINDS.job}</SelectItem>
              <SelectItem value="project">{TARGET_KINDS.project}</SelectItem>
              <SelectItem value="location">{TARGET_KINDS.location}</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field
          label={TARGET_KINDS[form.targetKind]}
          htmlFor="order-target"
          required
          error={attempted ? errors['order-target'] : undefined}
        >
          <TargetPicker
            kind={form.targetKind}
            value={form.targetId}
            onChange={form.setTargetId}
            locations={locations}
            disabled={isPending}
          />
        </Field>
      </div>
      <OrderReferenceFields form={form} />
    </>
  );
}

/** The supplier's order number and the Kommission, both optional. */
function OrderReferenceFields({ form }: { form: OrderForm }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field
        label="Bestellnummer"
        htmlFor="order-number"
        description="Die Auftrags- oder Bestätigungsnummer des Großhändlers."
      >
        <Input
          id="order-number"
          disabled={form.isPending}
          value={form.orderNumber}
          onChange={(event) => form.setOrderNumber(event.target.value)}
          maxLength={100}
        />
      </Field>
      <Field label="Kommission" htmlFor="order-kommission">
        <Input
          id="order-kommission"
          disabled={form.isPending}
          value={form.kommission}
          onChange={(event) => form.setKommission(event.target.value)}
          maxLength={200}
        />
      </Field>
    </div>
  );
}

function TargetPicker({
  kind,
  value,
  onChange,
  locations,
  disabled,
}: {
  kind: PurchaseOrderTarget['kind'];
  value: string;
  onChange: (id: string) => void;
  locations: ReadonlyArray<{ id: string; name: string; isActive: boolean }>;
  disabled: boolean;
}) {
  const work = useJobEntityOptions({ kind: kind === 'project' ? 'projects' : 'jobs' }, value ? [value] : []);
  if (kind === 'location')
    return (
      <SearchableSelect
        id="order-target"
        disabled={disabled}
        value={value}
        onChange={onChange}
        options={locations
          .filter((location) => location.isActive)
          .map((location) => ({ value: location.id, label: location.name }))}
        placeholder="Lager wählen"
        searchPlaceholder="Lager suchen …"
        emptyMessage="Kein Lager gefunden"
      />
    );
  return (
    <SearchableSelect
      id="order-target"
      disabled={disabled}
      value={value}
      onChange={onChange}
      options={work.options}
      onSearchChange={work.onSearchChange}
      loading={work.loading}
      loadFailure={work.loadFailure}
      onLoadMore={work.onLoadMore}
      placeholder={kind === 'project' ? 'Projekt wählen' : 'Auftrag wählen'}
      searchPlaceholder="Nummer oder Titel …"
      emptyMessage={kind === 'project' ? 'Kein Projekt gefunden' : 'Kein Auftrag gefunden'}
    />
  );
}

function OrderLines({ form }: { form: OrderForm }) {
  const { lines, setLines, isPending: disabled, attempted, errors } = form;
  const articles = useJobEntityOptions({ kind: 'inventory-items' }, []);
  const [pickError, setPickError] = useState<string | null>(null);
  const add = (itemId: string) => {
    const option = articles.options.find((candidate) => candidate.value === itemId);
    if (!option || lines.some((line) => line.itemId === itemId)) return;
    // The order counts in the article's unit; one outside the list would be refused on saving.
    setPickError(isInventoryUnitCode(option.unit ?? '') ? null : UNIT_UNKNOWN);
    if (!isInventoryUnitCode(option.unit ?? '')) return;
    setLines((current) => [
      ...current,
      { itemId, name: option.label, unit: option.unit ?? '', quantity: '1' },
    ]);
  };
  return (
    <div className="space-y-3">
      <Field
        label="Artikel hinzufügen"
        htmlFor="order-article"
        required
        error={pickError ?? (attempted ? errors['order-article'] : undefined)}
        description={`Eigene Artikel in ihrer Lagereinheit, höchstens ${PURCHASE_ORDER_LINE_LIMIT}.`}
      >
        <SearchableSelect
          id="order-article"
          disabled={disabled || lines.length >= PURCHASE_ORDER_LINE_LIMIT}
          value=""
          onChange={add}
          options={articles.options}
          onSearchChange={articles.onSearchChange}
          loading={articles.loading}
          loadFailure={articles.loadFailure}
          onLoadMore={articles.onLoadMore}
          placeholder="Artikel suchen und hinzufügen…"
          searchPlaceholder="Name, SKU oder Barcode…"
          emptyMessage="Kein Artikel gefunden"
        />
      </Field>
      {lines.length > 0 && (
        <ul className="divide-y rounded-lg border" aria-label="Positionen">
          {lines.map((line, index) => (
            <OrderLineRow
              key={line.itemId}
              line={line}
              position={index + 1}
              disabled={disabled}
              error={attempted ? errors[`order-quantity-${line.itemId}`] : undefined}
              onQuantityChange={(quantity) =>
                setLines((current) =>
                  current.map((entry) => (entry.itemId === line.itemId ? { ...entry, quantity } : entry)),
                )
              }
              onRemove={() => setLines((current) => current.filter((entry) => entry.itemId !== line.itemId))}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function OrderLineRow({
  line,
  position,
  disabled,
  error,
  onQuantityChange,
  onRemove,
}: {
  line: DraftLine;
  position: number;
  disabled: boolean;
  error: string | undefined;
  onQuantityChange: (quantity: string) => void;
  onRemove: () => void;
}) {
  const unitLabel = getInventoryUnitLabel(line.unit);
  return (
    <li className="flex flex-wrap items-start gap-3 px-3 py-3">
      <p className="min-w-0 flex-1 basis-48 pt-2 text-sm font-medium wrap-anywhere">
        {position}. {line.name}
      </p>
      <Field
        label={`Menge von ${line.name} in ${unitLabel}`}
        htmlFor={`order-quantity-${line.itemId}`}
        error={error}
        className="w-40"
        hideLabel
      >
        <div className="flex items-center gap-2">
          <Input
            id={`order-quantity-${line.itemId}`}
            inputMode="decimal"
            disabled={disabled}
            value={line.quantity}
            onChange={(event) => onQuantityChange(event.target.value)}
          />
          <span className="shrink-0 text-sm text-muted-foreground">{unitLabel}</span>
        </div>
      </Field>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        disabled={disabled}
        aria-label={`${line.name} entfernen`}
        onClick={onRemove}
      >
        <Trash2 className="size-4" />
      </Button>
    </li>
  );
}
