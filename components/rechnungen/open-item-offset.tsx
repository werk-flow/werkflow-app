'use client';

import { describeFailure } from '@werkflow/copy/action-messages';
import { DialogLayout } from '@/components/shared/dialog-layout';
import type { EmbeddedFormState } from '@/components/shared/form-layout';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { RadioGroup } from '@/components/ui/radio-group';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Skeleton } from '@/components/ui/skeleton';
import { useRef, useState } from 'react';
import { useFocusAfterRetry } from '@/components/service/maintenance-dialog-focus';
import { useFormDraft } from '@/hooks/use-form-draft';
import type { OpenItem } from '@/lib/invoices/open-items';
import {
  formatGroupedEuroAmount as amountText,
  formatScreenEuroCents,
} from '@/lib/document-rendering/format';
import { listSetOffInvoices, setOffCredit, type SetOffAmounts } from '@/lib/invoices/open-item-actions';
import { AMOUNT_KIND } from '@/lib/ui/amount-input';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { formatGermanDate } from '@/lib/utils';
import {
  amountError,
  parsePaymentAmount as amountOf,
  PaymentDialog,
  documentLabel,
  failures,
  usePaymentSave,
  type PaymentProps,
} from './open-item-payment';

import type { SetOffInvoice } from '@/lib/incoming-invoices/payment-read';

type Choices = Awaited<ReturnType<typeof listSetOffInvoices>>;
type Opened = { item: OpenItem; choices: Choices | null | undefined; openingKey: string };
export function useOpenItemDialog(saved?: (entryId: string) => void) {
  const [opened, setOpened] = useState<Opened | null>(null);
  const onClose = (entryId?: string) => {
    if (entryId) saved?.(entryId);
    setOpened(null);
  };
  function open(
    item: OpenItem,
    offset = item.setOffInvoiceCount > 0,
    openingKey: string = crypto.randomUUID(),
  ) {
    const snapshot: Opened = { item, openingKey, choices: offset ? null : undefined };
    setOpened(snapshot);
    if (!offset) return;
    const show = (choices: Choices) =>
      setOpened((current) => (current === snapshot ? { ...snapshot, choices } : current));
    void listSetOffInvoices(item.id).then(show, () => show({ success: false, error: 'load_failed' }));
  }
  // A refusal brings the amounts of now. The list and the refund show them too, so they replace the opened ones.
  const showAmounts = (invoiceId: string, { creditCents, openCents }: SetOffAmounts) =>
    setOpened((current) => {
      if (!current?.choices?.success) return current;
      const invoices = current.choices.invoices.map((row) =>
        row.supplier_invoice_id === invoiceId ? { ...row, open_cents: openCents } : row,
      );
      return {
        ...current,
        item: { ...current.item, creditCents },
        choices: { ...current.choices, invoices },
      };
    });
  return {
    open,
    dialog:
      opened &&
      (opened.choices === undefined ? (
        <PaymentDialog item={opened.item} openingKey={opened.openingKey} onClose={onClose} />
      ) : (
        <OffsetDialog
          item={opened.item}
          choices={opened.choices}
          openingKey={opened.openingKey}
          retry={() => open(opened.item, true, opened.openingKey)}
          onClose={onClose}
          onRefund={() => open(opened.item, false, opened.openingKey)}
          onChanged={showAmounts}
        />
      )),
  };
}
type OffsetProps = PaymentProps & {
  choices: Choices | null;
  retry: () => void;
  onRefund: () => void;
  onChanged: (invoiceId: string, amounts: SetOffAmounts) => void;
};

function offsetOption(row: SetOffInvoice) {
  const day = row.due_date ? ', fällig ' + formatGermanDate(row.due_date) : '';
  return {
    value: row.supplier_invoice_id,
    label: `${row.invoice_number ?? 'Ohne Nummer'}: ${formatScreenEuroCents(row.open_cents)} offen${day}`,
  };
}

function offsetHint(amount: number | null | undefined, open: number, problem?: string) {
  if (amount && !problem)
    return `Danach sind noch ${formatScreenEuroCents(open - amount)} auf der Rechnung offen.`;
}

const offsetFailures = {
  ...failures,
  open_amount_changed:
    'Das Guthaben oder der offene Rechnungsbetrag hat sich geändert. Prüfe vor dem erneuten Speichern, ob die Verrechnung schon erfasst ist und dein Betrag noch stimmt.',
  set_off_exceeds_open: failures.set_off_exceeds_open + ' Öffne den Posten erneut und prüfe den Betrag.',
};

