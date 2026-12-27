'use client';

import { useState, type ReactElement } from 'react';

import { ClientSelectWithCreate } from '@/components/auftraege/shared/client-select-with-create';
import { SiteContactFields } from '@/components/auftraege/shared/site-contact-fields';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { Field } from '@/components/ui/field';
import { useServerAction } from '@/hooks/use-server-action';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import type { RequestCustomer } from './use-request-detail-actions';

const CLIENT_REQUIRED = 'Bitte wähle einen Kunden aus.';

/** Matches an existing customer, with its site and contact, to an unknown caller. Mounted for one opening. */
export function MatchRequestDialog({
  onOpenChange,
  onAssign,
}: {
  onOpenChange: (open: boolean) => void;
  /** Saves the customer, and answers whether the server confirmed it. */
  onAssign: (customer: RequestCustomer) => Promise<boolean>;
}): ReactElement {
  const [clientId, setClientId] = useState('');
  const [siteId, setSiteId] = useState('');
  const [contactId, setContactId] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = useServerAction(onAssign);

  async function submit(): Promise<void> {
    setAttempted(true);
    setError(null);
    if (focusFirstInvalidField({ 'match-client': clientId ? undefined : CLIENT_REQUIRED })) return;
    const saved = await run({ clientId, siteId: siteId || null, contactId: contactId || null });
    if (saved) onOpenChange(false);
    else setError('Der Kunde konnte nicht zugeordnet werden.');
  }

  return (
    <DialogLayout
      open
      onOpenChange={onOpenChange}
      size="md"
      title="Kunden zuordnen"
      description="Die erfassten Anruferdaten bleiben zur Nachvollziehbarkeit an der Anfrage erhalten."
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: () => void submit(),
          submit: { label: 'Zuordnen', pending: isPending },
          error,
          sections: [
            {
              fields: (
                <>
                  <Field
                    density="form"
                    label="Kunde"
                    htmlFor="match-client"
                    required
                    error={attempted && !clientId ? CLIENT_REQUIRED : null}
                  >
                    <ClientSelectWithCreate
                      showIcon
                      value={clientId}
                      onValueChange={(next) => {
                        setClientId(next);
                        setSiteId('');
                        setContactId('');
                      }}
                      disabled={isPending}
                    />
                  </Field>
                  {clientId && (
                    <SiteContactFields
                      density="form"
                      clientId={clientId}
                      siteId={siteId}
                      contactId={contactId}
                      onSiteChange={(next) => setSiteId(next)}
                      onContactChange={setContactId}
                      disabled={isPending}
                      idPrefix="match"
                    />
                  )}
                </>
              ),
            },
          ],
        },
      }}
    />
  );
}
