'use client';

import { Mail, Stamp } from 'lucide-react';
import { useRef, useState, type ReactElement } from 'react';

import {
  DeliveryEntryList,
  type DeliveryEmptyCopy,
  type RetryDelivery,
} from '@/components/delivery/delivery-entry-list';
import { DeliveryRowSkeleton } from '@/components/delivery/delivery-row-skeleton';
import { MailFields, mailErrors, sendBanner, waitingField } from '@/components/delivery/mail-fields';
import {
  useDeliverySteps,
  type DeliveryRead,
  type ShownSends,
} from '@/components/delivery/use-delivery-steps';
import { CHANGED_ID, openerId, useStepFocus, type Step } from '@/components/delivery/use-step-focus';
import { FormBody } from '@/components/shared/form-body';
import { useBanner } from '@/components/ui/banner';
import { Button, BUTTON_WIDTH } from '@/components/ui/button';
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
import { SectionError } from '@/components/ui/section-error';
import { useClientRead } from '@/hooks/use-client-read';
import { usePayloadAttemptKey, type PayloadAttemptKey } from '@/hooks/use-payload-attempt-key';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { ActionResult } from '@/lib/action-result';
import {
  DELIVERY_LIMITS,
  type DeliveryMailDefaults,
  type DeliveryState,
  type DeliveryView,
} from '@/lib/delivery/delivery-types';
import { priorEmailAdvice } from '@/lib/delivery/failure-advice';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { cn } from '@/lib/utils';

// „Versand“ of one filed document through E2c's delivery (lib/delivery/):
// its sends with their state, „Erneut senden“ for a failed one, „Per E-Mail
// senden“ with the filed PDF, and „Als manuell versendet markieren“ where the
// host records manual sends. One dialog with its steps, so no dialog opens
// over another. Each host binds its actions to its document and names its
// words; a document that takes no further send lists its sends read-only.

const SEND_FAILED = 'Die E-Mail konnte nicht versendet werden. Bitte versuche es erneut.';
const RECORD_FAILED = 'Der Versand konnte nicht vermerkt werden. Bitte versuche es erneut.';

type SendOutcome = ActionResult<{ state: DeliveryState; failureCode: string | null }>;

/** The host's send of its document, bound to it: one filled form under one attempt key. */
type SendEmail = (
  input: DeliveryMailDefaults & { attemptKey: string; shownAttempts: number },
) => Promise<SendOutcome>;

/** The host's record of a send by post or by hand, bound to its document. */
type RecordManual = (input: {
  attemptKey: string;
  note: string;
  shownAttempts: number;
}) => Promise<ActionResult>;

export type DocumentDeliveryHost = {
  /** The dialog's title, such as „Servicebericht versenden“. */
  title: string;
  /** The document as the description starts, such as „12.11.2037 · WP-0004“. */
  label: string;
  /** The document as a banner names it, such as „Der Servicebericht“. */
  documentName: string;
  /** What each step says below the label. */
  descriptions: { overview: string; email: string; manual?: string };
  empty: DeliveryEmptyCopy;
  /** The sentences of the host's refusal codes, beside lib/delivery/'s own. */
  failures: Readonly<Record<string, string>>;
  /** What a failed read of the sends says. */
  loadFailure: string;
  /** Reads the sends and the email's proposal; `readKey` names what it reads. */
  read: (signal: AbortSignal) => Promise<ActionResult<{ delivery: DeliveryView }>>;
  readKey: readonly (string | number)[];
  /** Why the document takes no further send; its sends are then listed read-only. */
  closed?: string;
};

/** A step's action, owned by the dialog so it stays open while the request runs. */
type StepAction<Action extends (...args: never[]) => Promise<unknown>> = {
  run: Action;
  isPending: boolean;
};

const NO_MANUAL: RecordManual = async () => ({ success: false, error: 'not_authorized' });

/** The manual step's note and its attempt key, kept by the dialog until the record is confirmed. */
type NoteDraft = { value: string; set: (note: string) => void; attempt: PayloadAttemptKey };