// With nothing left on one side no amount can count, so the button waits for another invoice.
function nothingLeft(creditCents: number, invoice: SetOffInvoice, invoices: SetOffInvoice[]) {
  if (!creditCents) return 'Das Guthaben ist aufgebraucht. Du kannst diese Gutschrift nicht mehr verrechnen.';
  if (invoice.open_cents) return undefined;
  const another = invoices.some((row) => row.open_cents > 0);
  return 'Auf dieser Rechnung ist nichts mehr offen.' + (another ? ' Wähle eine andere Rechnung.' : '');
}

function offsetSubmit(pending: boolean, blockedReason: string | undefined) {
  return {
    label: 'Verrechnen',
    pending,
    pendingLabel: 'Wird verrechnet…',
    ...(blockedReason && { blockedReason }),
  };
}

function InvoiceField(picker: {
  value: string;
  options: ReturnType<typeof offsetOption>[];
  disabled: boolean;
  onChange: (invoiceId: string) => void;
}) {
  return (
    <Field density="form" label="Rechnung" required htmlFor="invoice">
      {picker.options.length > 5 ? (
        <SearchableSelect {...picker} id="invoice" ariaLabel="Rechnung" />
      ) : (
        <RadioGroup {...picker} />
      )}
    </Field>
  );
}

function useOffsetForm(props: OffsetProps): EmbeddedFormState {
  const { item, onClose, openingKey, choices: data, retry, onChanged } = props;
  const { draft, edit } = useFormDraft(() => ({ invoiceId: '', amount: '' }));
  const [attempted, attempt] = useState(false);
  const { save, attemptKey, error, pending } = usePaymentSave(onClose, offsetFailures, openingKey);
  if (data && !data.success)
    return {
      kind: 'failed',
      message: describeFailure(data.error, failures, 'Die offenen Rechnungen konnten nicht geladen werden.'),
      retry,
    };
  const invoice =
    data?.invoices.find((row) => row.supplier_invoice_id === draft.invoiceId) ?? data?.invoices[0];
  if (!data || !invoice) return offsetLoadingForm();
  const options = data.invoices.map(offsetOption);
  const maximum = Math.min(item.creditCents, invoice.open_cents);
  const text = draft.invoiceId ? draft.amount : amountText(maximum);
  const amount = amountOf(text);
  const problem = !amount ? amountError : amount > maximum ? failures.set_off_exceeds_open : undefined;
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
    submit: offsetSubmit(pending, nothingLeft(item.creditCents, invoice, data.invoices)),
    onSubmit: () => {
      attempt(true);
      if (focusFirstInvalidField({ amount: problem }) || !amount) return;
      const payload = {
        creditNoteId: item.id,
        invoiceId: invoice.supplier_invoice_id,
        amountCents: amount,
        expectedCreditCents: item.creditCents,
        expectedOpenCents: invoice.open_cents,
      };
      save(async () => {
        const result = await setOffCredit({ ...payload, attemptKey });
        if ('amounts' in result) {
          // An untouched proposal follows the amounts, so what was sent becomes the entry first.
          edit({ invoiceId: payload.invoiceId, amount: text });
          onChanged(payload.invoiceId, result.amounts);
        }
        return result;
      }, 'Die Gutschrift ist verrechnet.');
    },
    sections: [
      {
        fields: (
          <>
            <InvoiceField {...picker} />
            <Field
              density="form"
              label="Betrag"
              required
              htmlFor="amount"
              error={attempted && maximum > 0 && problem}
              description={offsetHint(amount, invoice.open_cents, problem)}
            >
              <Input
                kind={AMOUNT_KIND}
                value={text}
                disabled={pending}
                onBlur={() => attempt(true)}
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

function OffsetDialog(props: OffsetProps) {
  const form = useOffsetForm(props);
  const description = useRef<HTMLSpanElement>(null);
  useFocusAfterRetry(props.choices === null, () => {
    const dialog = description.current?.closest('[role="dialog"]');
    if (!dialog || dialog !== document.activeElement) return null;
    return dialog.querySelector<HTMLElement>('#invoice, [data-slot="section-error"] button');
  });
  const credit = formatScreenEuroCents(props.item.creditCents);
  return (
    <DialogLayout
      open
      onOpenChange={(open) => !open && props.onClose()}
      showDescriptionOnPhone
      title="Gutschrift verrechnen"
      description={
        <span
          ref={description}
        >{`${documentLabel(props.item)}, ${credit} Guthaben. Auf der Rechnung ist danach weniger offen, Geld fließt dabei nicht.`}</span>
      }
      state={{
        kind: 'form',
        form,
        // A used up credit leaves nothing to pay back.
        ...(props.item.creditCents > 0 && {
          secondaryAction: { label: 'Erstattung erfassen', onClick: props.onRefund },
        }),
      }}
    />
  );
}

function offsetLoadingForm(): EmbeddedFormState {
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
