import { Suspense, use } from 'react';
import { Euro, Link2 } from 'lucide-react';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { RecordNextStep } from '@/components/shared/record-groups';
import { formatScreenEuroCents as money } from '@/lib/document-rendering/format';
import type { InvoiceRecord } from '@/lib/incoming-invoices/record-schema';
import type { SupplierPayments } from '@/lib/incoming-invoices/payment-read';
import type { SupplierOpenItem } from '@/lib/invoices/open-items';
import { formatGermanDate } from '@/lib/utils';
import { paymentTitle } from '../open-item-payment';
import type { useOpenItemDialog } from '../open-item-offset';

type Props = {
  record: InvoiceRecord;
  read: Promise<SupplierPayments | null>;
  open: ReturnType<typeof useOpenItemDialog>['open'] | null;
};

function supplierDeadline(item: SupplierOpenItem) {
  const { dueDate, agreedSkonto, setOffInvoiceCount: count } = item;
  if (count === 1) return 'Bei diesem Lieferanten ist 1 Rechnung offen.';
  if (count) return 'Bei diesem Lieferanten sind ' + count + ' Rechnungen offen.';
  if (item.creditCents || item.owedCents <= 0) return null;
  const due = dueDate && formatGermanDate(dueDate);
  if (agreedSkonto && agreedSkonto.until >= getBusinessTodayIso())
    return (
      'Skonto bis ' + formatGermanDate(agreedSkonto.until) + (due ? ', sonst fällig am ' + due + '.' : '.')
    );
  return due && 'Fällig am ' + due + '.';
}

function SupplierBalance({ record, read, open }: Props) {
  const data = use(read);
  const values = record.values;
  if (!data || !values || (!data.openCents && !data.creditCents)) return null;
  const item: SupplierOpenItem = {
    ...data,
    id: record.id,
    status: 'approved',
    kind: values.kind,
    number: values.invoice_number,
    supplierName: values.supplier_name,
    phone: null,
    deadline: data.dueDate,
    expectedCreditCents: 0,
  };
  const action = {
    id: 'payment',
    focusKey: 'supplier-payment',
    label: paymentTitle(item),
    icon: Euro,
    disabled: !open,
    onClick: () => open?.(item, false),
  };
  const offset = {
    id: 'offset',
    focusKey: 'supplier-offset',
    label: 'Verrechnen',
    icon: Link2,
    disabled: !open,
    onClick: () => open?.(item),
  };
  return (
    <RecordNextStep
      step={{
        title: item.creditCents
          ? money(item.creditCents) + ' Guthaben'
          : 'Noch ' + money(item.openCents) + ' offen',
        detail: supplierDeadline(item),
        action: item.setOffInvoiceCount ? offset : action,
        secondary: item.setOffInvoiceCount ? [action] : [],
      }}
    />
  );
}

export function SupplierPaymentStep(props: Props) {
  const loading = (
    <RecordNextStep
      step={{ kind: 'loading', action: { label: 'Zahlung erfassen', icon: Euro }, detail: true }}
    />
  );
  return (
    <Suspense fallback={loading}>
      <SupplierBalance {...props} />
    </Suspense>
  );
}