/** What the server stores of an email, trimmed as it trims it. */
const mailPayload = (form: DeliveryMailDefaults) =>
  JSON.stringify([form.recipient.trim(), form.subject.trim(), form.text.trim()]);

/**
 * The email step: the filed PDF to one recipient, once per filled form. The
 * dialog keeps the form and its attempt key, so a send the provider refused
 * returns to the sends, where „Erneut senden“ repeats it, and a new email
 * starts from what the office typed.
 */
function EmailStep({
  host,
  action,
  form,
  setForm,
  attempt,
  sends,
  sentBefore,
  onDone,
  onBack,
}: {
  host: DocumentDeliveryHost;
  action: StepAction<SendEmail>;
  form: DeliveryMailDefaults;
  setForm: (form: DeliveryMailDefaults) => void;
  attempt: PayloadAttemptKey;
  sends: ShownSends;
  /** What the recipient may already have. It scrolls with the fields, so a short screen keeps room for them. */
  sentBefore: string | null;
  /** The send's answer: one that went out closes the dialog, a failure returns to the sends. */
  onDone: (state: DeliveryState) => void;
  onBack: () => void;
}): ReactElement {
  const { showBanner } = useBanner();
  const { run, isPending } = action;
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errors = attempted ? mailErrors(form) : {};
  const change = (patch: Partial<DeliveryMailDefaults>) => setForm({ ...form, ...patch });
  const submit = async () => {
    setAttempted(true);
    if (focusFirstInvalidField(mailErrors(form))) return;
    setError(null);
    const attemptKey = attempt.keyFor(mailPayload(form));
    const result = await run({ attemptKey, shownAttempts: sends.attempts, ...form }).catch(() => null);
    if (!result) return setError(SEND_FAILED);
    if (!result.success && result.error === 'deliveries_changed') {
      // An untouched form too: the sends are read again, and the next press must not go to another recipient.
      setForm(form);
      return sends.onRefused();
    }
    if (!result.success) return setError(describeFailure(result.error, host.failures, SEND_FAILED));
    attempt.settle();
    showBanner(sendBanner(result, host.documentName, form.recipient.trim()));
    onDone(result.state);
  };
  return (
    <FormBody
      dialog={{ fullSubmit: true, secondaryAction: <BackButton disabled={isPending} onClick={onBack} /> }}
      state={{
        kind: 'ready',
        sections: [
          {
            fields: (
              <MailFields
                density="form"
                form={form}
                errors={errors}
                change={change}
                sentBefore={sentBefore}
                waiting={isPending}
              />
            ),
          },
        ],
        onSubmit: () => void submit(),
        submit: { label: sends.again ? 'Trotzdem senden' : 'Senden', pending: isPending },
        error,
      }}
    />
  );
}

/** Back to the sends. The typed mail or note stays. */
function BackButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }): ReactElement {
  return (
    <Button
      type="button"
      variant="ghost"
      className={BUTTON_WIDTH['form-submit']}
      disabled={disabled}
      onClick={onClick}
    >
      Zurück
    </Button>
  );
}

