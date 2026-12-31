'use client';
import { type ComponentProps, useEffect, useRef, useState } from 'react';
import type { EmbeddedFormState } from '@/components/shared/form-body';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { FormPair } from '@/components/shared/form-pair';
import { Field, useRemainingCharacters } from '@/components/ui/field';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { Input } from '@/components/ui/input';
import { RadioGroup } from '@/components/ui/radio-group';
import { Marker } from '@/components/ui/marker';
import { useFormDraft } from '@/hooks/use-form-draft';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import type { AccountingCustomer } from '@/lib/settings/customer-number-read';
import {
  accountHolderLabel,
  numberDraft,
  countryError,
  numberProblem,
  numberHint,
  detailErrors,
  detailLimits,
  type DetailField,
  type NumberDraft,
} from '@/lib/settings/customer-number';

// Count against the DATEV limit without letting the browser silently save a truncated paste.
function DatevInput({ maxLength, ...props }: ComponentProps<typeof Input>) {
  useRemainingCharacters(props.value, maxLength);
  return <Input {...props} />;
}

type Repair = { kind: 'name' | 'address'; title: string; description: string; initial: Partial<NumberDraft> };
type Editor = {
  repair?: Repair | undefined;
  draft: NumberDraft;
  edit: (change: Partial<NumberDraft>) => void;
  errors: Record<string, string>;
  pending: boolean;
  onInvalid: (key: string, message: string) => void;
};
function DatevFields({ repair, draft, edit, errors, pending, onInvalid }: Editor) {
  const person = draft.holder_kind === 'person';
  const limits = detailLimits(draft.holder_kind);
  function field(key: DetailField, label: string) {
    return (
      <Field
        density="form"
        label={label}
        htmlFor={key}
        required={
          key === 'name'
            ? person || repair?.kind === 'name'
            : key === 'country_code' && repair?.kind === 'address'
        }
        error={errors[key]}
      >
        <DatevInput
          value={draft[key]}
          maxLength={limits[key]}
          onBlur={() => {
            const message = detailErrors(draft)[key];
            if (message) onInvalid(key, message);
          }}
          disabled={pending}
          onChange={(event) => edit({ [key]: event.target.value })}
        />
      </Field>
    );
  }
  if (repair?.kind === 'name') return field('name', 'Name für DATEV');
  return (
    <div className="grid gap-4">
      {!repair && (
        <>
          <Field density="form" label="Name für DATEV">
            <RadioGroup
              value={draft.holder_kind}
              disabled={pending}
              options={[
                { value: 'company', label: 'Name in einem Feld' },
                { value: 'person', label: 'Nachname und Vorname' },
              ]}
              onChange={(holder_kind) => edit({ holder_kind })}
            />
          </Field>
          {person ? (
            <FormPair>
              {field('name', 'Nachname')}
              {field('first_name', 'Vorname')}
            </FormPair>
          ) : (
            field('name', 'Name')
          )}
        </>
      )}
      {field('street', 'Straße und Hausnummer')}
      {field('address_addition', 'Adresszusatz')}
      <FormPair>
        {field('postal_code', 'PLZ')}
        {field('city', 'Ort')}
      </FormPair>
      {field('country_code', 'Länderkürzel')}
    </div>
  );
}

function NumberFields({
  customer,
  length,
  expanded,
  ...editor
}: Editor & {
  customer: AccountingCustomer;
  length: number;
  expanded: number;
}) {
  const { draft, edit, errors, pending, onInvalid } = editor;
  if (editor.repair) return <DatevFields {...editor} />;
  const previous = customer.account?.account_number;
  const number = draft.number.trim();
  const problem = numberProblem(number, length);
  const count = customer.documents;
  return (
    <>
      <Field
        density="form"
        htmlFor="number"
        label="Debitorennummer"
        required
        description={numberHint(length)}
        error={errors.number}
      >
        <Input
          inputMode="numeric"
          value={draft.number}
          disabled={pending}
          onChange={(event) => edit({ number: event.target.value })}
          onBlur={() => {
            if (problem) onInvalid('number', problem);
          }}
        />
      </Field>
      {!problem && previous && number !== previous && count > 0 && (
        <div aria-live="polite">
          <Marker name="review" wrap>
            Auf {previous} {count === 1 ? 'ist schon eine Rechnung' : 'sind schon ' + count + ' Rechnungen'}{' '}
            übergeben. {count === 1 ? 'Sie bleibt' : 'Sie bleiben'} dort, nur neue gehen auf {number}. Sprich
            das vorher mit der Steuerberatung ab.
          </Marker>
        </div>
      )}
      <FormDisclosure
        key={expanded}
        defaultOpen={expanded > 0}
        label="Anderer Name oder andere Adresse für DATEV"
      >
        <DatevFields {...editor} />
      </FormDisclosure>
    </>
  );
}

