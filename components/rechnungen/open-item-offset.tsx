'use client';

import { describeFailure } from '@werkflow/copy/action-messages';
import { DialogLayout } from '@/components/shared/dialog-layout';
import type { EmbeddedFormState } from '@/components/shared/form-layout';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { RadioGroup } from '@/components/ui/radio-group';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Skeleton } from '@/components/ui/skeleton';
import { useClientRead } from '@/hooks/use-client-read';
import { useFormDraft } from '@/hooks/use-form-draft';
import { formatEuroCents } from '@/lib/document-rendering/format';
import { listSetOffInvoices, setOffCredit, type SetOffInvoice } from '@/lib/invoices/open-item-actions';
import { AMOUNT_KIND } from '@/lib/ui/amount-input';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { formatGermanDate } from '@/lib/utils';
import {
  amountError,
  amountOf,
  amountText,
  documentLabel,
  failures,
  usePaymentSave,
  type PaymentProps,
} from './open-item-payment';

function optionOf(row: SetOffInvoice) {
  const day = row.due_date ? ', fällig ' + formatGermanDate(row.due_date) : '';
  return {
    value: row.supplier_invoice_id,
    label: `${row.invoice_number ?? 'Ohne Nummer'}: ${formatEuroCents(row.open_cents)} offen${day}`,
  };
}

function useOffsetForm({ item, onClose }: PaymentProps): EmbeddedFormState {
  const { draft, edit } = useFormDraft(() => ({ invoiceId: '', amount: '' }));
  const { save, attemptKey, attempted, attempt, error, pending } = usePaymentSave(onClose);
  const { data, failure } = useClientRead({
    deps: [item.id],
    read: () => listSetOffInvoices(item.id),
    failureMessage: (code) =>
      describeFailure(code, failures, 'Die offenen Rechnungen konnten nicht geladen werden.'),
  });
  if (failure) return { kind: 'failed', message: failure.message, retry: failure.retry };
  const invoice =
    data?.invoices.find((row) => row.supplier_invoice_id === draft.invoiceId) ?? data?.invoices[0];
  if (!data || !invoice) return loadingForm();
  const options = data.invoices.map(optionOf);
  const maximum = Math.min(item.creditCents, invoice.open_cents);
  const text = draft.invoiceId ? draft.amount : amountText(maximum);
  const amount = amountOf(text);
  const problem = !amount ? amountError : amount > maximum ? failures.set_off_exceeds_open : undefined;
  const hint =
    amount && !problem
      ? `Danach sind noch ${formatEuroCents(invoice.open_cents - amount)} auf der Rechnung offen.`
      : undefined;
  const picker = {
    value: invoice.supplier_invoice_id,
    options,
    disabled: pending,
    onChange: (invoiceId: string) => {
      const next = data.invoices.find((row) => row.supplier_invoice_id === invoiceId);
      if (next) edit({ invoiceId, amount: amountText(Math.min(item.creditCents, next.open_cents)) });
    },
  };
  return {
    kind: 'ready',
    error,
    submit: { label: 'Verrechnen', pending, pendingLabel: 'Wird verrechnet…' },
    onSubmit: () => {
      attempt(true);
      if (focusFirstInvalidField({ amount: problem }) || !amount) return;
      save(
        () =>
          setOffCredit({
            attemptKey,
            creditNoteId: item.id,
            invoiceId: invoice.supplier_invoice_id,
            amountCents: amount,
          }),
        'Die Gutschrift ist verrechnet.',
      );
    },
    sections: [
      {
        fields: (
          <>
            <Field label="Rechnung" required htmlFor="invoice">
              {options.length > 5 ? (
                <SearchableSelect {...picker} id="invoice" ariaLabel="Rechnung" />
              ) : (
                <RadioGroup {...picker} />
              )}
            </Field>
            <Field label="Betrag" required htmlFor="amount" error={attempted && problem} description={hint}>
              <Input
                kind={AMOUNT_KIND}
                value={text}
                disabled={pending}
                onChange={(event) =>
                  edit({ invoiceId: invoice.supplier_invoice_id, amount: event.target.value })
                }
              />
            </Field>
          </>
        ),
      },
    ],
  };
}

export function OffsetDialog(props: PaymentProps & { onRefund: () => void }) {
  const form = useOffsetForm(props);
  const credit = formatEuroCents(props.item.creditCents);
  return (
    <DialogLayout
      open
      onOpenChange={(open) => !open && props.onClose()}
      title="Gutschrift verrechnen"
      description={`${documentLabel(props.item)}, ${credit} Guthaben. Auf der Rechnung ist danach weniger offen, Geld fließt dabei nicht.`}
      state={{
        kind: 'form',
        form,
        secondaryAction: { label: 'Erstattung erfassen', onClick: props.onRefund },
      }}
    />
  );
}

function loadingForm(): EmbeddedFormState {
  return {
    kind: 'loading',
    submit: { label: 'Verrechnen' },
    sections: [
      {
        fields: (
          <>
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </>
        ),
      },
    ],
  };
}
