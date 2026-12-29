import { LoginForm } from '@/app/(auth)/login/login-form';
import { StandaloneActions } from '@/components/shared/standalone-actions';
import { StandaloneFields, StandaloneForm } from '@/components/shared/standalone-form';
import { Plus, UserRound, HardHat } from 'lucide-react';
import { AreaNav } from '@/components/shared/area-nav';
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
import { useState, type ReactElement } from 'react';
import {
  AreaForm,
  AreaReadGroup,
  AreaVersionList,
  AreaActionRow,
  AreaRowActions,
  AreaFieldRow,
  AreaLoadingGroup,
  AreaFieldSkeleton,
  AreaChoiceSkeleton,
} from '@/components/shared/area-form';
import { AreaTextPage, AreaTextRow, AreaTextSkeleton } from '@/components/shared/area-text-row';
import { FormPair } from '@/components/shared/form-body';
import { FormGroupsLayout } from '@/components/shared/form-layout';
import { FormLayout } from '@/components/shared/form-page';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { Group, Stage } from './foundation-parts';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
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

const ENTRY_HEAD = {
  title: 'Willkommen zurück',
  description: 'Melde dich mit deiner E-Mail-Adresse und deinem Passwort an.',
};

/** The real sign-in form, for its own contract. */
export function FoundationEntryForm() {
  return (
    <StandaloneForm {...ENTRY_HEAD}>
      <LoginForm />
    </StandaloneForm>
  );
}

/** The same form built from the registry's parts, as the page shows them. It signs nobody in. */
function EntryFormExample() {
  return (
    <StandaloneForm {...ENTRY_HEAD}>
      <form method="post" onSubmit={(event) => event.preventDefault()}>
        <StandaloneFields>
          <Field density="form" label="E-Mail" required>
            <Input name="email" type="email" autoComplete="email" placeholder="beispiel@firma.de" />
          </Field>
          <div className="grid grid-cols-1 gap-1.5">
            <Field density="form" label="Passwort" required>
              <PasswordInput name="password" autoComplete="current-password" />
            </Field>
            <Button asChild variant="link" className="justify-self-end px-0">
              <a href="/forgot-password">Passwort vergessen?</a>
            </Button>
          </div>
        </StandaloneFields>
        <StandaloneActions>
          <Button size="form-submit" type="submit">
            Anmelden
          </Button>
        </StandaloneActions>
      </form>
    </StandaloneForm>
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
      <EntryFormExample />
      <Stage height={1100}>
        <FormGroupsExample />
      </Stage>
      <AreaForm description="Jede Änderung gilt ab einem Datum.">
        <AreaReadGroup title="Arbeitszeitregel">
          <>
            <AreaVersionList
              label="Versionen von Frühschicht"
              title="Frühschicht"
              versions={[{ label: 'Version 1', dates: 'ab 01.01.2026', status: 'Gilt heute' }]}
            />
            <AreaActionRow
              title="Anna Beispiel"
              detail="Frühschicht"
              action={
                <Button variant="outline" size="sm" disabled>
                  Regel ändern
                </Button>
              }
            />
            <AreaActionRow
              stacked="start"
              title="Tom Muster"
              detail="Zeitausgleich"
              action={
                <AreaRowActions
                  field={<Input placeholder="Grund" aria-label="Grund" readOnly />}
                  error={null}
                >
                  <Button variant="outline" size="sm" disabled>
                    Ablehnen
                  </Button>
                  <Button variant="outline" size="sm" disabled>
                    Freigeben
                  </Button>
                </AreaRowActions>
              }
            />
            <AreaRowActions note="Wartet auf Freigabe." error={null}>
              <Button variant="outline" size="sm" disabled>
                Zurückziehen
              </Button>
            </AreaRowActions>
            <AreaFieldRow id="example-wage" label="Sollzeit">
              <Input defaultValue="100" readOnly />
            </AreaFieldRow>
          </>
        </AreaReadGroup>
        <AreaLoadingGroup
          title="Weitere Regeln"
          placeholder="So viel Platz braucht die Beschreibung."
          summary
        >
          <>
            <AreaActionRow stacked="center" loading action="Zeitkonto korrigieren" />
            <AreaVersionList loading />
            <AreaFieldSkeleton label="Gültig ab" hint="Das Datum bestimmt die erste Version." />
            <AreaChoiceSkeleton labels={['Standardversion bestätigen', 'Neue Ausnahmeregel anlegen']} />
          </>
        </AreaLoadingGroup>
      </AreaForm>
      <Stage height={650}>
        <AreaTextPage
          title="Notizen"
          back={{ href: '/einstellungen/organisation', label: 'Zurück zu Organisation' }}
          summary="Gilt für den ganzen Betrieb"
          nav={SETTINGS_HEADER.nav}
        >
          <AreaForm description="Du kannst eine frühere Fassung zurückholen.">
            <AreaReadGroup title="Frühere Fassungen">
              <ol className="divide-y">
                <AreaTextRow meta="12.01.2027, 12:00" status="Aktuell">
                  Notfälle zuerst einplanen.
                </AreaTextRow>
                <AreaTextRow
                  meta="11.01.2027, 10:00"
                  actions={
                    <Button variant="outline" size="sm" disabled>
                      Zurückholen
                    </Button>
                  }
                >
                  Termine am Vortag bestätigen.
                </AreaTextRow>
              </ol>
            </AreaReadGroup>
            <AreaLoadingGroup title="Notiz">
              <AreaTextSkeleton rows={8} />
            </AreaLoadingGroup>
          </AreaForm>
        </AreaTextPage>
      </Stage>
    </Group>
  );
}