type DialogProps = {
  repair?: Repair | undefined;
  mappingFailed: boolean;
  customer: AccountingCustomer;
  length: number;
  pending: boolean;
  close: () => void;
  save: (draft: NumberDraft, refused: (message: string, field?: string) => void) => Promise<void>;
};

const mappingFailure = (
  <RegionLoadError title="Die Kontoeinstellungen konnten nicht geladen werden">
    Deine Eingaben bleiben erhalten. Speichern kannst du erst, wenn die Einstellungen wieder geladen sind.
  </RegionLoadError>
);

export function CustomerNumberDialog(props: DialogProps) {
  const { customer, length, pending, close, save, mappingFailed, repair } = props;
  const form = useFormDraft(() => ({ ...numberDraft(customer), ...repair?.initial }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(0);
  const focusRequested = useRef(false);
  // A refusal can arrive before the controls are enabled and the disclosure has reopened.
  useEffect(() => {
    if (pending || !focusRequested.current) return;
    focusRequested.current = false;
    focusFirstInvalidField(errors);
  }, [errors, pending]);
  const { draft } = form;
  const title = repair?.title ?? (customer.account ? 'Debitorennummer ändern' : 'Debitorennummer eintragen');
  const problem = repair ? undefined : numberProblem(draft.number.trim(), length);
  function invalid(messages: Record<string, string>) {
    setErrors(messages);
    if (Object.keys(messages).some((key) => key !== 'number')) setExpanded((value) => value + 1);
    focusRequested.current = true;
  }
  function submit() {
    setError(null);
    const messages = detailErrors(draft);
    if (repair?.kind === 'name' && !draft.name.trim()) messages.name = 'Gib einen Namen ein.';
    if (repair?.kind === 'address' && !draft.country_code.trim()) messages.country_code = countryError;
    if (problem || Object.keys(messages).length) {
      invalid({ ...(problem && { number: problem }), ...messages });
      return;
    }
    setErrors({});
    void save(draft, (message, field) => (field ? invalid({ [field]: message }) : setError(message)));
  }
  function edit(change: Partial<NumberDraft>) {
    form.edit(change);
    setError(null);
    setErrors((current) => {
      const next = Object.fromEntries(Object.entries(current).filter(([field]) => !(field in change)));
      if (change.holder_kind) {
        delete next.name;
        delete next.first_name;
        const problem = detailErrors({ ...draft, ...change }).name;
        if (draft.name && problem) next.name = problem;
      }
      return next;
    });
  }
  const fields = (
    <NumberFields
      customer={customer}
      length={length}
      expanded={expanded}
      repair={repair}
      draft={draft}
      edit={edit}
      errors={errors}
      pending={pending}
      onInvalid={(key, message) => setErrors((current) => ({ ...current, [key]: message }))}
    />
  );
  return (
    <CustomerNumberForm
      title={title}
      description={repair?.description ?? accountHolderLabel(customer)}
      close={close}
      form={{
        kind: 'ready',
        sections: [{ fields }],
        error,
        onSubmit: submit,
        feedback: mappingFailed && mappingFailure,
        submit: { label: 'Speichern', pending, disabled: mappingFailed, pendingLabel: 'Speichert…' },
      }}
    />
  );
}

export function CustomerNumberForm({
  title,
  description,
  close,
  form,
}: {
  title: string;
  description: string;
  close: () => void;
  form: EmbeddedFormState;
}) {
  return (
    <DialogLayout
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={title}
      description={description}
      state={{ kind: 'form', form }}
    />
  );
}
