'use client';

import { useState, type FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import type { CustomerDraft } from '@/lib/photo-cases/customer-draft';
import { CUSTOMER_TEXT_LIMITS } from '@/lib/photo-cases/customer-form';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { PHONE_KIND, POSTAL_CODE_KIND } from '@/lib/ui/forgiving-input';

const FIELDS = {
  street: { label: 'Straße und Hausnummer', autoComplete: 'street-address', kind: undefined },
  postalCode: { label: 'Postleitzahl', autoComplete: 'postal-code', kind: POSTAL_CODE_KIND },
  city: { label: 'Ort', autoComplete: 'address-level2', kind: undefined },
  phone: { label: 'Telefon', autoComplete: 'tel', kind: PHONE_KIND },
} as const;
type ContactField = keyof typeof FIELDS;
type Contact = Record<ContactField, string>;

const MISSING: Contact = {
  street: 'Hier fehlt noch die Straße.',
  postalCode: 'Hier fehlt noch die Postleitzahl.',
  city: 'Hier fehlt noch der Ort.',
  phone: 'Hier fehlt noch Ihre Telefonnummer.',
};

/** The text as it is sent: Enter sends it before the field, once left, would write it this way itself. */
const contactValue = (field: ContactField, text: string): { value: string; invalid?: string } =>
  FIELDS[field].kind?.normalize(text) ?? { value: text.trim() };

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

/** Address and phone. A gap is named once; „Trotzdem senden“ then sends what stands there. */
export function ContactStep({
  draft,
  onChange,
  onSend,
  onBack,
  isPending,
  error,
}: {
  draft: CustomerDraft;
  onChange: (changes: Partial<Contact>) => void;
  onSend: (contact: Contact) => void;
  onBack: () => void;
  isPending: boolean;
  error: string | null;
}) {
  const [attempted, setAttempted] = useState(false);
  const read = (field: ContactField) => contactValue(field, draft[field]);
  const problem = (field: ContactField): string | undefined => {
    const { value, invalid } = read(field);
    return value ? invalid : MISSING[field];
  };
  const problems = {
    street: problem('street'),
    postalCode: problem('postalCode'),
    city: problem('city'),
    phone: problem('phone'),
  };
  const send = () =>
    onSend({
      street: read('street').value,
      postalCode: read('postalCode').value,
      city: read('city').value,
      phone: read('phone').value,
    });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setAttempted(true);
    if (!focusFirstInvalidField(problems)) send();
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
  const incomplete = Object.values(problems).some(Boolean);
  return (
    <form noValidate onSubmit={submit} className="space-y-4">
      {field('street')}
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3">
        {field('postalCode')}
        {field('city')}
      </div>
      {field('phone')}
      <ErrorText>{error}</ErrorText>
      <div className="space-y-2">
        <Button type="submit" size="form-submit" pending={isPending}>
          Absenden
        </Button>
        {attempted && incomplete && (
          <Button type="button" variant="outline" size="form-submit" disabled={isPending} onClick={send}>
            Trotzdem senden
          </Button>
        )}
        <Button type="button" variant="ghost" size="form-submit" disabled={isPending} onClick={onBack}>
          Zurück
        </Button>
      </div>
    </form>
  );
}
