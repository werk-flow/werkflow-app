'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { MailFields, mailErrors, sendBanner } from '@/components/delivery/mail-fields';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { useBanner } from '@/components/ui/banner';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { DELIVERY_LIMITS, type DeliveryMailDefaults } from '@/lib/delivery/delivery-types';
import { markInvoiceSentManually, sendInvoiceEmail } from '@/lib/invoices/delivery-actions';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { DELIVERY_FAILURE_MESSAGES } from './invoice-delivery-messages';

const SEND_FAILED = 'Die E-Mail konnte nicht versendet werden. Bitte versuche es erneut.';
const RECORD_FAILED = 'Der Versand konnte nicht vermerkt werden. Bitte versuche es erneut.';

/**
 * „Per E-Mail senden“: the invoice's filed original to one recipient, with
 * subject and text the office can change. One press sends once: a repeated
 * press of the same form answers the first send; a changed form is a new one.
 */
export function SendInvoiceEmailDialog({
  invoiceId,
  invoiceNumber,
  defaults,
  sentBefore,
  onSent,
  onClose,
}: {
  invoiceId: string;
  invoiceNumber: string;
  defaults: DeliveryMailDefaults;
  /** The last email that went out or may have, shown so the office does not send twice by mistake. */
  sentBefore: string | null;
  onSent: () => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const { run, isPending } = useServerAction(sendInvoiceEmail);
  const [form, setForm] = useState(defaults);
  const [attemptKey, setAttemptKey] = useState(() => crypto.randomUUID());
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errors = attempted ? mailErrors(form) : {};
  const change = (patch: Partial<DeliveryMailDefaults>) => {
    setForm({ ...form, ...patch });
    setAttemptKey(crypto.randomUUID());
  };
  const submit = async () => {
    setAttempted(true);
    if (focusFirstInvalidField(mailErrors(form))) return;
    setError(null);
    const result = await run({ invoiceId, attemptKey, ...form }).catch(() => null);
    if (!result) return setError(SEND_FAILED);
    if (!result.success)
      return setError(describeFailure(result.error, DELIVERY_FAILURE_MESSAGES, SEND_FAILED));
    if (result.state === 'sent') onSent();
    onClose();
    showBanner(sendBanner(result, `Rechnung ${invoiceNumber}`, form.recipient.trim()));
    router.refresh();
  };
  return (
    <DialogLayout
      open
      size="form"
      onOpenChange={(open) => !open && onClose()}
      title="Rechnung per E-Mail senden"
      description={`Die Rechnung ${invoiceNumber} hängt als PDF an, genau wie sie abgelegt ist.${sentBefore ? ` ${sentBefore}` : ''}`}
      showDescriptionOnPhone={Boolean(sentBefore)}
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: () => void submit(),
          submit: { label: 'Senden', pending: isPending },
          error,
          sections: [{ fields: <MailFields density="form" form={form} errors={errors} change={change} /> }],
        },
      }}
    />
  );
}

/** „Als manuell versendet markieren“: the office sent the invoice itself; WerkFlow sends nothing. */
export function ManualDeliveryDialog({
  invoiceId,
  onSent,
  onClose,
  onEmail,
}: {
  invoiceId: string;
  onSent: () => void;
  onClose: () => void;
  onEmail: () => void;
}) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const { run, isPending } = useServerAction(markInvoiceSentManually);
  const [note, setNote] = useState('');
  const [attemptKey, setAttemptKey] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setError(null);
    const result = await run({ invoiceId, attemptKey, note }).catch(() => null);
    if (!result) return setError(RECORD_FAILED);
    if (!result.success)
      return setError(describeFailure(result.error, DELIVERY_FAILURE_MESSAGES, RECORD_FAILED));
    onSent();
    onClose();
    showBanner({ variant: 'success', message: 'Die Rechnung ist als manuell versendet vermerkt.' });
    router.refresh();
  };
  return (
    <DialogLayout
      open
      size="form"
      onOpenChange={(open) => !open && onClose()}
      title="Als manuell versendet markieren"
      description="Für eine Rechnung, die per Post oder persönlich rausging. WerkFlow verschickt dabei nichts."
      showDescriptionOnPhone
      state={{
        kind: 'form',
        secondaryAction: { label: 'Per E-Mail senden', onClick: onEmail },
        form: {
          kind: 'ready',
          onSubmit: () => void submit(),
          submit: { label: 'Als versendet markieren', pending: isPending },
          error,
          sections: [
            {
              fields: (
                <Field
                  density="form"
                  label="Notiz"
                  htmlFor="delivery-note"
                  description="Zum Beispiel „per Post am 21.11.“"
                >
                  <Input
                    value={note}
                    onChange={(event) => {
                      setNote(event.target.value);
                      setAttemptKey(crypto.randomUUID());
                    }}
                    maxLength={DELIVERY_LIMITS.note}
                  />
                </Field>
              ),
            },
          ],
        },
      }}
    />
  );
}
