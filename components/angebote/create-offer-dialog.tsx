'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { untilPageLeaves, usePendingTask } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { createOffer } from '@/lib/offers/actions';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import {
  OFFER_FAILURE_MESSAGES,
  OfferCustomerFields,
  offerCustomerErrors,
  type OfferCustomerForm,
} from './offer-customer-fields';

const SAVE_FAILED = OFFER_FAILURE_MESSAGES.save_failed ?? '';

/**
 * „Angebot anlegen“: title and customer, optionally Einsatzort and
 * Ansprechpartner. The new offer opens on its own page, where the rest of its
 * header shows. A press repeated after a lost answer sends the same key and
 * opens the first offer.
 */
export function CreateOfferDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  // A changed form gets a new key: only a repeat of the same press answers with the first offer.
  const [attemptKey, setAttemptKey] = useState(() => crypto.randomUUID());
  const [form, setFormState] = useState<OfferCustomerForm>({
    title: '',
    client: null,
    siteId: '',
    contactId: '',
  });
  const setForm = (next: OfferCustomerForm) => {
    setFormState(next);
    setAttemptKey(crypto.randomUUID());
  };
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending: pending } = usePendingTask();
  const errors = offerCustomerErrors(form);

  const submit = () => {
    setAttempted(true);
    if (focusFirstInvalidField(errors) || !form.client) return;
    const clientId = form.client.id;
    void run(async () => {
      setError(null);
      const result = await createOffer({
        attemptKey,
        title: form.title,
        clientId,
        siteId: form.siteId || null,
        contactId: form.contactId || null,
      }).catch(() => null);
      if (!result?.success) {
        setError(result ? describeFailure(result.error, OFFER_FAILURE_MESSAGES, SAVE_FAILED) : SAVE_FAILED);
        return;
      }
      router.push(`/angebote/${result.offerId}`);
      return untilPageLeaves();
    });
  };

  return (
    <DialogLayout
      open
      onOpenChange={(open) => !open && onClose()}
      size="form"
      title="Angebot anlegen"
      description="Rechnungsempfänger ist der Kunde. Gültigkeit und Texte kommen aus dem Firmenprofil."
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: submit,
          submit: { label: 'Angebot anlegen', pending, pendingLabel: 'Wird gespeichert…' },
          error,
          sections: [
            {
              fields: (
                <OfferCustomerFields
                  form={form}
                  onChange={setForm}
                  errors={attempted ? errors : {}}
                  disabled={pending}
                />
              ),
            },
          ],
        },
      }}
    />
  );
}
