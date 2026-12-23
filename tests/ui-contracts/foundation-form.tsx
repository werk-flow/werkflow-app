import { Plus, UserRound, HardHat } from 'lucide-react';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { DatePicker } from '@/components/ui/date-picker';
import { TimeInput } from '@/components/ui/time-input';
import { parseHoursInputToMinutes } from '@/lib/jobs/planned-working';
import { DurationHoursInput } from '@/components/ui/duration-hours-input';
import { PageTabs } from '@/components/ui/page-tabs';
import { RadioGroup } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SelectWithCreate } from '@/components/ui/select-with-create';
import { SearchableMultiSelect } from '@/components/ui/searchable-select';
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
              <>
                <Field density="form" label="Eingang über">
                  <Select defaultValue="telefon" disabled={pending}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="telefon">Telefon</SelectItem>
                      <SelectItem value="email">E-Mail</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Notiz" description="Was möchtest du klären?">
                  <Textarea value={note} onChange={(event) => setNote(event.target.value)} />
                </Field>
              </>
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
  const [date, setDate] = useState<Date>();
  const [time, setTime] = useState('');
  const next = {
    checking: 'notice',
    notice: 'loading',
    loading: 'ready',
    ready: 'stale',
    stale: 'stale',
  } as const;
  const [phase, setPhase] = useState<keyof typeof next>('checking');
  const header = { title: 'Rückruf vorbereiten', back: { href: '/anfragen', label: 'Anfragen' } };
  const submit = { label: 'Speichern', icon: Plus };
  const notice = { kind: 'notice', message: 'Für diese Anfrage ist kein Rückruf vorgesehen.' } as const;
  const sections = [
    {
      title: 'Kontakt',
      fields: <Field label="Name">{phase === 'loading' ? <Skeleton className="h-9" /> : <Input />}</Field>,
    },
  ];
  return (
    <>
      <DialogExamples />
      <FormPair>
        <Field density="form" label="Geplantes Datum">
          <DatePicker value={date} onChange={setDate} />
        </Field>
        <Field density="form" label="Geplante Uhrzeit">
          <TimeInput value={time} onChange={setTime} />
        </Field>
      </FormPair>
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

const contacts = [
  { value: 'mara', label: 'Mara Beispiel' },
  { value: 'jonas', label: 'Jonas Muster, Haustechnik und Gebäudeservice für den gesamten Landkreis' },
];

function PlanningFields() {
  const [duration, setDuration] = useState('16');
  const [priority, setPriority] = useState('');
  const [contact, setContact] = useState('jonas');
  const [people, setPeople] = useState<string[]>(['mara']);
  return (
    <>
      <FormPair>
        <Field density="form" label="Kontakt">
          <SelectWithCreate
            icon={UserRound}
            items={contacts}
            getOption={(option) => option}
            value={contact}
            onValueChange={setContact}
            createLabel="Kontakt anlegen"
            renderCreateDialog={() => null}
          />
        </Field>
        <Field density="form" label="Team">
          <SearchableMultiSelect
            icon={HardHat}
            options={contacts}
            selectedIds={people}
            onSelectionChange={setPeople}
            allowNone
          />
        </Field>
      </FormPair>
      <FormPair>
        <Field density="form" label="Priorität">
          <RadioGroup<string>
            options={[
              { value: 'niedrig', label: 'Niedrig' },
              { value: 'mittel', label: 'Mittel' },
              { value: 'hoch', label: 'Hoch' },
            ]}
            value={priority}
            onChange={setPriority}
          />
        </Field>
        <Field density="form" label="Geschätzte Dauer">
          <DurationHoursInput
            value={duration}
            onChange={setDuration}
            data-minutes={parseHoursInputToMinutes(duration)}
          />
        </Field>
      </FormPair>
    </>
  );
}

function PlanningSkeleton() {
  const placeholder = (label: string) => (
    <Field density="form" label={label}>
      <Skeleton className="h-11 md:h-9" />
    </Field>
  );
  return (
    <>
      <FormPair>
        {placeholder('Kontakt')}
        {placeholder('Team')}
      </FormPair>
      <FormPair>
        {placeholder('Priorität')}
        {placeholder('Geschätzte Dauer')}
      </FormPair>
    </>
  );
}

function DialogExamples() {
  const [open, setOpen] = useState<'form' | 'details' | 'loading' | null>(null);
  const [tab, setTab] = useState<'visit' | 'note'>('visit');
  const [title, setTitle] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  async function run(action: string) {
    setPending(action);
    setFailed(Boolean(await holdWrite(action, title)));
    setPending(null);
  }
  const visit = tab === 'visit';
  const loading = open === 'loading';
  return (
    <>
      <Button variant="outline" onClick={() => setOpen('form')}>
        Planung öffnen
      </Button>
      <Button variant="outline" onClick={() => setOpen('loading')}>
        Planung laden
      </Button>
      <Button variant="outline" onClick={() => setOpen('details')}>
        Details öffnen
      </Button>
      <DialogLayout
        open={open === 'details'}
        onOpenChange={() => setOpen(null)}
        title="Details"
        description="Hier findest du den Eintrag."
        state={{
          kind: 'ready',
          content: 'Heizung prüfen',
          action: { label: 'Bearbeiten', onClick: () => setOpen('form') },
          secondaryActions: [
            { label: 'Übernehmen', pending: pending === 'copy', onClick: () => void run('copy') },
          ],
        }}
      />
      <DialogLayout
        size="form"
        workspace
        open={open === 'form' || loading}
        onOpenChange={() => setOpen(null)}
        title="Eintrag anlegen"
        description="Wähle die Art des Eintrags."
        state={{
          kind: 'form',
          tabs: (
            <div className="max-sm:[&_:is(button,[data-slot=button],[data-slot=skeleton])]:min-h-11 max-sm:[&_:is(button,[data-slot=button],[data-slot=skeleton])]:min-w-11">
              <PageTabs
                label="Eintrag"
                items={[
                  { value: 'visit', label: 'Einsatz' },
                  { value: 'note', label: 'Notiz' },
                ]}
                value={tab}
                onChange={setTab}
              />
            </div>
          ),
          form: loading
            ? {
                kind: 'loading',
                submit: { icon: Plus, label: 'Einsatz anlegen' },
                sections: [
                  {
                    fields: (
                      <Field density="form" label="Titel">
                        <Skeleton className="h-11 md:h-9" />
                      </Field>
                    ),
                  },
                  { title: 'Planung', fields: <PlanningSkeleton /> },
                  {
                    title: 'Angaben',
                    fields: (
                      <Field density="form" label="Beschreibung">
                        <Skeleton className="min-h-22 md:min-h-18.5" />
                      </Field>
                    ),
                  },
                ],
              }
            : {
                kind: 'ready',
                sections: [
                  {
                    fields: (
                      <Field density="form" label="Titel" error={failed && 'Prüfe den Titel.'}>
                        <Input
                          value={title}
                          onChange={(event) => {
                            setTitle(event.target.value);
                            setFailed(false);
                          }}
                        />
                      </Field>
                    ),
                  },
                  ...(visit ? [{ title: 'Planung', fields: <PlanningFields /> }] : []),
                  {
                    title: 'Angaben',
                    fields: (
                      <>
                        <Field density="form" label="Beschreibung" description="Was ist zu tun?">
                          <Textarea />
                        </Field>
                        <Field density="form" label="Nummer">
                          <Input disabled value="Wird vergeben" />
                        </Field>
                      </>
                    ),
                  },
                ],
                submit: {
                  icon: Plus,
                  label: visit ? 'Einsatz anlegen' : 'Notiz anlegen',
                  pending: pending === tab,
                  ...(visit && { blockedReason: 'Die Einsatzorte werden noch geladen.' }),
                },
                onSubmit: () => void run(tab),
              },
        }}
      />
    </>
  );
}
