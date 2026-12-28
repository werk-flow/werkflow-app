'use client';

import { useRef, useState } from 'react';

import {
  ClientSelectWithCreate,
  type ClientSelectItem,
} from '@/components/auftraege/shared/client-select-with-create';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-body';
import { useBanner } from '@/components/ui/banner';
import { Field } from '@/components/ui/field';
import { SectionError } from '@/components/ui/section-error';
import { usePendingTask, useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { setWorkBillingParties } from '@/lib/billing-parties/actions';
import type { BillingWorkKind } from '@/lib/billing-parties/types';
import type { ResolvedBillingVersion } from '@/lib/billing-parties/resolve';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { SiteRecipientChoice } from './site-recipient-choice';

const ERROR_MESSAGES: Record<string, string> = {
  work_not_found: 'Die Arbeit wurde nicht gefunden.',
  request_not_editable: 'Die Anfrage ist abgeschlossen und lässt sich nicht mehr ändern.',
  client_required: 'Ordne zuerst einen Kunden zu.',
  client_not_found: 'Der Auftraggeber wurde nicht gefunden.',
  recipient_not_found: 'Der Rechnungsempfänger wurde nicht gefunden.',
  client_archived: 'Der Kunde ist archiviert. Stelle ihn zuerst wieder her.',
};

/** A save refused because another save landed first reads the parties again. */
const REREAD_ON = new Set(['parties_changed']);

const REREAD_PENDING =
  'Auftraggeber oder Rechnungsempfänger wurden gerade geändert. Die aktuellen Angaben werden geladen…';
const REREAD_LANDED =
  'Auftraggeber oder Rechnungsempfänger wurden gerade geändert. Hier stehen jetzt die aktuellen Angaben; prüfe sie und speichere erneut.';
const REREAD_FAILED =
  'Auftraggeber oder Rechnungsempfänger wurden gerade geändert, aber die aktuellen Angaben konnten nicht geladen werden. Deine Auswahl bleibt erhalten.';

const CLIENT_FIELD_ID = 'billing-parties-client';
const RECIPIENT_FIELD_ID = 'billing-parties-recipient';

/** Where the reread after a refused save stands: none yet, running, or done. */
type RereadPhase = 'none' | 'reading' | 'done';

/**
 * The reread after a refused save, and its retry when it failed. The live view
 * owns the read and its failure: once the reread is done, a stale view means it
 * failed, a current one that it landed. The entered values stay until a
 * reread lands and the form takes the newer pair.
 */
function useRereadAfterRefusal(onReread: () => Promise<void>, stale: boolean) {
  const [phase, setPhase] = useState<RereadPhase>('none');
  const retry = useServerAction(async () => onReread());
  const retryRef = useRef<HTMLButtonElement>(null);
  const done = phase === 'done';
  return {
    reading: phase === 'reading',
    failed: done && stale,
    landed: done && !stale,
    retry,
    retryRef,
    /** A save over a failed reread would send the outdated version: point to the retry instead. */
    pointToRetry: () => retryRef.current?.focus(),
    /** A new save starts without the previous refusal's outcome. */
    reset: () => setPhase('none'),
    afterRefusal: async (): Promise<void> => {
      setPhase('reading');
      await onReread();
      setPhase('done');
    },
  };
}

type Reread = ReturnType<typeof useRereadAfterRefusal>;

/** Finish the parties' reread before offering the parent work's retry. */
function rereadFeedback(reread: Reread, workStale: WorkBillingPartiesDialogProps['workStale']) {
  if (reread.failed)
    return (
      <SectionError
        title={REREAD_FAILED}
        onRetry={() => void reread.retry.run()}
        retryPending={reread.retry.isPending}
        retryRef={reread.retryRef}
      />
    );
  if (!reread.reading)
    return workStale ? (
      <SectionError {...workStale} retryRef={reread.retryRef}>
        Deine Auswahl bleibt erhalten. Versuche es vor dem Speichern erneut.
      </SectionError>
    ) : null;
  return (
    <p role="status" className="text-sm text-muted-foreground">
      {REREAD_PENDING}
    </p>
  );
}

/** The two chosen customers with their field errors, and the version they were chosen from. */
function useChosenParties(current: ResolvedBillingVersion | null, rereadLanded: boolean) {
  const [client, setClient] = useState<ClientSelectItem | null>(current ? current.auftraggeber : null);
  const [recipient, setRecipient] = useState<ClientSelectItem | null>(current ? current.recipient : null);
  const [clientError, setClientError] = useState<string | null>(null);
  const [recipientError, setRecipientError] = useState<string | null>(null);
  // The choice belongs to the version the form saw. A newer version replaces
  // it only after a save was refused for it and the reread after that refusal
  // landed, with the notice saying why; a failed reread keeps the choice. A
  // read that lands while the user edits never replaces the edit silently,
  // and a save from it is refused instead (adopted during render).
  const shownVersion = current?.version ?? 0;
  const [formVersion, setFormVersion] = useState(shownVersion);
  const [adoptNewer, setAdoptNewer] = useState(false);
  if (adoptNewer && rereadLanded && formVersion !== shownVersion) {
    setAdoptNewer(false);
    setFormVersion(shownVersion);
    setClient(current ? current.auftraggeber : null);
    setRecipient(current ? current.recipient : null);
    setClientError(null);
    setRecipientError(null);
  }

  return {
    client,
    recipient,
    clientError,
    recipientError,
    formVersion,
    adoptAfterReread: () => setAdoptNewer(true),
    setErrors: (nextClientError: string | undefined, nextRecipientError: string | undefined) => {
      setClientError(nextClientError ?? null);
      setRecipientError(nextRecipientError ?? null);
    },
    chooseClient: (next: ClientSelectItem | null) => {
      setClient(next);
      setClientError(null);
    },
    chooseRecipient: (next: ClientSelectItem | null) => {
      setRecipient(next);
      setRecipientError(null);
    },
  };
}

function useBillingPartiesForm({
  kind,
  workId,
  current,
  onOpenChange,
  onSaved,
  onReread,
  stale,
  workStale,
}: WorkBillingPartiesFormProps) {
  const { showBanner } = useBanner();
  const task = usePendingTask();
  const reread = useRereadAfterRefusal(onReread, stale);
  const parties = useChosenParties(current, reread.landed);
  const { client, recipient, formVersion } = parties;
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    // The submit stays enabled; over a failed reread it sends nothing and
    // points to „Erneut versuchen“, whose error stays.
    if (reread.failed || workStale) {
      reread.pointToRetry();
      return;
    }
    setError(null);
    reread.reset();
    const nextClientError = client ? undefined : 'Bitte wähle den Auftraggeber.';
    const nextRecipientError = recipient ? undefined : 'Bitte wähle den Rechnungsempfänger.';
    parties.setErrors(nextClientError, nextRecipientError);
    if (
      focusFirstInvalidField({ [CLIENT_FIELD_ID]: nextClientError, [RECIPIENT_FIELD_ID]: nextRecipientError })
    )
      return;
    await task.run(async () => {
      const result = await setWorkBillingParties({
        kind,
        workId,
        clientId: client?.id ?? '',
        recipientClientId: recipient?.id ?? '',
        expectedVersion: formVersion,
      }).catch(() => ({ success: false as const, error: 'unexpected_error' }));
      if (!result.success && REREAD_ON.has(result.error)) {
        parties.adoptAfterReread();
        await reread.afterRefusal();
        return;
      }
      if (!result.success) {
        setError(
          describeFailure(
            result.error,
            ERROR_MESSAGES,
            'Speichern fehlgeschlagen. Bitte versuche es erneut.',
          ),
        );
        return;
      }
      await onSaved();
      onOpenChange(false);
      showBanner({ variant: 'success', message: 'Auftraggeber und Rechnungsempfänger gespeichert.' });
    });
  };

  return {
    reread,
    // A running retry may replace the pair the user kept, so it holds the dialog and its pickers like a save.
    isPending: task.isPending || reread.retry.isPending,
    parties,
    error,
    submit,
  };
}

