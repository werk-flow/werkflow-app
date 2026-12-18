import { useState } from 'react';
import { FormLayout, FormPair } from '@/components/shared/form-layout';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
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

export function FormReadFixture() {
  const next = {
    checking: 'notice',
    notice: 'loading',
    loading: 'ready',
    ready: 'stale',
    stale: 'stale',
  } as const;
  const [phase, setPhase] = useState<keyof typeof next>('checking');
  const header = { title: 'Rückruf vorbereiten', back: { href: '/anfragen', label: 'Anfragen' } };
  const submit = { label: 'Speichern' };
  const notice = { kind: 'notice', message: 'Für diese Anfrage ist kein Rückruf vorgesehen.' } as const;
  const sections = [
    {
      title: 'Kontakt',
      fields: <Field label="Name">{phase === 'loading' ? <Skeleton className="h-9" /> : <Input />}</Field>,
    },
  ];
  return (
    <>
      <Button variant="outline" onClick={() => setPhase(next[phase])}>
        Lesestatus ändern
      </Button>
      <FormLayout
        header={header}
        cancel={false}
        state={
          phase === 'checking'
            ? { ...notice, loading: true }
            : phase === 'notice'
              ? notice
              : phase === 'loading'
                ? { kind: 'loading', submit, sections }
                : {
                    kind: 'ready',
                    submit: { ...submit, pending: false },
                    sections,
                    stale: { stale: phase === 'stale', onRetry: async () => setPhase('ready') },
                    onSubmit: () => void holdWrite('saveNote', 'Anruf'),
                  }
        }
      />
    </>
  );
}
