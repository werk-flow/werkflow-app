'use client';

import { Check, CircleAlert, TriangleAlert } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import type { CustomerDraft } from '@/lib/photo-cases/customer-draft';
import { CUSTOMER_TEXT_LIMITS } from '@/lib/photo-cases/customer-form';
import { describeSendFailure } from '@/lib/photo-cases/customer-messages';
import type { PhotoProgress } from '@/lib/photo-cases/photo-wishes';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { PHONE_KIND, POSTAL_CODE_KIND } from '@/lib/ui/forgiving-input';
import { inputKind, type InputKind } from '@/lib/ui/input-kind';
import { cn } from '@/lib/utils';
import { StepActions } from './guest-frame';
import { useFocusOnMain } from './use-focus-on-main';

/** The shared kind's rule in this page's words: its own sentence says „du“. */
const inOwnWords = (
  kind: InputKind,
  attributes: Parameters<typeof inputKind>[0],
  problem: string,
): InputKind =>
  inputKind(attributes, (text) => {
    const { value, invalid } = kind.normalize(text);
    return invalid ? { value, invalid: problem } : { value };
  });

const FIELDS = {
  street: { label: 'Straße und Hausnummer', autoComplete: 'street-address', kind: undefined },
  postalCode: {
    label: 'Postleitzahl',
    autoComplete: 'postal-code',
    kind: inOwnWords(POSTAL_CODE_KIND, { type: 'text', inputMode: 'numeric' }, 'Bitte fünf Ziffern.'),
  },
  city: { label: 'Ort', autoComplete: 'address-level2', kind: undefined },
  phone: {
    label: 'Telefon',
    autoComplete: 'tel',
    kind: inOwnWords(PHONE_KIND, { type: 'tel', inputMode: 'tel' }, 'Telefonnummer ist zu kurz.'),
  },
} as const;
type ContactField = keyof typeof FIELDS;
export type Contact = Record<ContactField, string>;

const MISSING: Contact = {
  street: 'Straße fehlt.',
  postalCode: 'Postleitzahl fehlt.',
  city: 'Ort fehlt.',
  phone: 'Telefonnummer fehlt.',
};

/** The text as it is sent: Enter sends it before the field, once left, would write it this way itself. */
const contactValue = (field: ContactField, text: string): { value: string; invalid?: string } =>
  FIELDS[field].kind?.normalize(text) ?? { value: text.trim() };

function contactProblem(field: ContactField, contact: Contact): string | undefined {
  const { value, invalid } = contactValue(field, contact[field]);
  return value ? invalid : MISSING[field];
}

const contactProblems = (contact: Contact): Record<ContactField, string | undefined> => ({
  street: contactProblem('street', contact),
  postalCode: contactProblem('postalCode', contact),
  city: contactProblem('city', contact),
  phone: contactProblem('phone', contact),
});

/** Every field as it is sent. */
const contactOf = (contact: Contact): Contact => ({
  street: contactValue('street', contact.street).value,
  postalCode: contactValue('postalCode', contact.postalCode).value,
  city: contactValue('city', contact.city).value,
  phone: contactValue('phone', contact.phone).value,
});

/** A photo the customer may take again before sending. */
export type PhotoRequest = { title: string; text: string; onShow: () => void };
export type PhotoLine = { title: string; progress: PhotoProgress; onShow: () => void };

const PHOTO_WORDS: Readonly<Record<PhotoProgress, string>> = {
  uploading: 'wird noch übertragen.',
  stored: 'ist jetzt da.',
  failed: 'ist nicht angekommen.',
  removing: 'wird noch entfernt.',
  undeleted: 'ist noch nicht entfernt.',
  none: 'ist entfernt.',
};
const UPLOAD_STATES: readonly PhotoProgress[] = ['uploading', 'stored', 'failed'];
const REMOVAL_STATES: readonly PhotoProgress[] = ['removing', 'undeleted', 'none'];

/** Keeps the room of every text its place can hold, so another text moves nothing. */
export function RoomFor({ texts, children }: { texts: ReactNode; children: ReactNode }) {
  return (
    <div className="grid text-sm">
      <div aria-hidden="true" className="invisible col-start-1 row-start-1 grid">
        {texts}
      </div>
      {children}
    </div>
  );
}

/** The sentences of an upload share one text edge: the place of the icon stays while it still runs. */
function PhotoSentence({ title, progress }: { title: string; progress: PhotoProgress }) {
  return (
    <p
      className={cn(
        'col-start-1 row-start-1 flex items-start gap-2',
        progress === 'failed' && 'text-destructive',
      )}
    >
      {UPLOAD_STATES.includes(progress) && (
        <span aria-hidden="true" className="mt-0.5 size-4 shrink-0">
          {progress === 'stored' && <Check className="size-4 text-success" />}
          {progress === 'failed' && <CircleAlert className="size-4" />}
        </span>
      )}
      {`Das Foto „${title}“ ${PHOTO_WORDS[progress]}`}
    </p>
  );
}

function ShowPhoto({
  title,
  disabled,
  onShow,
}: Pick<PhotoRequest, 'title' | 'onShow'> & { disabled: boolean }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={`Zum Foto ${title}`}
      disabled={disabled}
      onClick={onShow}
    >
      Zum Foto
    </Button>
  );
}

/** Photos whose check asked for a better one after the customer had gone on. */
function PhotoRequests({ requests, disabled }: { requests: readonly PhotoRequest[]; disabled: boolean }) {
  return requests.map(({ title, text, onShow }) => (
    <div key={title} className="flex flex-col items-start gap-2">
      <p className="flex gap-2 text-sm">
        <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning-text" />
        {text}
      </p>
      <ShowPhoto title={title} disabled={disabled} onShow={onShow} />
    </div>
  ));
}

