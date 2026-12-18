import { useState } from 'react';
import { FormLayout, FormPair } from '@/components/shared/form-layout';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Group, Stage } from './foundation-parts';
import { holdWrite } from './held-write-boundary';

export function FoundationForm() {
  const [note, setNote] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setPending(true);
    const refusal = await holdWrite('saveNote', note);
    setError(refusal ? 'Die Notiz konnte nicht gespeichert werden. Versuch es noch einmal.' : null);
    setPending(false);
  }
  return (
    <FormLayout
      header={{
        title: 'Rückruf vorbereiten',
        description: 'Ergänze die Angaben für das Telefonat.',
        back: { href: '/anfragen', label: 'Anfragen' },
      }}
      state={{
        kind: 'ready',
        sections: [
          {
            title: 'Kontakt',
            fields: (
              <FormPair>
                <Field label="Name">
                  <Input />
                </Field>
                <Field label="Betrieb">
                  <Input />
                </Field>
              </FormPair>
            ),
          },
          {
            title: 'Gespräch',
            fields: (
              <Field label="Notiz" description="Was möchtest du klären?">
                <Textarea value={note} onChange={(event) => setNote(event.target.value)} />
              </Field>
            ),
          },
        ],
        submit: { label: 'Speichern', pending },
        onSubmit: () => void save(),
        error,
      }}
    />
  );
}

export function FormBlock() {
  return (
    <Group
      title="Formular"
      note="Am Handy stehen alle Felder untereinander. Nach einem Fehler bleibt die Eingabe erhalten."
    >
      <Stage height={650}>
        <FoundationForm />
      </Stage>
    </Group>
  );
}
