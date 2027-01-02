'use client';

import { useState } from 'react';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { ANSWER_LOST, describeFailure } from '@werkflow/copy/action-messages';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { useKeptRecordGuard } from '@/components/shared/kept-record';
import { useBanner } from '@/components/ui/banner';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { RadioGroup } from '@/components/ui/radio-group';
import { usePendingTask } from '@/hooks/use-server-action';
import { useFormDraft } from '@/hooks/use-form-draft';
import type { ActionResult } from '@/lib/action-result';
import {
  formatGroupedEuroAmount,
  formatScreenEuroCents,
  formatTaxRate,
} from '@/lib/document-rendering/format';
import type { ItemBalance } from '@/lib/invoices/invoice-payment-read';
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
const retryHere = ANSWER_LOST + ' Bleib dafür in diesem Fenster.';
export const failures = {
  credit_note_not_approved: 'Die Gutschrift ist nicht mehr freigegeben.',
  supplier_invoice_not_approved: 'Die Rechnung ist nicht mehr freigegeben.',
  set_off_exceeds_open: 'Der Betrag ist höher als das Guthaben oder der offene Rechnungsbetrag.',
  set_off_not_found: 'Für diese Gutschrift ist keine passende Rechnung mehr offen.',
  supplier_mismatch: 'Rechnung und Gutschrift gehören zu verschiedenen Lieferanten.',
  not_a_credit_note: 'Dieser Beleg ist keine Gutschrift.',
  supplier_invoice_is_credit_note: 'Wähle eine Rechnung statt einer Gutschrift.',
  invoice_not_found: missing,
  supplier_invoice_not_found: missing,
  supplier_invoice_not_payable: 'Die Rechnung ist nicht mehr zur Zahlung freigegeben.',
  invoice_not_issued:
    'Auf diese Rechnung kannst du keine Zahlung erfassen, sie ist nicht ausgestellt oder storniert.',
  refund_exceeds_credit: 'Die Erstattung ist höher als das Guthaben.',
  payment_exceeds_claim: 'Der Betrag ist höher als das, was noch offen ist.',
  open_amount_changed:
    'Der offene Betrag hat sich geändert. Prüfe vor dem erneuten Speichern, ob die Zahlung schon erfasst ist und dein Betrag noch stimmt.',
  invalid_input:
    'Prüfe deine Eingaben. Du kannst höchstens den Rechnungsbetrag als Skonto oder Nachlass abziehen.',
};

const refundFailures = {
  ...failures,
  open_amount_changed:
    'Das Guthaben hat sich geändert. Prüfe vor dem erneuten Speichern, ob die Erstattung schon erfasst ist und dein Betrag noch stimmt.',
};

export type PaymentProps = { item: OpenItem; openingKey?: string; onClose: (entryId?: string) => void };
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
export function parsePaymentAmount(text: string) {
  return parseEuroCents(AMOUNT_KIND.normalize(text).value, Number.MAX_SAFE_INTEGER);
}
export const amountError = 'Gib einen Betrag über 0\u00a0€ ein.';

export function usePaymentSave(
  onClose: (entryId?: string) => void,
  messages: Readonly<Record<string, string>> = failures,
  openingKey?: string,
) {
  const { showBanner } = useBanner();
  const { run, isPending } = usePendingTask();
  const [error, setError] = useState<string | null>(null);
  // One key per opening. A refusal rolls the claim back. After an uncertain answer even a changed
  // amount must not cause a second payment if the first press already succeeded.
  const [attemptKey] = useState(() => openingKey ?? crypto.randomUUID());
  function save(write: () => Promise<ActionResult<{ entryId?: string }>>, message: string) {
    void run(async () => {
      setError(null);
      const result = await write().catch(() => null);
      if (!result?.success) {
        setError(
          result
            ? describeFailure(result.error, { ...messages, unexpected_error: retryHere }, retryHere)
            : retryHere,
        );
        return;
      }
      showBanner({ variant: 'success', message });
      onClose(result.entryId);
    });
  }
  return { save, attemptKey, error, pending: isPending };
}

function restOf(item: OpenItem, amount: number, day: string, choice: Rest | null) {
  const rest = item.openCents - amount;
  const terms = item.agreedSkonto;
  const within =
    terms &&
    day &&
    day <= terms.until &&
    (terms.amountCents === null
      ? 'supplierName' in item || item.skontoCents === 0
      : rest <= terms.amountCents - item.skontoCents);
  const kind = choice ?? (within ? 'skonto' : 'payment');
  let description;
  if (terms && kind === 'skonto') {
    const until = formatGermanDate(terms.until);
    description =
      terms.basisPoints === null || terms.amountCents === null
        ? `Skontofrist bis ${until}.`
        : `Vereinbart ${within ? 'sind' : 'waren'} ${formatTaxRate(terms.basisPoints)} Skonto bis ${until}, das sind ${formatScreenEuroCents(terms.amountCents)}.`;
  }
  return { kind, description, rest };
}

