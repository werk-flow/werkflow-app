'use client';

import { SENT_BEFORE_ID } from '@/components/delivery/use-step-focus';
import { Field, useFieldContext, type FieldProps } from '@/components/ui/field';
import { Input, type InputProps } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  DELIVERY_LIMITS,
  recipientSchema,
  type DeliveryMailDefaults,
  type DeliveryState,
} from '@/lib/delivery/delivery-types';
import { deliveryFailureAdvice } from '@/lib/delivery/failure-advice';

// The email form of a filed document's send (lib/delivery/): recipient,
// subject and text, their checks, and the banner after the send.

export function mailErrors(form: DeliveryMailDefaults): Record<string, string | undefined> {
  return {
    'delivery-recipient': recipientSchema.safeParse(form.recipient.trim()).success
      ? undefined
      : 'Gib eine E-Mail-Adresse ein, zum Beispiel buchhaltung@kunde.de.',
    'delivery-subject': form.subject.trim() ? undefined : 'Gib einen Betreff ein.',
  };
}

/** The banner after a send of `document` („Rechnung RE-1“): sent, still sending, or refused by the provider. */
export function sendBanner(
  result: { state: DeliveryState; failureCode: string | null },
  document: string,
  recipient: string,
): { variant: 'success' | 'info' | 'error'; message: string } {
  const { state } = result;
  if (state === 'failed') {
    return {
      variant: 'error',
      message: deliveryFailureAdvice(result.failureCode, 'Unter „Versand“ kannst du sie erneut senden.'),
    };
  }
  return state === 'sent'
    ? { variant: 'success', message: `${document} ist an ${recipient} versendet.` }
    : { variant: 'info', message: `${document} wird versendet.` };
}

/** A field that waits for its send's answer looks like a disabled one; it keeps the focus and its value. */
export const waitingField = (waiting: boolean) => ({
  readOnly: waiting,
  className: waiting ? 'border-border bg-muted text-muted-foreground' : undefined,
});

/** The recipient is read with the note above it, beside the field's own problem and counter. */
function RecipientInput({ noteId, ...props }: InputProps & { noteId: string | undefined }) {
  const field = useFieldContext();
  return (
    <Input
      {...props}
      aria-describedby={[field?.describedBy, noteId].filter(Boolean).join(' ') || undefined}
    />
  );
}

/** Recipient, subject and text of the email, below what the recipient may already have. */
export function MailFields({
  form,
  errors,
  change,
  sentBefore = null,
  waiting = false,
  ...fieldProps
}: Pick<FieldProps, 'density'> & {
  form: DeliveryMailDefaults;
  errors: Record<string, string | undefined>;
  change: (patch: Partial<DeliveryMailDefaults>) => void;
  sentBefore?: string | null;
  /** The email is being sent: its fields keep it until the answer, so a lost answer is pressed again unchanged. */
  waiting?: boolean;
}) {
  return (
    <>
      {sentBefore && (
        <p id={SENT_BEFORE_ID} className="text-sm text-muted-foreground">
          {sentBefore}
        </p>
      )}
      <Field
        {...fieldProps}
        label="Empfänger"
        htmlFor="delivery-recipient"
        required
        error={errors['delivery-recipient']}
      >
        <RecipientInput
          {...waitingField(waiting)}
          noteId={sentBefore ? SENT_BEFORE_ID : undefined}
          type="email"
          autoComplete="email"
          value={form.recipient}
          onChange={(event) => change({ recipient: event.target.value })}
          maxLength={254}
          required
        />
      </Field>
      <Field
        {...fieldProps}
        label="Betreff"
        htmlFor="delivery-subject"
        required
        error={errors['delivery-subject']}
      >
        <Input
          {...waitingField(waiting)}
          value={form.subject}
          onChange={(event) => change({ subject: event.target.value })}
          maxLength={DELIVERY_LIMITS.subject}
          required
        />
      </Field>
      <Field {...fieldProps} label="Nachricht (optional)" htmlFor="delivery-text">
        <Textarea
          {...waitingField(waiting)}
          value={form.text}
          onChange={(event) => change({ text: event.target.value })}
          maxLength={DELIVERY_LIMITS.text}
          rows={7}
        />
      </Field>
    </>
  );
}
