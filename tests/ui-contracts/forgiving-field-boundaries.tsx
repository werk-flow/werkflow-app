// Typed fields, the date field and the characters counter (lib/ui/forgiving-input.ts,
// components/ui/date-picker.tsx, components/ui/field.tsx): controlled state shows what the caller's
// onChange received.
import { useState } from 'react';

import { FormLayout } from '@/components/shared/form-layout';
import { Button } from '@/components/ui/button';
import { MetadataSection } from '@/components/shared/metadata-section';
import { DatePicker } from '@/components/ui/date-picker';
import { DateTimeField } from '@/components/ui/date-time-field';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { IBAN_KIND, PHONE_KIND } from '@/lib/ui/forgiving-input';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { parseIsoLocalDate, toLocalDateString } from '@/lib/utils';

const isoDay = (date: Date | undefined): string => (date ? toLocalDateString(date) : '');

/** A form whose whole draft another control can replace, and whose save stays open until it is answered. */
function DateForm() {
  const [draft, setDraft] = useState({ title: 'Wartung', day: '2026-12-10' });
  const [saves, setSaves] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  return (
    <section aria-label="Termin">
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setSaves([...saves, `${draft.title} ${draft.day}`]);
          setPending(true);
        }}
      >
        <Field label="Termin am">
          <DatePicker
            value={parseIsoLocalDate(draft.day)}
            onChange={(date) => setDraft({ ...draft, day: isoDay(date) })}
          />
        </Field>
        <Button type="button" onClick={() => setDraft({ title: 'Reparatur', day: '2027-05-20' })}>
          Reparatur öffnen
        </Button>
        <Button type="submit" pending={pending}>
          Speichern
        </Button>
      </form>
      <Button onClick={() => setPending(false)}>Speichern beantworten</Button>
      <output aria-label="Offener Termin">{draft.title}</output>
      <output aria-label="Gespeicherte Termine">{saves.join(', ')}</output>
    </section>
  );
}

/** A form whose two submit buttons are a choice, beside two dates without a form. */
function DateChoice() {
  const [date, setDate] = useState<Date | undefined>(new Date(2026, 11, 10));
  const [choice, setChoice] = useState('');
  const [start, setStart] = useState('2026-12-10T12:34');
  const [shifted, setShifted] = useState(new Date(2026, 11, 10));
  return (
    <section aria-label="Regel">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setChoice('Gesendet');
        }}
      >
        <Field label="Gültig ab">
          <DatePicker value={date} onChange={setDate} />
        </Field>
        <Button type="submit">Standard bestätigen</Button>
        <Button type="submit">Ausnahme anlegen</Button>
      </form>
      <output aria-label="Gewählte Regel">{choice}</output>
      <DateTimeField value={start} onChange={setStart} idPrefix="start" dateAriaLabel="Beginn" />
      <output aria-label="Gespeicherter Beginn">{start}</output>
      {/* An owner that shows the day before the one it was told, as one in another time zone does. */}
      <DatePicker
        ariaLabel="Verschobener Tag"
        value={new Date(shifted.getFullYear(), shifted.getMonth(), shifted.getDate() - 1)}
        onChange={(next) => next && setShifted(next)}
      />
      <output aria-label="Gespeicherter Tag">{isoDay(shifted)}</output>
    </section>
  );
}

/** A filter without a form whose value follows late and one step at a time, like one that lives in the URL. */
function LateDateFilter() {
  const [day, setDay] = useState('2026-12-10');
  const [requested, setRequested] = useState<string[]>([]);
  const [next, ...rest] = requested;
  return (
    <section aria-label="Filter">
      <Field label="Datum von">
        <DatePicker
          value={parseIsoLocalDate(day)}
          onChange={(date) => setRequested((current) => [...current, isoDay(date)])}
        />
      </Field>
      <Button
        disabled={next === undefined}
        onClick={() => {
          if (next === undefined) return;
          setDay(next);
          setRequested(rest);
        }}
      >
        Nächsten Stand zeigen
      </Button>
    </section>
  );
}

/** The shared page form: its button stands right below a typed field and checks that field on submit. */
function BankForm() {
  const [iban, setIban] = useState('');
  const [answers, setAnswers] = useState<string[]>([]);
  return (
    <section aria-label="Bankverbindung">
      <FormLayout
        header={{ title: 'Bankverbindung', back: { href: '/kunden', label: 'Kunden' } }}
        state={{
          kind: 'ready',
          sections: [
            {
              fields: (
                <>
                  <Field density="form" label="Bank">
                    <Textarea disabled value="Wird aus der IBAN gelesen" />
                  </Field>
                  <Field density="form" label="Konto" htmlFor="account">
                    <Input kind={IBAN_KIND} value={iban} onChange={(event) => setIban(event.target.value)} />
                  </Field>
                </>
              ),
            },
          ],
          submit: { label: 'Bankverbindung speichern', pending: false },
          onSubmit: () => {
            const refused = focusFirstInvalidField({ account: IBAN_KIND.normalize(iban).invalid });
            setAnswers([...answers, refused ? 'Abgelehnt' : 'Gespeichert']);
          },
        }}
      />
      <output aria-label="Antworten">{answers.join(', ')}</output>
    </section>
  );
}

/** The editable details, which save a date without a form. */
function DateDetails({ title, variant }: { title: string; variant: 'card' | 'compact' }) {
  const [day, setDay] = useState('2026-12-10');
  return (
    <MetadataSection
      title={title}
      variant={variant}
      isEditable
      fields={[
        {
          label: 'Eintritt',
          value: day,
          editableConfig: {
            type: 'date',
            currentValue: day,
            onSave: (next) => Promise.resolve(setDay(next)),
          },
        },
      ]}
    />
  );
}

export function ForgivingFieldContractFixture() {
  const [phone, setPhone] = useState('');
  const [iban, setIban] = useState('');
  const [note, setNote] = useState('');
  return (
    <main>
      <h1>Komponentenverträge</h1>
      <Field label="Telefon">
        <Input kind={PHONE_KIND} value={phone} onChange={(event) => setPhone(event.target.value)} />
      </Field>
      <p data-testid="phone-state">{phone}</p>
      <Field label="IBAN">
        <Input kind={IBAN_KIND} value={iban} onChange={(event) => setIban(event.target.value)} />
      </Field>
      <Field label="Notiz">
        <Textarea maxLength={40} value={note} onChange={(event) => setNote(event.target.value)} />
      </Field>
      <DateForm />
      <DateChoice />
      <LateDateFilter />
      <BankForm />
      <DateDetails title="Angaben" variant="card" />
      <DateDetails title="Fakten" variant="compact" />
    </main>
  );
}