/** Where one photo stands, with the way back to it. */
function PhotoLineNotice({ line, disabled }: { line: PhotoLine; disabled: boolean }) {
  const { title, progress, onShow } = line;
  const states = UPLOAD_STATES.includes(progress) ? UPLOAD_STATES : REMOVAL_STATES;
  return (
    <div className="flex flex-col items-start gap-2">
      <RoomFor
        texts={states.map((state) => (
          <PhotoSentence key={state} title={title} progress={state} />
        ))}
      >
        <PhotoSentence title={title} progress={progress} />
      </RoomFor>
      <ShowPhoto title={title} disabled={disabled} onShow={onShow} />
    </div>
  );
}

/** The longest text its place can hold. */
const LONGEST_REASON = describeSendFailure('unavailable');

/**
 * What the last press started, in one live region: the press is announced once, then each result. The place of the
 * notice stays when its text ends, so nothing moves when the buttons unlock.
 */
function SendProgress({
  lines,
  notice,
  isPending,
  error,
}: {
  lines: readonly PhotoLine[];
  notice: string | null;
  isPending: boolean;
  error: string | null;
}) {
  return (
    <div aria-live="polite" className="space-y-4 transition-none">
      {lines.map((line) => (
        <PhotoLineNotice key={line.title} line={line} disabled={isPending} />
      ))}
      {notice !== null && (
        <RoomFor texts={<p className="col-start-1 row-start-1">{LONGEST_REASON}</p>}>
          {error ? (
            <ErrorText className="col-start-1 row-start-1">{error}</ErrorText>
          ) : (
            notice && <p className="col-start-1 row-start-1">{notice}</p>
          )}
        </RoomFor>
      )}
    </div>
  );
}

function ContactInput({
  name,
  value,
  problem,
  disabled,
  onChange,
}: {
  name: ContactField;
  value: string;
  problem: string | undefined;
  disabled: boolean;
  onChange: (changes: Partial<Contact>) => void;
}) {
  const { label, kind, autoComplete } = FIELDS[name];
  return (
    <Field density="form" label={label} htmlFor={name} error={problem}>
      <Input
        kind={kind}
        autoComplete={autoComplete}
        value={value}
        maxLength={CUSTOMER_TEXT_LIMITS[name]}
        disabled={disabled}
        onChange={(event) => onChange({ [name]: event.target.value })}
      />
    </Field>
  );
}

function ContactFields({
  contact,
  problems,
  disabled,
  onChange,
}: {
  contact: Contact;
  problems: Partial<Record<ContactField, string | undefined>>;
  disabled: boolean;
  onChange: (changes: Partial<Contact>) => void;
}) {
  const field = (name: ContactField) => (
    <ContactInput
      name={name}
      value={contact[name]}
      problem={problems[name]}
      disabled={disabled}
      onChange={onChange}
    />
  );
  return (
    <>
      {field('street')}
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3">
        {field('postalCode')}
        {field('city')}
      </div>
      {field('phone')}
    </>
  );
}

/** Address and phone. A press names each gap, also a photo that did not arrive; „Trotzdem senden“ then sends the rest. */
export function ContactStep({
  draft,
  requests,
  lines,
  notice,
  isPending,
  error,
  onChange,
  onPress,
  onBack,
}: {
  draft: CustomerDraft;
  requests: readonly PhotoRequest[];
  /** The photos that were not settled at the last press. */
  lines: readonly PhotoLine[];
  /** What becomes of the entry. Null when nothing needs the place, '' when only the place is kept. */
  notice: string | null;
  isPending: boolean;
  error: string | null;
  onChange: (changes: Partial<Contact>) => void;
  /** `contact` is null while a field has a gap. `anyway` leaves behind what was named. */
  onPress: (contact: Contact | null, anyway: boolean) => void;
  onBack: () => void;
}) {
  const [attempted, setAttempted] = useState(false);
  const main = useFocusOnMain(isPending);
  const problems = contactProblems(draft);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setAttempted(true);
    onPress(focusFirstInvalidField(problems) ? null : contactOf(draft), false);
  };
  // From the press on, not only once a photo is lost: it would push „Zurück“ away under the finger.
  const incomplete =
    lines.some(({ progress }) => UPLOAD_STATES.includes(progress)) || Object.values(problems).some(Boolean);
  return (
    <form noValidate onSubmit={submit} className="space-y-4">
      <PhotoRequests requests={requests} disabled={isPending} />
      <ContactFields
        contact={draft}
        problems={attempted ? problems : {}}
        disabled={isPending}
        onChange={onChange}
      />
      <div className={notice !== null ? 'space-y-4' : undefined}>
        <SendProgress lines={lines} notice={notice} isPending={isPending} error={error} />
        <StepActions>
          <Button
            ref={main}
            type="submit"
            size="form-submit"
            // Beside each other the buttons keep their places when the spinner comes and goes.
            className="min-w-32"
            pending={isPending}
          >
            Absenden
          </Button>
          {attempted && incomplete && (
            <Button
              type="button"
              variant="outline"
              size="form-submit"
              disabled={isPending}
              onClick={() => onPress(contactOf(draft), true)}
            >
              Trotzdem senden
            </Button>
          )}
          <Button type="button" variant="ghost" size="form-submit" disabled={isPending} onClick={onBack}>
            Zurück
          </Button>
        </StepActions>
      </div>
    </form>
  );
}