function balanceText(item: OpenItem) {
  return item.creditCents > 0
    ? ', ' + formatScreenEuroCents(item.creditCents) + ' Guthaben.'
    : '. Offen sind ' + formatScreenEuroCents(item.openCents) + '.';
}

function usePayment(props: PaymentProps) {
  const { onClose } = props;
  // A refusal brings the amounts of now. What the dialog records stays what it was opened for.
  const [changed, showChanged] = useState<ItemBalance | null>(null);
  const item = { ...props.item, ...changed };
  const title = paymentTitle(props.item);
  const refund = props.item.creditCents > 0;
  const dateLabel = refund && 'supplierName' in item ? 'Eingegangen am' : 'Gezahlt am';
  const balance = refund ? item.creditCents : item.openCents;
  const description = documentLabel(item) + balanceText(item);
  const { draft, edit } = useFormDraft<{ amount: string; day: string; choice: Rest | null; reason: string }>(
    () => ({
      amount: formatGroupedEuroAmount(balance),
      day: getBusinessTodayIso(),
      choice: null,
      reason: '',
    }),
  );
  const [attempted, attempt] = useState(false);
  const { save, attemptKey, error, pending } = usePaymentSave(
    onClose,
    refund ? refundFailures : failures,
    props.openingKey,
  );
  const amount = parsePaymentAmount(draft.amount);
  const { kind, description: terms, rest } = restOf(item, amount ?? 0, draft.day, draft.choice);
  const canReduce = Boolean(amount && !refund && rest > 0 && rest <= item.reducibleCents);
  const reduction = canReduce && kind === 'reduction';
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
      canReduce && kind !== 'payment'
        ? { kind, expectedOpenCents: balance, reason: draft.reason }
        : {
            kind: refund ? ('refund' as const) : ('payment' as const),
            expectedBalanceCents: item.openCents - item.creditCents,
          };
    save(
      async () => {
        const result = await recordOpenItemPayment({
          attemptKey,
          invoiceId: item.id,
          side,
          amountCents: amount,
          day: draft.day,
          ...action,
        });
        if ('balance' in result) showChanged(result.balance);
        return result;
      },
      refund ? 'Die Erstattung ist erfasst.' : 'Die Zahlung ist erfasst.',
    );
  };
  return {
    title,
    dateLabel,
    description,
    draft,
    edit,
    attempted,
    errors,
    pending,
    canReduce,
    rest,
    terms,
    kind,
    reduction,
    submit,
    error,
  };
}

function OpenItemPaymentFields({ payment }: { payment: ReturnType<typeof usePayment> }) {
  const { draft, edit, attempted, errors, pending, canReduce, rest, terms, kind, reduction } = payment;
  const [left, leave] = useState(false);
  return (
    <>
      <Field
        density="form"
        label="Betrag"
        required
        htmlFor="amount"
        error={(attempted || left) && errors.amount}
      >
        <Input
          kind={AMOUNT_KIND}
          value={draft.amount}
          disabled={pending}
          onBlur={() => leave(true)}
          onChange={(event) => edit({ amount: event.target.value })}
        />
      </Field>
      <Field density="form" label={payment.dateLabel} required htmlFor="day" error={attempted && errors.day}>
        <DatePicker
          id="day"
          ariaLabel={payment.dateLabel}
          value={parseIsoLocalDate(draft.day)}
          disabled={pending}
          onChange={(value) => edit({ day: value ? toLocalDateString(value) : '' })}
        />
      </Field>
      {canReduce && (
        <Field
          density="form"
          label={`Was ist mit dem Rest von ${formatScreenEuroCents(rest)}?`}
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
        <Field density="form" label="Grund" required htmlFor="reason" error={attempted && errors.reason}>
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
  const guard = useKeptRecordGuard(submit);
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
          onSubmit: guard.onWrite,
          submit: { label: title, pending, pendingLabel: 'Wird gespeichert…' },
          feedback: guard.feedback,
          error,
          sections: [
            {
              fields: <OpenItemPaymentFields payment={payment} />,
            },
          ],
        },
      }}
    />
  );
}
