'use client';

import { useState, type FormEvent, type MouseEvent } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import type { CustomerDraft } from '@/lib/photo-cases/customer-draft';
import { CUSTOMER_TEXT_LIMITS } from '@/lib/photo-cases/customer-form';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { PHONE_KIND, POSTAL_CODE_KIND } from '@/lib/ui/forgiving-input';
import { inputKind, type InputKind } from '@/lib/ui/input-kind';
import { StepActions } from './guest-frame';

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
type Contact = Record<ContactField, string>;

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

/** Every field as it is sent. */
const contactOf = (contact: Contact): Contact => ({
  street: contactValue('street', contact.street).value,
  postalCode: contactValue('postalCode', contact.postalCode).value,
  city: contactValue('city', contact.city).value,
  phone: contactValue('phone', contact.phone).value,
});

type LostPhoto = { title: string; onShow: () => void };

/** Names a photo that did not arrive and leads back to it. */
function LostPhotoNotice({ photo, disabled }: { photo: LostPhoto; disabled: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ErrorText>Das Foto „{photo.title}“ ist nicht angekommen.</ErrorText>
      <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={photo.onShow}>
        Zum Foto
      </Button>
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

/** Leaving a field can show its sentence and push the buttons down, so the press would land beside its button. */
const keepFocus = (event: MouseEvent): void => event.preventDefault();

/** Address and phone. A gap, also a photo that did not arrive, is named once; „Trotzdem senden“ then sends the rest. */
export function ContactStep({
  draft,
  lostPhotos,
  onChange,
  onSend,
  onBack,
  isPending,
  error,
}: {
  draft: CustomerDraft;
  lostPhotos: readonly LostPhoto[];
  onChange: (changes: Partial<Contact>) => void;
  onSend: (contact: Contact, withoutLost: boolean) => void;
  onBack: () => void;
  isPending: boolean;
  error: string | null;
}) {
  const [attempted, setAttempted] = useState(false);
  const problems = {
    street: contactProblem('street', draft),
    postalCode: contactProblem('postalCode', draft),
    city: contactProblem('city', draft),
    phone: contactProblem('phone', draft),
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setAttempted(true);
    if (!focusFirstInvalidField(problems) && lostPhotos.length === 0) onSend(contactOf(draft), false);
  };
  const field = (name: ContactField) => (
    <ContactInput
      name={name}
      value={draft[name]}
      problem={attempted ? problems[name] : undefined}
      disabled={isPending}
      onChange={onChange}
    />
  );
  const incomplete = lostPhotos.length > 0 || Object.values(problems).some(Boolean);
  return (
    <form noValidate onSubmit={submit} className="space-y-4">
      {field('street')}
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3">
        {field('postalCode')}
        {field('city')}
      </div>
      {field('phone')}
      {attempted &&
        lostPhotos.map((photo) => <LostPhotoNotice key={photo.title} photo={photo} disabled={isPending} />)}
      <ErrorText>{error}</ErrorText>
      <StepActions>
        <Button type="submit" size="form-submit" pending={isPending} onMouseDown={keepFocus}>
          Absenden
        </Button>
        {attempted && incomplete && (
          <Button
            type="button"
            variant="outline"
            size="form-submit"
            disabled={isPending}
            onClick={() => onSend(contactOf(draft), true)}
          >
            Trotzdem senden
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="form-submit"
          disabled={isPending}
          onMouseDown={keepFocus}
          onClick={onBack}
        >
          Zurück
        </Button>
      </StepActions>
    </form>
  );
}