const SETTINGS_HEADER = {
  title: 'Zeiterfassung',
  description: 'Definiert Regeln für Zeitbuchungen, Pausen und Freigabeprozesse.',
  nav: (
    <AreaNav
      ariaLabel="Einstellungsbereiche"
      items={[
        { href: '/einstellungen/profil', label: 'Profil' },
        { href: '/einstellungen/organisation', label: 'Organisation' },
        { href: '/einstellungen/zeiterfassung', label: 'Zeiterfassung' },
      ]}
    />
  ),
};
const BREAK_RULE = {
  id: 'pausenregel',
  title: 'Pausenregel',
  description: 'Lege fest, ob Pausen weiter manuell gestempelt werden oder automatisch abgezogen werden.',
} as const;
const REGION = {
  id: 'feiertagskalender',
  title: 'Feiertagskalender',
  description:
    'Wähle das Bundesland, dessen gesetzliche Feiertage für die Sollarbeitszeit gelten. An Feiertagen ist die Sollzeit 0.',
} as const;
const CLOSURE = { id: 'betriebsruhe', title: 'Betriebsruhe' } as const;
const SAVE_RULE = { label: 'Zeiterfassung speichern' };
const SAVE_REGION = { label: 'Feiertagskalender speichern' };
const ADD_DAY = { label: 'Eintragen', icon: Plus };

function ruleFields(threshold: ReactElement, duration: ReactElement) {
  return [
    {
      fields: (
        <FormPair>
          <Field density="form" label="Automatische Schwelle (Minuten)">
            {threshold}
          </Field>
          <Field density="form" label="Automatische Pausendauer (Minuten)">
            {duration}
          </Field>
        </FormPair>
      ),
    },
  ];
}

function regionFields(region: ReactElement) {
  return [
    {
      fields: (
        <Field density="form" label="Bundesland">
          {region}
        </Field>
      ),
    },
  ];
}

function closureFields(date: ReactElement, label: ReactElement) {
  return [
    {
      fields: (
        <FormPair>
          <Field density="form" label="Datum">
            {date}
          </Field>
          <Field density="form" label="Bezeichnung (optional)">
            {label}
          </Field>
        </FormPair>
      ),
    },
  ];
}

