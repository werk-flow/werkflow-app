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
              Verrechnet mit {kind} {row.other_document_number ?? 'ohne Nummer'}
            </TextLink>
          }
          amount={
            <span className={undo ? 'text-muted-foreground' : 'font-semibold'}>
              {money(row.amount_cents)}
            </span>
          }
          menu={null}
          meta={
            <>
              {formatBerlin(row.recorded_at, 'date')}
              {row.recorded_by_name && ' · erfasst von ' + row.recorded_by_name}
              {undo && (
                <p>
                  Zurückgenommen am {formatBerlin(undo.recorded_at, 'date')}
                  {undo.recorded_by_name && ' von ' + undo.recorded_by_name}: {undo.reason}
                </p>
              )}
            </>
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
      offsets={offsetRows(shown?.offsets ?? [])}
      select={data && reverse ? (entry) => reverse({ entry, balance: data, invoice }) : null}
    />
  );
}

export function useSupplierPayments(record: InvoiceRecord, read: Props['read']) {
  // The page menu is outside the payment section's Suspense boundary.
  const [clearVersion, setClearVersion] = useState<number | null>(null);
  useEffect(() => {
    let current = true;
    void read?.then((balance) => {
      if (current) setClearVersion(balance?.setOffCents === 0 ? record.version : null);
    });
    return () => {
      current = false;
    };
  }, [read, record.version]);
  const payment = useOpenItemDialog();
  const [undo, setUndo] = useState<Reversal | null>(null);
  const dialog = undo ? (
    <ReversePaymentDialog supplier {...undo} onClose={() => setUndo(null)} />
  ) : (
    payment.dialog
  );
  return {
    dialog,
    canReopen: record.state !== 'approved' || (!!read && clearVersion === record.version),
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
