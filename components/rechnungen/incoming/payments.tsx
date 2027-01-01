import { Suspense, use, useState } from 'react';
import { TextLink } from '@/components/ui/text-link';
import { useGroupRead } from '@/hooks/use-group-read';
import { incomingRecordHref } from '@/lib/incoming-invoices/list';
import type { SupplierPayments } from '@/lib/incoming-invoices/payment-read';
import type { InvoiceRecord } from '@/lib/incoming-invoices/record-schema';
import { setOffReversal } from '@/lib/incoming-invoices/reversal-copy';
import { PaymentHistory } from '../invoice-payments';
import { PaymentSectionSkeleton } from '../invoices-skeleton';
import { useOpenItemDialog } from '../open-item-offset';
import { ReversePaymentDialog } from '../reverse-payment-dialog';
import { SupplierPaymentStep } from './payment-step';
import { ReversalRow, type EntryMenu } from './reversal-row';
import { useSettledRead } from './use-settled-read';

type Reversal = {
  entry: SupplierPayments['entries'][number];
  balance: SupplierPayments;
  invoice: { id: string; invoiceNumber: string | null };
};
type Props = {
  record: InvoiceRecord;
  read: Promise<SupplierPayments | null> | null;
  reverse: ((undo: Reversal) => void) | null;
  menu: EntryMenu;
};

function offsetRows(balance: SupplierPayments | null, documentNumber: string | null, menu: EntryMenu) {
  if (!balance) return [];
  const entries = balance.offsets;
  const reversals = new Map(entries.map((row) => [row.reverses_id, row]));
  return entries
    .filter((row) => !row.reverses_id)
    .map((row) => {
      const kind = row.other_document_kind === 'credit_note' ? 'Gutschrift' : 'Rechnung';
      return (
        <ReversalRow
          key={row.id}
          title={
            <TextLink href={incomingRecordHref(row.other_document_id)}>
              Verrechnet mit {kind}{' '}
              <span className="inline-block underline underline-offset-2">
                {row.other_document_number ?? 'ohne Nummer'}
              </span>
            </TextLink>
          }
          cents={row.amount_cents}
          entry={row}
          reversal={reversals.get(row.id)}
          menu={menu}
          target={() => setOffReversal(row, documentNumber, balance.owedCents)}
        />
      );
    });
}

function SupplierEntries({ record, read, reverse, menu }: Props) {
  const data = read ? use(read) : null;
  const { shown, stale } = useGroupRead(data, record.id);
  const invoice = { id: record.id, invoiceNumber: record.values?.invoice_number ?? null };
  return (
    <PaymentHistory
      shown={shown}
      stale={stale}
      creditNote={record.values?.kind === 'credit_note'}
      offsets={offsetRows(shown, invoice.invoiceNumber, data && menu)}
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
  const settled = useSettledRead(source);
  const balance = settled.answer;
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
    settled,
    step: (enabled: boolean) =>
      read && <SupplierPaymentStep record={record} read={read} open={enabled ? payment.open : null} />,
    groups: (enabled: boolean, menu: EntryMenu) =>
      record.state === 'approved'
        ? [
            {
              id: 'zahlungen',
              region: (
                <Suspense fallback={<PaymentSectionSkeleton />}>
                  <SupplierEntries
                    record={record}
                    read={read}
                    reverse={enabled ? setUndo : null}
                    menu={menu}
                  />
                </Suspense>
              ),
            },
          ]
        : [],
  };
}
