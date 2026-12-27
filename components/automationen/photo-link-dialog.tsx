'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useServerAction } from '@/hooks/use-server-action';
import {
  createPhotoCase,
  issuePhotoCaseLink,
  type CreatePhotoCaseInput,
  type IssuedPhotoLink,
  type PhotoCaseLinkInput,
} from '@/lib/photo-cases/actions';
import type { FurtherRequest } from '@/lib/photo-cases/case-page';
import { WANTED_TEXT_LIMIT } from '@/lib/photo-cases/further-request';
import type { PhotoCaseListEntry } from '@/lib/photo-cases/list-page';
import { PHOTO_CASE_REFUSALS, PHOTO_LINK_FAILED } from '@/lib/photo-cases/messages';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { PHONE_KIND } from '@/lib/ui/forgiving-input';
import { describeFailure } from '@werkflow/copy/action-messages';
import { PhotoLinkShare } from './photo-link-share';

type Issued = { link: IssuedPhotoLink; customerName: string; customerPhone: string | null };
type IssueAnswer = Awaited<ReturnType<typeof createPhotoCase>>;

/** What the dialog shows: the form of a new customer, a further link on its way, or a link to hand on. */
export type PhotoLinkStep =
  | { kind: 'form' }
  | { kind: 'issuing' | 'failed'; entry: PhotoCaseListEntry; error?: string }
  | ({ kind: 'issued' } & Issued);

const NAME_FIELD = 'photo-link-name';
const PHONE_FIELD = 'photo-link-phone';
const WANTED_FIELD = 'photo-link-wanted';

const answered = (request: Promise<IssueAnswer>): Promise<IssueAnswer> =>
  request.catch(() => ({ success: false, error: 'unexpected_error' }) as const);
const failureWords = (error: string) => describeFailure(error, PHOTO_CASE_REFUSALS, PHOTO_LINK_FAILED);

async function issued(request: Promise<IssueAnswer>): Promise<IssuedPhotoLink | string> {
  const answer = await answered(request);
  return answer.success ? answer.link : failureWords(answer.error);
}

/** The request of this attempt was saved once and has ended since, so only a new attempt can ask again. */
const ENDED_ATTEMPT: ReadonlySet<string> = new Set(['photo_case_changed', 'photo_case_received']);

/** Opens the dialog for a new customer or, at the press, asks for a customer's further link. */
export function usePhotoLinkDialog(organizationId: string) {
  const [step, setStep] = useState<PhotoLinkStep | null>(null);
  const { run } = useServerAction((input: PhotoCaseLinkInput) => issued(issuePhotoCaseLink(input)));
  return {
    step,
    close: () => setStep(null),
    openForm: () => setStep({ kind: 'form' }),
    show: (next: Issued) => setStep({ kind: 'issued', ...next }),
    issueFurther: async (entry: PhotoCaseListEntry) => {
      const asked: PhotoLinkStep = { kind: 'issuing', entry };
      setStep(asked);
      const answer = await run({ organizationId, caseId: entry.id });
      const next: PhotoLinkStep =
        typeof answer === 'string'
          ? { kind: 'failed', entry, error: answer }
          : { kind: 'issued', link: answer, ...entry };
      // The office may have closed the dialog, or asked for another customer's link, meanwhile.
      setStep((current) => (current === asked ? next : current));
    },
  };
}

/** The typed text as it is saved: Enter sends it before the field, once left, would write it this way itself. */
const savedText = ({ name, phone }: { name: string; phone: string }) => ({
  name: name.trim(),
  phone: PHONE_KIND.normalize(phone),
});

