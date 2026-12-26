'use client';

import { useState } from 'react';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { describeFailure } from '@werkflow/copy/action-messages';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { useBanner } from '@/components/ui/banner';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { RadioGroup } from '@/components/ui/radio-group';
import { usePendingTask } from '@/hooks/use-server-action';
import { useFormDraft } from '@/hooks/use-form-draft';
import type { ActionResult } from '@/lib/action-result';
import { formatEuroCents, formatTaxRate } from '@/lib/document-rendering/format';
import { recordOpenItemPayment } from '@/lib/invoices/open-item-actions';
import type { OpenItem } from '@/lib/invoices/open-items';
import { parseEuroCents } from '@/lib/price-catalog/money';
import { AMOUNT_KIND } from '@/lib/ui/amount-input';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { formatGermanDate, parseIsoLocalDate, toLocalDateString } from '@/lib/utils';

import { INVOICE_FAILURE_MESSAGES } from './invoice-failure-messages';

const REST = [
  { value: 'payment', label: 'Bleibt offen' },
  { value: 'skonto', label: 'Skonto' },
  { value: 'reduction', label: 'Nachlass' },
] as const;
type Rest = (typeof REST)[number]['value'];
const missing = INVOICE_FAILURE_MESSAGES.invoice_not_found;
const unavailable = 'Die Rechnung ist nicht mehr zur Zahlung freigegeben.';
export const failures = {
  invoice_not_found: missing,
  supplier_invoice_not_found: missing,
  supplier_invoice_not_payable: unavailable,
  supplier_invoice_not_approved: unavailable,
  credit_note_not_approved: 'Die Gutschrift ist nicht mehr freigegeben.',
  invoice_not_issued:
    'Auf diese Rechnung kannst du keine Zahlung erfassen, sie ist nicht ausgestellt oder storniert.',
  refund_exceeds_credit: 'Die Erstattung ist höher als das Guthaben.',
  payment_exceeds_claim: 'Der Betrag ist höher als das, was noch offen ist.',
  set_off_exceeds_open: 'Der Betrag ist höher als das Guthaben oder der offene Rechnungsbetrag.',
  set_off_not_found: 'Für diese Gutschrift ist keine passende Rechnung mehr offen.',
  supplier_invoice_set_off: 'Die Gutschrift ist bereits verrechnet. Nimm die Verrechnung zuerst zurück.',
  open_amount_changed: 'Der offene Betrag hat sich geändert. Öffne den Posten erneut und prüfe den Betrag.',
  invalid_input:
    'Prüfe deine Eingaben. Du kannst höchstens den Rechnungsbetrag als Skonto oder Nachlass abziehen.',
  supplier_mismatch: 'Rechnung und Gutschrift gehören zu verschiedenen Lieferanten.',
  not_a_credit_note: 'Dieser Beleg ist keine Gutschrift.',
  supplier_invoice_is_credit_note: 'Wähle eine Rechnung statt einer Gutschrift.',
};

export type PaymentProps = { item: OpenItem; onClose: () => void };
export function paymentTitle(item: OpenItem) {
  return item.creditCents > 0 ? 'Erstattung erfassen' : 'Zahlung erfassen';
}
export function documentLabel(item: OpenItem) {
  const name =
    'customerName' in item
      ? (item.recipientName ?? item.customerName)
      : (item.supplierName ?? 'Unbekannter Lieferant');
  return (item.number ?? 'Ohne Nummer') + ', ' + name;
}
export function amountText(cents: number) {
  return formatEuroCents(cents).replace(' €', '');
}
export function amountOf(text: string) {
  return parseEuroCents(AMOUNT_KIND.normalize(text).value, Number.MAX_SAFE_INTEGER);
}
export const amountError = 'Gib einen Betrag über 0 € ein.';

export function usePaymentSave(onClose: () => void) {
  const { showBanner } = useBanner();
  const { run, isPending } = usePendingTask();
  const [attempted, attempt] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One key per opening. A refusal rolls the claim back. After an uncertain answer even a changed
  // amount must not cause a second payment if the first press already succeeded.
  const [attemptKey] = useState(() => crypto.randomUUID());
  function save(write: () => Promise<ActionResult>, message: string) {
    void run(async () => {
      setError(null);
      const result = await write().catch(() => null);
      if (!result?.success) {
        setError(
          describeFailure(
            result?.error ?? 'save_failed',
            failures,
            'Das Speichern ist fehlgeschlagen. Versuche es erneut.',
          ),
        );
        return;
      }
      showBanner({ variant: 'success', message });
      onClose();
    });
  }
  return { save, attemptKey, attempted, attempt, error, pending: isPending };
}