/** One group's draft and save: another group's answer never touches them. */
function useGroupSave(kind: string, failure: string) {
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unread, setUnread] = useState(false);
  async function save() {
    setPending(true);
    const refusal = await holdWrite(kind, draft);
    // „unread“ accepts the save, but the read after it fails.
    setUnread(refusal === 'unread');
    setError(refusal && refusal !== 'unread' ? failure : null);
    setPending(false);
  }
  return { draft, setDraft, pending, error, save, unread, setUnread };
}

/**
 * The page of independent forms. „Zu den Zeitkonto-Regeln“ is a button that belongs to no form: here it reads
 * the page again, and the test answers that read: accepted shows a role that only reads, refused the failed read.
 */
function FormGroupsExample() {
  const [view, setView] = useState<'edit' | 'loading' | 'read' | 'failed'>('edit');
  const [duration, setDuration] = useState('');
  const rule = useGroupSave('saveRule', 'Die Einstellungen konnten nicht gespeichert werden.');
  const region = useGroupSave('saveRegion', 'Der Feiertagskalender konnte nicht gespeichert werden.');
  const day = useGroupSave('addDay', 'Der Betriebsruhe-Tag konnte nicht gespeichert werden.');
  async function readAgain() {
    setView('loading');
    setView((await holdWrite('read', null)) ? 'failed' : 'read');
  }
  const placeholder = <Skeleton className="h-11 md:h-9" />;
  if (view === 'loading')
    return (
      <FormGroupsLayout
        header={SETTINGS_HEADER}
        primary="pausenregel"
        groups={[
          {
            ...BREAK_RULE,
            state: { kind: 'loading', sections: ruleFields(placeholder, placeholder), submit: SAVE_RULE },
          },
          {
            ...REGION,
            state: { kind: 'loading', sections: regionFields(placeholder), submit: SAVE_REGION },
          },
          {
            ...CLOSURE,
            state: {
              kind: 'loading',
              sections: closureFields(placeholder, placeholder),
              submit: ADD_DAY,
              secondary: { label: 'Abbrechen' },
            },
          },
        ]}
      />
    );
  const readOnly = view === 'read';
  const rules = ruleFields(
    <Input disabled={readOnly} value={rule.draft} onChange={(event) => rule.setDraft(event.target.value)} />,
    <Input disabled={readOnly} value={duration} onChange={(event) => setDuration(event.target.value)} />,
  );
  const regions = regionFields(
    <Input
      disabled={readOnly}
      value={region.draft}
      onChange={(event) => region.setDraft(event.target.value)}
    />,
  );
  return (
    <FormGroupsLayout
      header={SETTINGS_HEADER}
      primary="pausenregel"
      // The rule and the region come from one read.
      stale={{ stale: rule.unread, onRetry: async () => rule.setUnread(false), through: REGION.id }}
      groups={[
        {
          ...BREAK_RULE,
          state: readOnly
            ? { kind: 'read', content: rules[0]?.fields }
            : {
                kind: 'ready',
                sections: rules,
                submit: { ...SAVE_RULE, pending: rule.pending, pendingLabel: 'Speichert…' },
                error: rule.error,
                onSubmit: () => void rule.save(),
              },
        },
        {
          ...REGION,
          stale: { stale: view === 'failed', onRetry: async () => setView('edit') },
          state: readOnly
            ? { kind: 'read', content: regions[0]?.fields }
            : {
                kind: 'ready',
                sections: regions,
                submit: { ...SAVE_REGION, pending: region.pending },
                error: region.error,
                onSubmit: () => void region.save(),
              },
        },
        {
          ...CLOSURE,
          ...(day.unread && { stale: { stale: true, onRetry: async () => day.setUnread(false) } }),
          state:
            view === 'failed'
              ? {
                  kind: 'failed',
                  message: 'Der Eintrag konnte nicht geladen werden.',
                  retry: () => setView('edit'),
                }
              : {
                  kind: 'ready',
                  sections: closureFields(
                    <Input value={day.draft} onChange={(event) => day.setDraft(event.target.value)} />,
                    <Input />,
                  ),
                  submit: { ...ADD_DAY, pending: day.pending },
                  secondary: { label: 'Abbrechen', onClick: () => day.setDraft('') },
                  error: day.error,
                  onSubmit: () => void day.save(),
                },
        },
        {
          id: 'zeitkonten',
          title: 'Zeitkonten, Regeln & Lohnexport',
          state: {
            kind: 'read',
            content: (
              <Button type="button" variant="outline" className="w-fit" onClick={() => void readAgain()}>
                Zu den Zeitkonto-Regeln
              </Button>
            ),
          },
        },
      ]}
    />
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
  const [grouped, setGrouped] = useState(false);
  if (grouped) return <FormGroupsExample />;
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
      <DiscardDialogExample />
      <RequiredFieldDialog />
      <Button variant="outline" onClick={() => setGrouped(true)}>
        Einstellungen
      </Button>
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
                    ...(phase === 'stale' && {
                      stale: { stale: true, onRetry: async () => setPhase('ready') },
                    }),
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
  const [durationEdits, setDurationEdits] = useState(0);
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
            onChange={(value) => {
              setDuration(value);
              setDurationEdits((edits) => edits + 1);
            }}
            data-minutes={parseHoursInputToMinutes(duration)}
            data-edits={durationEdits}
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

/** The required field stands low enough to end right above the docked save, with one more field below it. */
function RequiredFieldDialog() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [checked, setChecked] = useState(false);
  const error = checked && !name ? 'Gib eine Bezeichnung ein.' : undefined;
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        Eintrag anlegen
      </Button>
      <DialogLayout
        size="form"
        open={open}
        onOpenChange={setOpen}
        title="Eintrag anlegen"
        description="Wähle die Art des Eintrags."
        state={{
          kind: 'form',
          form: {
            kind: 'ready',
            sections: [
              { title: 'Planung', fields: <PlanningFields /> },
              {
                title: 'Angaben',
                fields: (
                  <Field
                    density="form"
                    htmlFor="entry-name"
                    label="Bezeichnung"
                    description="Was ist zu tun?"
                    required
                    error={error}
                  >
                    <Input value={name} maxLength={20} onChange={(event) => setName(event.target.value)} />
                  </Field>
                ),
              },
              {
                fields: (
                  <Field density="form" label="Nummer">
                    <Input disabled value="Wird vergeben" />
                  </Field>
                ),
              },
            ],
            submit: { label: 'Speichern', pending: false },
            onSubmit: () => {
              setChecked(true);
              focusFirstInvalidField({ 'entry-name': name ? undefined : 'Gib eine Bezeichnung ein.' });
            },
          },
        }}
      />
    </>
  );
}

function DiscardDialogExample() {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        Entwurf verwerfen
      </Button>
      <DialogLayout
        open={open}
        onOpenChange={setOpen}
        size="form"
        title="Entwurf verwerfen?"
        description="Das lässt sich nicht rückgängig machen."
        showDescriptionOnPhone
        state={{
          kind: 'form',
          secondaryAction: { label: 'Weiter bearbeiten', onClick: () => setOpen(false) },
          form: {
            kind: 'ready',
            sections: [
              {
                fields: (
                  <Field density="form" label="Grund">
                    <Input />
                  </Field>
                ),
              },
            ],
            submit: { label: 'Verwerfen', pending, variant: 'destructive' },
            onSubmit: () => {
              setPending(true);
              void holdWrite('discard', null).then(() => setPending(false));
            },
          },
        }}
      />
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
                        <Field density="form" label="Nummer" required>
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
