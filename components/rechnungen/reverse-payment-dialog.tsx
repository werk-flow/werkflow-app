'use client';

import { useState } from 'react';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { useKeptRecordGuard } from '@/components/shared/kept-record';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { formatScreenEuroCents as money } from '@/lib/document-rendering/format';
import type { InvoicePayments } from '@/lib/invoices/invoice-payment-history';
import { reverseInvoicePayment } from '@/lib/invoices/reverse-payment-action';

import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { formatGermanDate, parseIsoLocalDate, toLocalDateString } from '@/lib/utils';
import { usePaymentSave } from './open-item-payment';

export const entryTitles = {
  payment: 'Zahlung',
  refund: 'Erstattung',
  reduction: 'Nachlass',
  skonto: 'Skonto',
};
const articles = {
  payment: 'Die Zahlung',
  refund: 'Die Erstattung',
  reduction: 'Der Nachlass',
  skonto: 'Das Skonto',
};
const failures = {
  payment_not_reversible: 'Diese Zahlung ist schon zurückgenommen.',
  invoice_not_found: 'Dieser Eintrag ist nicht verfügbar.',
  invalid_input: 'Prüfe den Grund und das Datum.',
};

type Entry = InvoicePayments['entries'][number];
type Props = {
  invoice: { id: string; invoiceNumber: string | null };
  supplier?: boolean;
  entry: Entry;
  balance: InvoicePayments;
  onClose: (entryId?: string) => void;
};
const amountAndDay = (entry: Entry) => money(entry.amountCents) + ' vom ' + formatGermanDate(entry.day);

function outcome(entry: Entry, balance: InvoicePayments, supplier?: boolean) {
  if (supplier && entry.kind === 'refund') return 'Die Erstattung zählt danach nicht mehr als eingegangen.';
  if (entry.kind === 'refund') return 'Die Erstattung zählt danach nicht mehr als ausgezahlt.';
  if (entry.kind !== 'payment') return 'Der Abzug entfällt.';
  if (balance.creditCents > 0) return 'Die Zahlung zählt danach nicht mehr zum Guthaben.';
  if (balance.owedCents <= 0) return 'Die Zahlung zählt danach nicht mehr als eingegangen.';
  return 'Danach ist der Betrag wieder offen.';
}
function explanation({ invoice, entry, balance, supplier }: Props) {
  const remaining = balance.entries.filter(
    (other) =>
      other.id !== entry.id && !other.reversal && (other.kind === 'skonto' || other.kind === 'reduction'),
  );
  return [
    amountAndDay(entry) + ' auf ' + (invoice.invoiceNumber ?? 'Ohne Nummer') + '.',
    outcome(entry, balance, supplier),
    articles[entry.kind] + ' bleibt mit deinem Grund in der Liste stehen.',
    ...remaining.map((other) => articles[other.kind] + ' über ' + amountAndDay(other) + ' bleibt bestehen.'),
    remaining.length > 1
      ? 'Du kannst die Abzüge einzeln in derselben Liste zurücknehmen.'
      : remaining.length
        ? 'Du kannst den Abzug in derselben Liste zurücknehmen.'
        : '',
  ].join(' ');
}

export function ReversePaymentDialog(props: Props) {
  const { invoice, entry, onClose } = props;
  const [reason, setReason] = useState('');
  const [day, setDay] = useState(getBusinessTodayIso);
  const [attempted, attempt] = useState(false);
  const { save, attemptKey, error, pending } = usePaymentSave(onClose, failures);
  const errors = {
    reason: reason.trim() ? undefined : 'Gib einen Grund an.',
    day: day ? undefined : 'Gib das Datum an.',
  };
  function submit() {
    attempt(true);
    if (focusFirstInvalidField(errors)) return;
    const side = props.supplier ? { side: 'supplier' as const } : {};
    const payload = { invoiceId: invoice.id, paymentId: entry.id, reason, day, ...side };
    save(
      () => reverseInvoicePayment({ ...payload, attemptKey }),
      articles[entry.kind] + ' ist zurückgenommen.',
    );
  }
  const guard = useKeptRecordGuard(submit);
  const title = entryTitles[entry.kind] + ' zurücknehmen';
  return (
    <DialogLayout
      open
      onOpenChange={(open) => !open && onClose()}
      title={title}
      description={explanation(props)}
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: guard.onWrite,
          submit: { label: 'Zurücknehmen', pending, pendingLabel: 'Wird zurückgenommen…' },
          feedback: guard.feedback,
          error,
          sections: [
            {
              fields: (
                <>
                  <Field
                    density="form"
                    label="Grund"
                    required
                    htmlFor="reason"
                    error={attempted && errors.reason}
                  >
                    <Textarea
                      value={reason}
                      disabled={pending}
                      onChange={(event) => setReason(event.target.value)}
                    />
                  </Field>
                  <Field
                    density="form"
                    label="Zurückgenommen am"
                    required
                    htmlFor="day"
                    error={attempted && errors.day}
                  >
                    <DatePicker
                      id="day"
                      ariaLabel="Zurückgenommen am"
                      value={parseIsoLocalDate(day)}
                      disabled={pending}
                      onChange={(value) => setDay(value ? toLocalDateString(value) : '')}
                    />
                  </Field>
                </>
              ),
            },
          ],
        },
      }}
    />
  );
}