function restOf(item: OpenItem, amount: number, day: string, choice: Rest | null) {
  const rest = item.openCents - amount;
  const terms = item.agreedSkonto;
  const within =
    terms && day && day <= terms.until && (terms.amountCents === null || rest <= terms.amountCents);
  const kind = choice ?? (within ? 'skonto' : 'payment');
  let description;
  if (terms && kind === 'skonto') {
    const until = formatGermanDate(terms.until);
    description =
      terms.basisPoints === null || terms.amountCents === null
        ? `Skontofrist bis ${until}.`
        : `Vereinbart ${within ? 'sind' : 'waren'} ${formatTaxRate(terms.basisPoints)} Skonto bis ${until}, das sind ${formatEuroCents(terms.amountCents)}.`;
  }
  return { kind, description, rest };
}

function usePayment(props: PaymentProps) {
  const { item, onClose } = props;
  const title = paymentTitle(item);
  const refund = item.creditCents > 0;
  const balance = refund ? item.creditCents : item.openCents;
  const description =
    documentLabel(item) +
    (refund
      ? ', ' + formatEuroCents(balance) + ' Guthaben.'
      : '. Offen sind ' + formatEuroCents(balance) + '.');
  const { draft, edit } = useFormDraft<{ amount: string; day: string; choice: Rest | null; reason: string }>(
    () => ({
      amount: amountText(balance),
      day: getBusinessTodayIso(),
      choice: null,
      reason: '',
    }),
  );
  const { save, attemptKey, attempted, attempt, error, pending } = usePaymentSave(onClose);
  const amount = amountOf(draft.amount);
  const partial = Boolean(amount && amount < balance && !refund && item.owedCents > 0);
  const { kind, description: terms, rest } = restOf(item, amount ?? 0, draft.day, draft.choice);
  const reduction = partial && kind === 'reduction';
  const errors = {
    amount: !amount ? amountError : refund && amount > balance ? failures.refund_exceeds_credit : undefined,
    day: draft.day ? undefined : 'Gib das Zahlungsdatum an.',
    reason: reduction && !draft.reason.trim() ? 'Gib einen Grund für den Nachlass an.' : undefined,
  };
  const submit = () => {
    attempt(true);
    if (focusFirstInvalidField(errors) || !amount) return;
    const side = 'customerName' in item ? 'customer' : 'supplier';
    const action =
      partial && kind !== 'payment'
        ? { kind, expectedOpenCents: balance, reason: draft.reason }
        : { kind: refund ? ('refund' as const) : ('payment' as const) };
    save(
      () =>
        recordOpenItemPayment({
          attemptKey,
          invoiceId: item.id,
          side,
          amountCents: amount,
          day: draft.day,
          ...action,
        }),
      refund ? 'Die Erstattung ist erfasst.' : 'Die Zahlung ist erfasst.',
    );
  };
  return {
    title,
    description,
    draft,
    edit,
    attempted,
    errors,
    pending,
    partial,
    rest,
    terms,
    kind,
    reduction,
    submit,
    error,
  };
}

function PaymentFields({ payment }: { payment: ReturnType<typeof usePayment> }) {
  const { draft, edit, attempted, errors, pending, partial, rest, terms, kind, reduction } = payment;
  return (
    <>
      <Field label="Betrag" required htmlFor="amount" error={attempted && errors.amount}>
        <Input
          kind={AMOUNT_KIND}
          value={draft.amount}
          disabled={pending}
          onChange={(event) => edit({ amount: event.target.value })}
        />
      </Field>
      <Field label="Gezahlt am" required htmlFor="day" error={attempted && errors.day}>
        <DatePicker
          id="day"
          ariaLabel="Gezahlt am"
          value={parseIsoLocalDate(draft.day)}
          disabled={pending}
          onChange={(value) => edit({ day: value ? toLocalDateString(value) : '' })}
        />
      </Field>
      {partial && (
        <Field
          label={`Was ist mit dem Rest von ${formatEuroCents(rest)}?`}
          required
          htmlFor="rest"
          description={terms}
        >
          <RadioGroup
            options={REST}
            value={kind}
            onChange={(choice) => edit({ choice })}
            disabled={pending}
          />
        </Field>
      )}
      {reduction && (
        <Field label="Grund" required htmlFor="reason" error={attempted && errors.reason}>
          <Input
            value={draft.reason}
            disabled={pending}
            onChange={(event) => edit({ reason: event.target.value })}
          />
        </Field>
      )}
    </>
  );
}

export function PaymentDialog(props: PaymentProps) {
  const payment = usePayment(props);
  const { title, description, submit, pending, error } = payment;
  const { onClose } = props;
  return (
    <DialogLayout
      open
      onOpenChange={(open) => !open && onClose()}
      title={title}
      description={description}
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: submit,
          submit: { label: title, pending, pendingLabel: 'Wird gespeichert…' },
          error,
          sections: [
            {
              fields: <PaymentFields payment={payment} />,
            },
          ],
        },
      }}
    />
  );
}
