'use client';

import { WorkEditRetry, StaleWorkList } from './stale-work-list';
import { useContext, useLayoutEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { useBanner } from '@/components/ui/banner';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { usePayloadAttemptKey } from '@/hooks/use-payload-attempt-key';
import { useFormDraft } from '@/hooks/use-form-draft';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { createClientSite } from '@/lib/clients/actions';
import type { ClientSite } from '@/lib/clients/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { POSTAL_CODE_KIND } from '@/lib/ui/forgiving-input';

const CREATE_SITE_ERROR_MESSAGES = {
  name_required: 'Bitte gib eine Bezeichnung ein.',
  client_not_found: 'Der Kunde wurde nicht gefunden.',
} satisfies Record<string, string>;

type SiteDraft = { name: string; street: string; postalCode: string; city: string };

// The first site of a customer is its main location.
const FIRST_SITE: SiteDraft = { name: 'Hauptstandort', street: '', postalCode: '', city: '' };

/** The draft, its validation and the create call; `onCreated` receives the saved site. */
function useCreateSiteForm(
  clientId: string,
  onOpenChange: (open: boolean) => void,
  onCreated: (site: ClientSite) => void,
) {
  const { showBanner } = useBanner();
  const attempt = usePayloadAttemptKey();
  const { draft, edit, saved } = useFormDraft<SiteDraft>(() => FIRST_SITE);
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  // The save completes after later renders; the latest handler of the parent form receives the site.
  const onCreatedRef = useRef(onCreated);
  useLayoutEffect(() => {
    onCreatedRef.current = onCreated;
  });
  const { run: runCreateSite, isPending } = useServerAction(createClientSite);

  function handleSave(): void {
    const nameMessage = draft.name.trim() ? undefined : CREATE_SITE_ERROR_MESSAGES.name_required;
    setNameError(nameMessage ?? null);
    if (focusFirstInvalidField({ 'create-site-name': nameMessage })) return;
    setError(null);
    const sent = draft;
    const input = { ...sent, isPrimary: true };
    const key = attempt.keyFor(JSON.stringify({ clientId, input }));
    void (async () => {
      const result = await runCreateSite(clientId, input, key).catch(() => null);
      if (!result?.success) {
        setError(
          describeFailure(
            result?.error ?? 'create_failed',
            CREATE_SITE_ERROR_MESSAGES,
            'Der Einsatzort konnte nicht angelegt werden. Bitte versuche es erneut.',
          ),
        );
        return;
      }
      attempt.settle();
      onCreatedRef.current(result.site);
      saved(sent, FIRST_SITE);
      onOpenChange(false);
      showBanner({ variant: 'success', message: 'Einsatzort angelegt.' });
    })();
  }

  return { draft, edit, error, nameError, setNameError, isPending, handleSave };
}

/** Street, postal code and city of the new site. */
function SiteAddressFields({
  draft,
  edit,
}: {
  draft: SiteDraft;
  edit: (change: Partial<SiteDraft>) => void;
}) {
  return (
    <>
      <Field label="Straße und Hausnummer" htmlFor="create-site-street">
        <Input value={draft.street} onChange={(event) => edit({ street: event.target.value })} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-[120px_1fr]">
        <Field label="PLZ" htmlFor="create-site-postal-code">
          <Input
            kind={POSTAL_CODE_KIND}
            value={draft.postalCode}
            onChange={(event) => edit({ postalCode: event.target.value })}
          />
        </Field>
        <Field label="Ort" htmlFor="create-site-city">
          <Input value={draft.city} onChange={(event) => edit({ city: event.target.value })} />
        </Field>
      </div>
    </>
  );
}

/**
 * Creates the first work site of a customer from inside a work form and hands
 * it back to be selected. Its form stops the submit, so the work form behind
 * it is not submitted too.
 */
export function CreateSiteDialog({
  clientId,
  open,
  onOpenChange,
  onCreated,
}: {
  clientId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (site: ClientSite) => void;
}) {
  const readOnly = useContext(StaleWorkList) !== null;
  const { draft, edit, error, nameError, setNameError, isPending, handleSave } = useCreateSiteForm(
    clientId,
    onOpenChange,
    onCreated,
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange} pending={isPending}>
      <DialogContent size="md" dismissal="keeps-draft">
        <DialogHeader>
          <DialogTitle>Einsatzort anlegen</DialogTitle>
          <DialogDescription>
            Der Einsatzort wird beim Kunden gespeichert und gleich hier ausgewählt.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            if (!isPending && !readOnly) handleSave();
          }}
          noValidate
          className="flex min-h-0 flex-1 flex-col"
        >
          <DialogBody>
            {/* The dialog and its opener leave with the created site, so an edit made meanwhile would have nowhere to go. */}
            <fieldset disabled={isPending} className="grid gap-4 py-1">
              <Field label="Bezeichnung" htmlFor="create-site-name" required error={nameError}>
                <Input
                  value={draft.name}
                  onChange={(event) => {
                    edit({ name: event.target.value });
                    setNameError(null);
                  }}
                  placeholder="z. B. Hauptgebäude, Wohnung 3. OG"
                />
              </Field>
              <SiteAddressFields draft={draft} edit={edit} />
            </fieldset>
            <WorkEditRetry />
            <ErrorText>{error}</ErrorText>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
              Abbrechen
            </Button>
            <Button pending={isPending} type="submit" disabled={isPending || readOnly}>
              Einsatzort anlegen
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