/** The name and the phone number of a new customer, and their save. */
function useNewCustomer(organizationId: string, onIssued: (issued: Issued) => void) {
  const [customer, setCustomer] = useState({ name: '', phone: '' });
  // One key per saved text: a repeat after a lost answer adds no second customer, a changed text is a new attempt.
  const [attemptKey, setAttemptKey] = useState(() => crypto.randomUUID());
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = useServerAction((input: CreatePhotoCaseInput) => issued(createPhotoCase(input)));
  const { name, phone } = savedText(customer);
  const nameError = name ? undefined : 'Bitte gib einen Namen ein.';
  const phoneError = phone.invalid;
  return {
    customer,
    change: (changes: Partial<typeof customer>) => {
      const changed = { ...customer, ...changes };
      const next = savedText(changed);
      setCustomer(changed);
      if (next.name !== name || next.phone.value !== phone.value) setAttemptKey(crypto.randomUUID());
    },
    nameError: attempted ? nameError : undefined,
    phoneError: attempted ? phoneError : undefined,
    error,
    isPending,
    submit: async (event: FormEvent) => {
      event.preventDefault();
      setAttempted(true);
      if (nameError || phoneError) {
        focusFirstInvalidField({ [NAME_FIELD]: nameError, [PHONE_FIELD]: phoneError });
        return;
      }
      setError(null);
      const answer = await run({
        organizationId,
        attemptKey,
        customerName: name,
        customerPhone: phone.value,
      });
      if (typeof answer === 'string') setError(answer);
      else
        onIssued({
          link: answer,
          customerName: name,
          customerPhone: phone.value || null,
        });
    },
  };
}

/** „Neuer Link“: who the link is for. The number only fills in WhatsApp's and the SMS's recipient. */
export function NewPhotoLinkDialog({
  organizationId,
  onClose,
  onIssued,
}: {
  organizationId: string;
  onClose: () => void;
  onIssued: (issued: Issued) => void;
}) {
  const form = useNewCustomer(organizationId, onIssued);
  return (
    <DialogLayout
      open
      onOpenChange={onClose}
      title="Neuer Link"
      description="Der Kunde schickt euch darüber Fotos, bevor jemand hinfährt."
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: form.submit,
          submit: { label: 'Link erstellen', pending: form.isPending },
          error: form.error,
          sections: [
            {
              fields: (
                <>
                  <Field density="form" label="Name" htmlFor={NAME_FIELD} required error={form.nameError}>
                    <Input
                      value={form.customer.name}
                      maxLength={200}
                      disabled={form.isPending}
                      onChange={(event) => form.change({ name: event.target.value })}
                    />
                  </Field>
                  <Field
                    density="form"
                    label="Handynummer"
                    htmlFor={PHONE_FIELD}
                    error={form.phoneError}
                    description="Damit öffnen WhatsApp und SMS gleich beim richtigen Kunden."
                  >
                    <Input
                      kind={PHONE_KIND}
                      value={form.customer.phone}
                      maxLength={100}
                      disabled={form.isPending}
                      onChange={(event) => form.change({ phone: event.target.value })}
                    />
                  </Field>
                </>
              ),
            },
          ],
        },
      }}
    />
  );
}

/** What a new request does to the open one, which may be another than when the dialog opened. */
function replacedWords(opened: FurtherRequest | null, replaced: FurtherRequest | null): string | undefined {
  if (replaced?.id === opened?.id)
    return replaced ? 'Die bisherige Anforderung wird damit ersetzt.' : undefined;
  return replaced
    ? `Inzwischen ist etwas anderes angefordert: „${replaced.wanted}“. Das wird damit ersetzt.`
    : 'Die bisherige Anforderung ist nicht mehr offen.';
}

/** What is missing in a case, and its save. `missing` is the open request the page shows, which this one replaces. */
function useMissing(
  organizationId: string,
  caseId: string,
  missing: FurtherRequest | null,
  onIssued: (link: IssuedPhotoLink) => void,
) {
  const [wanted, setWanted] = useState(missing?.wanted ?? '');
  // As in `useNewCustomer`: a repeat asks once, a changed text is a new attempt. So is the press after a refusal that
  // says something else is open now: it answers to what the dialog shows by then.
  const [attemptKey, setAttemptKey] = useState(() => crypto.randomUUID());
  const [attempted, setAttempted] = useState(false);
  const [opened] = useState(missing);
  const [seen, setSeen] = useState(missing);
  // The refusal's code: its words, and whether the Anfrage has ended, follow from it.
  const [failure, setFailure] = useState<string | null>(null);
  const { run, isPending } = useServerAction((input: PhotoCaseLinkInput) =>
    answered(issuePhotoCaseLink(input)),
  );
  // What came while the dialog was open refused the save once. The next press answers to what the page shows by then.
  const replaced = failure === null ? seen : missing;
  const invalid = wanted.trim() ? undefined : 'Gib an, was noch fehlt.';
  return {
    wanted,
    replacedWords: replacedWords(opened, replaced),
    failure: failure && failureWords(failure),
    refusedAsEnded: failure === 'photo_case_not_open',
    isPending,
    error: attempted ? invalid : undefined,
    change: (next: string) => {
      setWanted(next);
      if (next.trim() !== wanted.trim()) setAttemptKey(crypto.randomUUID());
    },
    submit: async (event: FormEvent) => {
      event.preventDefault();
      setAttempted(true);
      if (invalid) {
        focusFirstInvalidField({ [WANTED_FIELD]: invalid });
        return;
      }
      setSeen(replaced);
      setFailure(null);
      const answer = await run({
        organizationId,
        caseId,
        request: { attemptKey, wanted, replaces: replaced?.id ?? null },
      });
      if (answer.success) return onIssued(answer.link);
      setFailure(answer.error);
      if (ENDED_ATTEMPT.has(answer.error)) setAttemptKey(crypto.randomUUID());
    },
  };
}

