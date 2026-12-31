import { SquarePen, Truck } from 'lucide-react';
import { useReducer, useState } from 'react';
import type { RecordAction } from '@/components/shared/record-actions';
import type { RecordStep } from '@/components/shared/record-groups';
import { invoiceReadingTexts } from '@/lib/incoming-invoices/finding-text';
import type { IncomingSnapshot } from '@/lib/incoming-invoices/record-read';
import type { InvoiceRecord } from '@/lib/incoming-invoices/record-schema';
import { InvoiceValuesForm } from './values-form';

function invoiceReviewStep(
  record: InvoiceRecord,
  editing: boolean,
  correct: Extract<RecordAction, { onClick: () => void }>,
  assign: () => void,
): RecordStep | null {
  const { values, approval_refusal } = record;
  if (!values)
    return {
      title: 'Werte eintragen',
      detail: !record.duplicates.length && invoiceReadingTexts(record.reading, null).join(' '),
    };
  if (editing) return null;
  if (!values.supplier_id)
    return {
      title: 'Lieferant zuordnen',
      detail:
        values.seller_name &&
        'Auf der Rechnung steht ' + values.seller_name + '. Danach kannst du sie freigeben.',
      action: {
        ...correct,
        id: 'assign',
        label: 'Lieferant zuordnen',
        icon: Truck,
        onClick: assign,
        focusKey: 'invoice-supplier',
      },
    };
  if (approval_refusal === 'amounts_do_not_add_up')
    return {
      title: 'Beträge passen nicht zusammen',
      detail: 'Vergleiche die Werte mit dem Original. Stimmen sie, liegt der Fehler beim Lieferanten.',
      action: correct,
    };
  return null;
}

export function useInvoiceReview(shown: IncomingSnapshot, organizationId: string, locked: boolean) {
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<{ snapshot: IncomingSnapshot; assign: boolean } | null>(null);
  const { record } = shown;
  const allowed = record.state === 'to_check' || record.state === 'disputed';
  const [generation, reset] = useReducer((n: number) => n + 1, 0);
  const scan = open && !open.snapshot.record.values;
  if (!open && allowed && !record.values) setOpen({ snapshot: shown, assign: false });
  if (open && !busy && (!allowed || (scan && open.snapshot.record.version !== record.version))) setOpen(null);
  function close() {
    setBusy(false);
    setOpen(null);
    reset();
  }
  const correct = {
    id: 'correct',
    label: 'Werte korrigieren',
    icon: SquarePen,
    disabled: locked,
    onClick: () => setOpen({ snapshot: shown, assign: false }),
  };
  const editing = !!open && !open.assign;
  const step = allowed
    ? invoiceReviewStep(record, editing, correct, () => setOpen({ snapshot: shown, assign: true }))
    : null;
  const props = { organizationId, setBusy, close, shownVersion: record.version };
  const editor = open && <InvoiceValuesForm key={generation} {...open} {...props} />;
  return {
    busy,
    step,
    action: allowed && !open && record.values && step?.action !== correct ? correct : null,
    form: editing && editor,
    assignment: open?.assign && editor,
  };
}
