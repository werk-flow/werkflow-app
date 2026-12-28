import { SquarePen, Truck } from 'lucide-react';
import { useState, type ReactElement, type ReactNode } from 'react';
import type { RecordAction } from '@/components/shared/record-actions';
import { RecordNextStep, type RecordStep } from '@/components/shared/record-groups';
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
      action: { ...correct, id: 'assign', label: 'Lieferant zuordnen', icon: Truck, onClick: assign },
    };
  if (approval_refusal === 'amounts_do_not_add_up')
    return {
      title: 'Beträge passen nicht zusammen',
      detail: 'Vergleiche die Werte mit dem Original. Stimmen sie, liegt der Fehler beim Lieferanten.',
      action: correct,
    };
  return null;
}

export function useInvoiceReview(
  shown: IncomingSnapshot | 'missing' | null,
  organizationId: string,
  stale: boolean,
): { form?: ReactNode; dialog?: ReactNode; action?: RecordAction; next?: { region: ReactElement } } {
  const [open, setOpen] = useState<{ snapshot: IncomingSnapshot; assign: boolean } | null>(null);
  if (!shown || shown === 'missing') return {};
  const { record } = shown;
  const allowed = record.state === 'to_check' || record.state === 'disputed';
  if (!open && allowed && !record.values) setOpen({ snapshot: shown, assign: false });
  const correct = {
    id: 'correct',
    label: 'Werte korrigieren',
    icon: SquarePen,
    disabled: stale,
    onClick: () => setOpen({ snapshot: shown, assign: false }),
  };
  const editing = !!open && !open.assign;
  const step = allowed
    ? invoiceReviewStep(record, editing, correct, () => setOpen({ snapshot: shown, assign: true }))
    : null;
  const close = () => setOpen(null);
  const editor = open && (
    <InvoiceValuesForm {...open} {...{ organizationId, close }} shownVersion={record.version} />
  );
  return {
    ...(step && { next: { region: <RecordNextStep step={step} /> } }),
    ...(allowed &&
      !editing &&
      record.values &&
      record.approval_refusal !== 'amounts_do_not_add_up' && { action: correct }),
    form: editing && editor,
    dialog: open?.assign && editor,
  };
}