/** „Noch etwas anfordern“: what the customer of a sent case should still send. */
export function AskCustomerDialog({
  organizationId,
  caseId,
  missing,
  askable,
  onClose,
  onIssued,
}: {
  organizationId: string;
  caseId: string;
  missing: FurtherRequest | null;
  /** False once somebody else ended the Anfrage: the typed text stays, and nothing can be asked any more. */
  askable: boolean;
  onClose: () => void;
  onIssued: (link: IssuedPhotoLink) => void;
}) {
  const form = useMissing(organizationId, caseId, missing, onIssued);
  // The refusal alone is enough: the refresh that brings the ended Anfrage may fail.
  const ended = (!askable || form.refusedAsEnded) && !form.isPending;
  return (
    <DialogLayout
      open
      onOpenChange={onClose}
      title="Noch etwas anfordern"
      description="Der Kunde bekommt einen neuen Link. Dort sieht er deinen Text und kann Fotos und eine Nachricht schicken."
      state={
        ended
          ? {
              kind: 'ready',
              content: (
                <div className="grid gap-4 text-sm">
                  <ErrorText>{PHOTO_CASE_REFUSALS.photo_case_not_open}</ErrorText>
                  <p className="whitespace-pre-wrap wrap-anywhere">{form.wanted}</p>
                </div>
              ),
            }
          : {
              kind: 'form',
              form: {
                kind: 'ready',
                onSubmit: form.submit,
                submit: { label: 'Link erstellen', pending: form.isPending },
                error: form.failure,
                sections: [
                  {
                    fields: (
                      <Field
                        density="form"
                        label="Was fehlt noch?"
                        htmlFor={WANTED_FIELD}
                        required
                        error={form.error}
                        description={form.replacedWords}
                      >
                        <Textarea
                          value={form.wanted}
                          maxLength={WANTED_TEXT_LIMIT}
                          placeholder="Zum Beispiel: ein Foto vom Typenschild der Heizung"
                          disabled={form.isPending}
                          onChange={(event) => form.change(event.target.value)}
                        />
                      </Field>
                    ),
                  },
                ],
              },
            }
      }
    />
  );
}

/** A further link on its way, its failure, or a link to hand on. */
export function PhotoLinkDialog({
  step,
  onClose,
  onRetry,
}: {
  step: Exclude<PhotoLinkStep, { kind: 'form' }>;
  onClose: () => void;
  onRetry: (entry: PhotoCaseListEntry) => void;
}) {
  const whatsApp = useRef<HTMLAnchorElement>(null);
  // A reminder replaces the loading state inside an already open dialog.
  useEffect(() => {
    if (step.kind === 'issued') whatsApp.current?.focus({ preventScroll: true });
  }, [step.kind]);
  const name = step.kind === 'issued' ? step.customerName : step.entry.customerName;
  return (
    <DialogLayout
      open
      onOpenChange={onClose}
      title={`Link für ${name}`}
      description="WerkFlow verschickt nichts. Du schickst die Nachricht selbst."
      state={
        step.kind === 'issued'
          ? {
              kind: 'ready',
              content: (
                <PhotoLinkShare whatsAppRef={whatsApp} link={step.link} customerPhone={step.customerPhone} />
              ),
            }
          : step.kind === 'failed'
            ? {
                kind: 'failed',
                message: 'Der Link konnte nicht erstellt werden',
                ...(step.error && { detail: step.error }),
                retry: () => onRetry(step.entry),
              }
            : { kind: 'loading' }
      }
    />
  );
}