export type WorkBillingPartiesDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: BillingWorkKind;
  workId: string;
  current: ResolvedBillingVersion | null;
  /** The work's Einsatzort, whose recorded Rechnungsempfänger is one click away. */
  siteId: string | null;
  /** Resolves once the card shows the saved parties. */
  onSaved: () => Promise<void>;
  /** Reads the parties again after a refused save, through the live view. */
  onReread: () => Promise<void>;
  /** The live view's last read failed. */
  stale: boolean;
  /** A failed refresh of the parent work must also stop an already open form. */
  workStale?: { title: string; onRetry: () => Promise<void> } | undefined;
};

type WorkBillingPartiesFormProps = Omit<WorkBillingPartiesDialogProps, 'open'>;

/**
 * Chooses who commissioned the work and who receives its invoice. Saving
 * copies the recipient's name and address onto the work; the previous choice
 * stays in its history.
 */
export function WorkBillingPartiesDialog({ open, ...props }: WorkBillingPartiesDialogProps) {
  return open ? <WorkBillingPartiesForm {...props} /> : null;
}

/** One opening: the pair starts from the current version, without an earlier refusal. */
function WorkBillingPartiesForm(props: WorkBillingPartiesFormProps) {
  const form = useBillingPartiesForm(props);
  const { isPending, parties } = form;
  return (
    <DialogLayout
      open
      onOpenChange={props.onOpenChange}
      size="form"
      showDescriptionOnPhone
      title="Auftraggeber und Rechnungsempfänger"
      description="Name und Anschrift des Rechnungsempfängers werden beim Speichern übernommen. Spätere Änderungen am Kunden ändern sie hier nicht."
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: () => void form.submit(),
          submit: { label: 'Speichern', pending: isPending },
          feedback: rereadFeedback(form.reread, props.workStale),
          // The pair counts as current only once the reread landed.
          error: form.reread.landed ? REREAD_LANDED : form.error,
          sections: [
            {
              fields: (
                <FormPair>
                  <Field
                    density="form"
                    label="Auftraggeber"
                    htmlFor={CLIENT_FIELD_ID}
                    required
                    error={parties.clientError}
                  >
                    <ClientSelectWithCreate
                      showIcon
                      id={CLIENT_FIELD_ID}
                      value={parties.client?.id ?? ''}
                      selectedClient={parties.client}
                      onValueChange={(_value, next) => parties.chooseClient(next)}
                      disabled={isPending}
                    />
                  </Field>
                  <div className="min-w-0 space-y-3">
                    <Field
                      density="form"
                      label="Rechnungsempfänger"
                      htmlFor={RECIPIENT_FIELD_ID}
                      required
                      error={parties.recipientError}
                      description="Zum Beispiel die Hausverwaltung, wenn sie die Rechnung bekommt."
                    >
                      <ClientSelectWithCreate
                        showIcon
                        id={RECIPIENT_FIELD_ID}
                        value={parties.recipient?.id ?? ''}
                        selectedClient={parties.recipient}
                        onValueChange={(_value, next) => parties.chooseRecipient(next)}
                        disabled={isPending}
                      />
                    </Field>
                    <SiteRecipientChoice
                      siteId={props.siteId}
                      chosenId={parties.recipient?.id ?? null}
                      onChoose={parties.chooseRecipient}
                      disabled={isPending}
                    />
                  </div>
                </FormPair>
              ),
            },
          ],
        },
      }}
    />
  );
}