/** The manual step: the office sent the document itself; WerkFlow sends nothing. */
function ManualStep({
  host,
  action,
  note,
  sends,
  onDone,
  onBack,
}: {
  host: DocumentDeliveryHost;
  action: StepAction<RecordManual>;
  note: NoteDraft;
  sends: ShownSends;
  onDone: () => void;
  onBack: () => void;
}): ReactElement {
  const { showBanner } = useBanner();
  const { run, isPending } = action;
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setError(null);
    const attemptKey = note.attempt.keyFor(note.value.trim());
    const result = await run({ attemptKey, shownAttempts: sends.attempts, note: note.value }).catch(
      () => null,
    );
    if (!result) return setError(RECORD_FAILED);
    if (!result.success && result.error === 'deliveries_changed') return sends.onRefused();
    if (!result.success) return setError(describeFailure(result.error, host.failures, RECORD_FAILED));
    showBanner({ variant: 'success', message: `${host.documentName} ist als manuell versendet vermerkt.` });
    onDone();
  };
  return (
    <FormBody
      dialog={{ fullSubmit: true, secondaryAction: <BackButton disabled={isPending} onClick={onBack} /> }}
      state={{
        kind: 'ready',
        sections: [
          {
            fields: (
              <Field
                density="form"
                label="Notiz (optional)"
                htmlFor="delivery-note"
                description="Zum Beispiel „per Post am 21.11.“"
              >
                <Input
                  {...waitingField(isPending)}
                  value={note.value}
                  onChange={(event) => note.set(event.target.value)}
                  maxLength={DELIVERY_LIMITS.note}
                />
              </Field>
            ),
          },
        ],
        onSubmit: () => void submit(),
        submit: {
          label: sends.again ? 'Trotzdem vermerken' : 'Als versendet markieren',
          pending: isPending,
        },
        error,
      }}
    />
  );
}

/**
 * The sends of the document, or its read's skeleton, and the ways to send
 * it. A failed read shows with its retry, also beside the rows it read
 * before; a new send waits for a current read and for a running retry.
 */
function OverviewStep({
  host,
  read,
  retry,
  retrying,
  recordsManual,
  changed,
  onClose,
  onStep,
}: {
  host: DocumentDeliveryHost;
  read: DeliveryRead;
  retry: RetryDelivery;
  retrying: boolean;
  recordsManual: boolean;
  /** A send was refused, or its step closed again, because of sends the office had not seen. */
  changed: boolean;
  onClose: () => void;
  onStep: (step: Step) => void;
}): ReactElement {
  const delivery = read.data?.delivery;
  const current = Boolean(delivery) && !read.loading && !read.failure && !retrying;
  const open = !host.closed;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <DialogBody className="space-y-3 pb-5" aria-busy={read.loading || undefined}>
        {changed && (
          <div id={CHANGED_ID} tabIndex={-1} className="outline-none">
            <ErrorText>{describeFailure('deliveries_changed', host.failures, SEND_FAILED)}</ErrorText>
          </div>
        )}
        {read.failure && <SectionError failure={read.failure} />}
        {open && delivery && !delivery.defaults && !read.failure && (
          <SectionError
            title="Die Vorschläge für die E-Mail konnten nicht geladen werden"
            onRetry={read.reload}
            retryPending={read.loading}
          />
        )}
        {delivery ? (
          <DeliveryEntryList
            list={delivery.list}
            empty={host.empty}
            host={
              open ? { retry, stale: !current, failureMessages: host.failures, onChange: read.reload } : null
            }
          />
        ) : (
          !read.failure && <DeliveryRowSkeleton />
        )}
      </DialogBody>
      <OverviewActions
        retrying={retrying}
        manual={open && recordsManual ? { disabled: !current } : null}
        email={open ? { disabled: !current || !delivery?.defaults } : null}
        onClose={onClose}
        onStep={onStep}
      />
    </div>
  );
}

/** The way out and the ways to send; `null` where the document or its host offers none. */
function OverviewActions({
  retrying,
  manual,
  email,
  onClose,
  onStep,
}: {
  retrying: boolean;
  manual: { disabled: boolean } | null;
  email: { disabled: boolean } | null;
  onClose: () => void;
  onStep: (step: Step) => void;
}): ReactElement {
  return (
    // On a phone the X closes the dialog, as in every form dialog, so a read-only list has no footer there.
    <div className={cn('mt-1 shrink-0 border-t pt-4', !manual && !email && 'max-md:hidden')}>
      <DialogFooter data-pattern-region="actions">
        <Button type="button" variant="ghost" className="max-md:hidden" disabled={retrying} onClick={onClose}>
          Schließen
        </Button>
        {manual && (
          <Button
            id={openerId('manual')}
            type="button"
            variant="outline"
            className={BUTTON_WIDTH['form-submit']}
            disabled={manual.disabled}
            onClick={() => onStep('manual')}
          >
            <Stamp className="size-4" />
            Als manuell versendet markieren
          </Button>
        )}
        {email && (
          <Button
            id={openerId('email')}
            type="button"
            size="form-submit"
            disabled={email.disabled}
            onClick={() => onStep('email')}
          >
            <Mail className="size-4" />
            Per E-Mail senden
          </Button>
        )}
      </DialogFooter>
    </div>
  );
}

