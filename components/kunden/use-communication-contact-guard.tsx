'use client';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { useBanner } from '@/components/ui/banner';
import { useBusyIds } from '@/hooks/use-busy-id';
import { usePayloadAttemptKey, type PayloadAttemptKey } from '@/hooks/use-payload-attempt-key';
import { usePendingTask } from '@/hooks/use-server-action';
import { useEffect, useRef, useState } from 'react';
import { CircleAlert } from 'lucide-react';

import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import {
  evaluateCustomerCommunicationGuidance,
  recordCustomerCommunicationException,
} from '@/lib/customer-relationships/actions';
import type { CommunicationChannel, CommunicationWarningCode } from '@/lib/customer-relationships/types';
import { loadDocument } from '@/lib/navigation/document-load';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { ANSWER_LOST } from '@werkflow/copy/action-messages';

const WARNING_TEXT: Record<CommunicationWarningCode, string> = {
  do_not_contact: 'Für diesen Kunden ist ein Nicht-kontaktieren-Hinweis hinterlegt.',
  wrong_contact: 'Ein anderer Ansprechpartner ist als bevorzugter Kontakt hinterlegt.',
  disallowed_channel: 'Dieser Kontaktweg ist für Termin- und Servicekontakte als nicht erlaubt hinterlegt.',
};

const CONTACT_LINK_INVALID = 'Der Kontaktlink ist ungültig.';

type PendingContact = {
  /** Null is the customer itself: its own number, no Ansprechpartner. */
  contactId: string | null;
  contactName: string;
  channel: Extract<CommunicationChannel, 'phone' | 'email'>;
  href: string;
  warnings: CommunicationWarningCode[];
};

function isAllowedContactHref(channel: PendingContact['channel'], href: string): boolean {
  try {
    const url = new URL(href);
    return url.protocol === (channel === 'phone' ? 'tel:' : 'mailto:');
  } catch {
    return false;
  }
}

/**
 * Re-evaluates on the server at contact time, so a stale tab cannot skip a preference or do-not-contact
 * warning that was just added elsewhere. Without an answer there are no warnings to read, only the failure.
 */
async function checkContact(
  clientId: string,
  input: Pick<PendingContact, 'contactId' | 'channel' | 'href'>,
): Promise<{ warnings: CommunicationWarningCode[] } | { failure: string }> {
  if (!isAllowedContactHref(input.channel, input.href)) return { failure: CONTACT_LINK_INVALID };
  const result = await evaluateCustomerCommunicationGuidance(clientId, {
    contactId: input.contactId,
    channel: input.channel,
    purpose: 'appointment_service',
  }).catch(() => null);
  if (result?.success) return { warnings: result.data.warnings };
  return { failure: result ? 'Die Kontaktvorgaben konnten nicht geprüft werden.' : ANSWER_LOST };
}

interface RecordExceptionAndContactInput {
  clientId: string;
  pendingContact: PendingContact;
  reason: string;
  attempt: PayloadAttemptKey;
  /** Closes the guard right before the contact link opens. False once the customer left the screen: no link opens then. */
  onContacting: () => boolean;
}

/** Documents the reasoned exception, then opens the contact link. Answers why it did not, for the open guard. */
async function recordExceptionAndContact({
  clientId,
  pendingContact,
  reason,
  attempt,
  onContacting,
}: RecordExceptionAndContactInput): Promise<string | null> {
  const { contactId, channel } = pendingContact;
  const result = await recordCustomerCommunicationException(clientId, {
    contactId,
    channel,
    purpose: 'appointment_service',
    reason,
    attemptKey: attempt.keyFor(JSON.stringify([contactId, channel, reason.trim()])),
  }).catch(() => null);
  if (!result) return ANSWER_LOST;
  if (!result.success) return 'Die begründete Ausnahme konnte nicht dokumentiert werden.';
  const href = pendingContact.href;
  if (!isAllowedContactHref(channel, href)) return CONTACT_LINK_INVALID;
  attempt.settle();
  if (onContacting()) loadDocument(href);
  return null;
}

/** The reason as typed, and why it is not saved yet. */
type ExceptionDraft = { reason: string; reasonError?: string | undefined; failure?: string | null };

const EMPTY_EXCEPTION: ExceptionDraft = { reason: '' };

