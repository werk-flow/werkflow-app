import { Suspense, use, useEffect, useState } from 'react';
import { TextLink } from '@/components/ui/text-link';
import { useGroupRead } from '@/hooks/use-group-read';
import { formatScreenEuroCents as money } from '@/lib/document-rendering/format';
import { incomingRecordHref } from '@/lib/incoming-invoices/list';
import type { SupplierPayments } from '@/lib/incoming-invoices/payment-read';
import type { InvoiceRecord } from '@/lib/incoming-invoices/record-schema';
import { formatBerlin } from '@/lib/utils';
import { PaymentHistory } from '../invoice-payments';
import { PaymentRow } from '../invoice-payment-row';
import { PaymentSectionSkeleton } from '../invoices-skeleton';
import { useOpenItemDialog } from '../open-item-offset';
import { ReversePaymentDialog } from '../reverse-payment-dialog';
import { SupplierPaymentStep } from './payment-step';

type Reversal = {
  entry: SupplierPayments['entries'][number];
  balance: SupplierPayments;
  invoice: { id: string; invoiceNumber: string | null };
};
type Props = {
  record: InvoiceRecord;
  read: Promise<SupplierPayments | null> | null;
  reverse: ((undo: Reversal) => void) | null;
};

function offsetRows(entries: SupplierPayments['offsets']) {
  const reversals = new Map(entries.map((row) => [row.reverses_id, row]));
  return entries
    .filter((row) => !row.reverses_id)
    .map((row) => {
      const undo = reversals.get(row.id);
      const kind = row.other_document_kind === 'credit_note' ? 'Gutschrift' : 'Rechnung';
      return (
        <PaymentRow
          key={row.id}
          title={
            <TextLink href={incomingRecordHref(row.other_document_id)}>
              Verrechnet mit {kind}{' '}
              <span className="inline-block underline underline-offset-2">
                {row.other_document_number ?? 'ohne Nummer'}
              </span>
            </TextLink>
          }
          amount={
            <span className={undo ? 'text-muted-foreground' : 'font-semibold'}>
              {money(row.amount_cents)}
            </span>
          }
          menu={null}
          meta={
            <div className="wrap-anywhere">
              {formatBerlin(row.recorded_at, 'date')}
              {row.recorded_by_name && ' · erfasst von ' + row.recorded_by_name}
              {undo && (
                <p>
                  Zurückgenommen am {formatBerlin(undo.recorded_at, 'date')}
                  {undo.recorded_by_name && ' von ' + undo.recorded_by_name}: {undo.reason}
                </p>
              )}
            </div>
          }
        />
      );
    });
}

function SupplierEntries({ record, read, reverse }: Props) {
  const data = read ? use(read) : null;
  const { shown, stale } = useGroupRead(data, record.id);
  const invoice = { id: record.id, invoiceNumber: record.values?.invoice_number ?? null };
  return (
    <PaymentHistory
      shown={shown}
      stale={stale}
      creditNote={record.values?.kind === 'credit_note'}
      offsets={offsetRows(shown?.offsets ?? [])}
      select={data && reverse ? (entry) => reverse({ entry, balance: data, invoice }) : null}
    />
  );
}

type SavedEntry = { id: string; reversed?: true };
function includesEntry(balance: SupplierPayments, entry: SavedEntry) {
  return (
    balance.entries.some((row) => row.id === entry.id && (!entry.reversed || row.reversal)) ||
    balance.offsets.some((row) => row.id === entry.id)
  );
}

export function useSupplierPayments(record: InvoiceRecord, source: Props['read']) {
  // Money changes the history without changing the invoice version. Only a read containing the
  // committed entry can release the page lock, even if another refresh arrives first.
  const [saved, setSaved] = useState<SavedEntry | null>(null);
  const [settled, setSettled] = useState<{ source: Props['read']; balance: SupplierPayments | null } | null>(
    null,
  );
  useEffect(() => {
    let current = true;
    void source?.then((balance) => {
      if (current) setSettled({ source, balance });
    });
    return () => {
      current = false;
    };
  }, [source]);
  const balance = settled?.source === source ? settled.balance : null;
  if (saved && balance && includesEntry(balance, saved)) setSaved(null);
  const waiting = !!saved && !!source;
  const read = waiting && balance ? null : source;
  const payment = useOpenItemDialog((id) => setSaved({ id }));
  const [undo, setUndo] = useState<Reversal | null>(null);
  const dialog = undo ? (
    <ReversePaymentDialog
      supplier
      {...undo}
      onClose={(id) => {
        if (id) setSaved({ id, reversed: true });
        setUndo(null);
      }}
    />
  ) : (
    payment.dialog
  );
  return {
    dialog,
    locked: !!dialog || waiting,
    canReopen: record.state !== 'approved' || balance?.setOffCents === 0,
    step: (enabled: boolean) =>
      read && <SupplierPaymentStep record={record} read={read} open={enabled ? payment.open : null} />,
    groups: (enabled: boolean) =>
      record.state === 'approved'
        ? [
            {
              id: 'zahlungen',
              region: (
                <Suspense fallback={<PaymentSectionSkeleton />}>
                  <SupplierEntries record={record} read={read} reverse={enabled ? setUndo : null} />
                </Suspense>
              ),
            },
          ]
        : [],
  };
}
