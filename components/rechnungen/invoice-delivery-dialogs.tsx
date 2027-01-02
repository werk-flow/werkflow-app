'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { AddedDeliveries, useShownDeliveries } from '@/components/delivery/added-deliveries';
import { MailFields, mailErrors, sendBanner } from '@/components/delivery/mail-fields';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { useKeptRecordGuard } from '@/components/shared/kept-record';
import { useBanner } from '@/components/ui/banner';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { usePendingTask } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { ActionResult } from '@/lib/action-result';
import { DELIVERY_LIMITS, type DeliveryMailDefaults } from '@/lib/delivery/delivery-types';
import { markInvoiceSentManually, sendInvoiceEmail } from '@/lib/invoices/delivery-actions';
import type { InvoiceDeliveryState } from '@/lib/invoices/delivery-defaults';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { DELIVERY_FAILURE_MESSAGES } from './invoice-delivery-messages';

const SEND_FAILED = 'Die E-Mail konnte nicht versendet werden. Bitte versuche es erneut.';
const RECORD_FAILED = 'Der Versand konnte nicht vermerkt werden. Bitte versuche es erneut.';

/** The invoice's deliveries as the page last read them, and the read again while that failed. */
export type InvoiceDeliveries = {
  list: NonNullable<InvoiceDeliveryState['list']>;
  stale: boolean;
  onRetry: () => Promise<void>;
};

/**
 * The write of an open send dialog. It waits while the page or its deliveries could not be read again. A press
 * refused because of deliveries added since lists them, and the next press is a deliberate one.
 */
function useInvoiceSendWrite({ list, onRetry }: InvoiceDeliveries, failed: string) {
  const { run, isPending } = usePendingTask();
  const [error, setError] = useState<string | null>(null);
  const shown = useShownDeliveries(list, onRetry);
  const save = <Saved extends object>(
    write: (shownAttempts: number) => Promise<ActionResult<Saved>>,
    onSaved: (saved: Saved) => void,
  ) =>
    void run(async () => {
      setError(null);
      const result = await write(shown.attempts).catch(() => null);
      if (result?.success) return onSaved(result);
      setError(result ? describeFailure(result.error, DELIVERY_FAILURE_MESSAGES, failed) : failed);
      if (result?.error === 'deliveries_changed') await shown.onRefused();
    });
  return {
    save,
    error,
    changed: shown.changed,
    submit: {
      pending: isPending,
      value: String(shown.attempts),
      requiresSeparateClick: shown.changed,
    },
    added: shown.added.length
      ? [{ fields: <AddedDeliveries key={shown.attempts} entries={shown.added} /> }]
      : [],
  };
}

/**
 * „Per E-Mail senden“: the invoice's filed original to one recipient, with
 * subject and text the office can change. One press sends once: a repeated
 * press of the same form answers the first send; a changed form is a new one.
 */
export function SendInvoiceEmailDialog({
  invoiceId,
  invoiceNumber,
  defaults,
  deliveries,
  sentBefore,
  onSent,
  onClose,
}: {
  invoiceId: string;
  invoiceNumber: string;
  defaults: DeliveryMailDefaults;
  deliveries: InvoiceDeliveries;
  /** The last email that went out or may have, shown so the office does not send twice by mistake. */
  sentBefore: string | null;
  onSent: () => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const { save, error, changed, submit: press, added } = useInvoiceSendWrite(deliveries, SEND_FAILED);
  const [form, setForm] = useState(defaults);
  const [attemptKey, setAttemptKey] = useState(() => crypto.randomUUID());
  const [attempted, setAttempted] = useState(false);
  const errors = attempted ? mailErrors(form) : {};
  const change = (patch: Partial<DeliveryMailDefaults>) => {
    setForm({ ...form, ...patch });
    setAttemptKey(crypto.randomUUID());
  };
  const submit = () => {
    setAttempted(true);
    if (focusFirstInvalidField(mailErrors(form))) return;
    save(
      (shownAttempts) => sendInvoiceEmail({ invoiceId, attemptKey, shownAttempts, ...form }),
      (result) => {
        if (result.state === 'sent') onSent();
        onClose();
        showBanner(sendBanner(result, `Rechnung ${invoiceNumber}`, form.recipient.trim()));
        router.refresh();
      },
    );
  };
  const guard = useKeptRecordGuard(submit, deliveries.stale ? deliveries.onRetry : undefined);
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
          onSubmit: guard.onWrite,
          submit: { label: changed ? 'Trotzdem senden' : 'Senden', ...press },
          feedback: guard.feedback,
          error,
          sections: [
            ...added,
            { fields: <MailFields density="form" form={form} errors={errors} change={change} /> },
          ],
        },
      }}
    />
  );
}

/** „Als manuell versendet markieren“: the office sent the invoice itself; WerkFlow sends nothing. */
export function ManualDeliveryDialog({
  invoiceId,
  deliveries,
  onSent,
  onClose,
  onEmail,
}: {
  invoiceId: string;
  deliveries: InvoiceDeliveries;
  onSent: () => void;
  onClose: () => void;
  onEmail: () => void;
}) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const { save, error, changed, submit: press, added } = useInvoiceSendWrite(deliveries, RECORD_FAILED);
  const [note, setNote] = useState('');
  const [attemptKey, setAttemptKey] = useState(() => crypto.randomUUID());
  const submit = () =>
    save(
      (shownAttempts) => markInvoiceSentManually({ invoiceId, attemptKey, shownAttempts, note }),
      () => {
        onSent();
        onClose();
        showBanner({ variant: 'success', message: 'Die Rechnung ist als manuell versendet vermerkt.' });
        router.refresh();
      },
    );
  const guard = useKeptRecordGuard(submit, deliveries.stale ? deliveries.onRetry : undefined);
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
          onSubmit: guard.onWrite,
          submit: { label: changed ? 'Trotzdem vermerken' : 'Als versendet markieren', ...press },
          feedback: guard.feedback,
          error,
          sections: [
            ...added,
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