/**
 * What the office typed and the attempt key of each pressed send, kept by the
 * dialog across its steps until the server confirms them.
 */
function useDeliveryDrafts() {
  const [draft, setDraft] = useState<DeliveryMailDefaults | null>(null);
  const emailAttempt = usePayloadAttemptKey();
  const [note, setNote] = useState('');
  const noteDraft: NoteDraft = { value: note, set: setNote, attempt: usePayloadAttemptKey() };
  return { draft, setDraft, emailAttempt, noteDraft };
}

/**
 * The dialog. The host's actions are bound to its document: `send` one filled
 * form under its attempt key, `retry` a failed delivery, and `manual`, where
 * the host records sends by post, that record.
 */
export function DocumentDeliveryDialog({
  host,
  send,
  retry,
  manual,
  onClose,
}: {
  host: DocumentDeliveryHost;
  send: SendEmail;
  retry: RetryDelivery;
  manual?: RecordManual;
  onClose: () => void;
}): ReactElement {
  const { draft, setDraft, emailAttempt, noteDraft } = useDeliveryDrafts();
  // Each prop is called inside its owner hook, so its press shows pending in its first frame.
  const sending = useServerAction((input: Parameters<SendEmail>[0]) => send(input));
  const recording = useServerAction((input: Parameters<RecordManual>[0]) =>
    manual ? manual(input) : NO_MANUAL(input),
  );
  const retrying = useServerAction((input: Parameters<RetryDelivery>[0]) => retry(input));
  const read = useClientRead({
    read: host.read,
    deps: host.readKey,
    failureMessage: (code) => describeFailure(code, host.failures, host.loadFailure),
  });
  const delivery = read.data?.delivery;
  const steps = useDeliverySteps(read);
  const { step } = steps;
  // Success closes the dialog and its Banner confirms.
  const sent = (state: DeliveryState) => (state === 'failed' ? steps.onFailed() : onClose());
  const pending = sending.isPending || recording.isPending || retrying.isPending;
  // The email step opens on a current read of the sends, so its note of an earlier email is current too.
  const defaults = !read.loading && !read.failure ? delivery?.defaults : null;
  const shown: Step =
    host.closed || (step === 'email' && !defaults) || (step === 'manual' && !manual) ? 'overview' : step;
  const frameRef = useRef<HTMLDivElement>(null);
  useStepFocus(frameRef, shown, step, pending || read.loading);
  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()} pending={pending}>
      <DialogContent ref={frameRef} data-pattern="dialog" size="form">
        <DialogHeader data-pattern-region="header" className="text-left">
          <DialogTitle className="pr-8">{host.title}</DialogTitle>
          <DialogDescription>
            {host.label}. {host.closed ?? host.descriptions[shown] ?? host.descriptions.overview}
          </DialogDescription>
        </DialogHeader>
        {shown === 'email' && defaults ? (
          <EmailStep
            host={host}
            action={sending}
            form={draft ?? defaults}
            setForm={setDraft}
            attempt={emailAttempt}
            sends={steps.sends}
            sentBefore={priorEmailAdvice(delivery?.list.entries ?? [])}
            onDone={sent}
            onBack={steps.back}
          />
        ) : shown === 'manual' ? (
          <ManualStep
            host={host}
            action={recording}
            note={noteDraft}
            sends={steps.sends}
            onDone={onClose}
            onBack={steps.back}
          />
        ) : (
          <OverviewStep
            host={host}
            read={read}
            retry={retrying.run}
            retrying={retrying.isPending}
            recordsManual={manual !== undefined}
            changed={steps.changed}
            onClose={onClose}
            onStep={steps.openStep}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