interface ContactGuardWarningsAndReasonProps {
  warnings: CommunicationWarningCode[];
  reason: string;
  reasonError: string | undefined;
  onReasonChange: (reason: string) => void;
}

/** The warnings the server found and the required reason for contacting anyway. */
function ContactGuardWarningsAndReason({
  warnings,
  reason,
  reasonError,
  onReasonChange,
}: ContactGuardWarningsAndReasonProps) {
  return (
    <>
      <ul className="space-y-2 rounded-lg bg-panel p-3 text-sm">
        {warnings.map((warning) => (
          <li key={warning} className="flex gap-2">
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
            {WARNING_TEXT[warning]}
          </li>
        ))}
      </ul>
      <Field
        density="form"
        label="Begründung für die Ausnahme"
        htmlFor="contact-exception-reason"
        required
        error={reasonError}
      >
        <Textarea
          value={reason}
          onChange={(event) => onReasonChange(event.target.value)}
          placeholder="Warum ist dieser Kontakt im konkreten Fall erforderlich?"
          maxLength={1000}
        />
      </Field>
    </>
  );
}

/** False once the customer left the screen: a late answer then calls nobody, as another one may stand there. */
function useShown() {
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  return shown;
}

export function useCommunicationContactGuard({ clientId }: { clientId: string }) {
  const { showBanner } = useBanner();
  const [pendingContact, setPendingContact] = useState<PendingContact | null>(null);
  const [exception, setException] = useState<ExceptionDraft>(EMPTY_EXCEPTION);
  // One key per typed exception, until a contact opens: a repeat after a lost answer adds no second
  // history entry, also from a guard opened again. Only the last sent exception keeps its key, so one
  // repeated after another exception, an opened contact or a reload is recorded again.
  const attempt = usePayloadAttemptKey();
  const { run: runGuardTask, isPending } = usePendingTask();
  // The server check runs on the link click itself; the caller shows the
  // spinner beside that contact so the click visibly did something. The
  // customer's own number and e-mail stand on two lines, each with its channel as id.
  const { run: runCheck, isBusy: isCheckingContact } = useBusyIds();
  const shown = useShown();

  function requestContact(input: Omit<PendingContact, 'warnings'>) {
    void runCheck(input.contactId ?? input.channel, async () => {
      const checked = await checkContact(clientId, input);
      if (!shown.current) return;
      if ('failure' in checked) {
        showBanner({ variant: 'error', message: checked.failure });
        return;
      }
      if (checked.warnings.length === 0) {
        attempt.settle();
        loadDocument(input.href);
        return;
      }
      setException(EMPTY_EXCEPTION);
      setPendingContact({ ...input, warnings: checked.warnings });
    });
  }

  function continueWithException() {
    if (!pendingContact) return;
    const { reason } = exception;
    const reasonError = reason.trim() ? undefined : 'Bitte begründe die Ausnahme.';
    setException({ reason, reasonError });
    if (focusFirstInvalidField({ 'contact-exception-reason': reasonError })) return;
    void runGuardTask(async () => {
      const failure = await recordExceptionAndContact({
        clientId,
        pendingContact,
        reason,
        attempt,
        onContacting: () => {
          setPendingContact(null);
          return shown.current;
        },
      });
      setException((current) => ({ ...current, failure }));
    });
  }

  const dialog = pendingContact && (
    <DialogLayout
      open
      onOpenChange={(open) => !open && setPendingContact(null)}
      title="Kontaktvorgabe prüfen"
      description={`Prüfe den Kontakt zu ${pendingContact.contactName}, bevor du fortfährst. WerkFlow entscheidet nicht über die rechtliche Zulässigkeit.`}
      showDescriptionOnPhone
      size="form"
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: continueWithException,
          submit: { label: 'Begründet fortfahren', pending: isPending },
          error: exception.failure ?? null,
          sections: [
            {
              fields: (
                <ContactGuardWarningsAndReason
                  warnings={pendingContact.warnings}
                  reason={exception.reason}
                  reasonError={exception.reasonError}
                  onReasonChange={(reason) =>
                    setException((current) => ({ ...current, reason, reasonError: undefined }))
                  }
                />
              ),
            },
          ],
        },
      }}
    />
  );

  return { requestContact, isCheckingContact, dialog };
}
