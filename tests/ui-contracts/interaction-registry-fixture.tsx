import { FoundationRecord } from './foundation-record';
import { ListPage, ListPageContent } from '@/components/shared/list-page';
import { Section } from '@/components/shared/section';
import { phoneStatus } from '@/components/auftraege/list/unified-auftraege-display';
import { StatusPill } from '@/components/ui/badge';
import { ListResultRow } from '@/components/shared/list-rows';
import { MetadataSection } from '@/components/shared/metadata-section';
import { createPortal } from 'react-dom';
import { useState } from 'react';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { Field } from '@/components/ui/field';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { DurationHoursInput } from '@/components/ui/duration-hours-input';
import { MonthPicker } from '@/components/ui/month-picker';
import { DatePicker } from '@/components/ui/date-picker';
import { PasswordInput } from '@/components/ui/password-input';
import { ListRow } from '@/components/ui/list-row';
import { Input } from '@/components/ui/input';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { cn } from '@/lib/utils';
import { PlainButton } from '@/components/ui/plain-button';
import { usePressFeedback } from '@/components/ui/press-feedback-controller';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

function MenuFixture() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">Weitere Aktionen</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem>Bearbeiten</DropdownMenuItem>
        <DropdownMenuItem variant="destructive">Entfernen</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const tasks = ['Liefertermin prüfen', 'Rückruf vereinbaren'];
const statuses = [
  { value: 'open', label: 'Offen', count: tasks.length },
  { value: 'closed', label: 'Erledigt', count: 0 },
];

/** The interaction tests need one undocked list. The gallery also mounts its loading example. */
function ListFixture() {
  const [value, setValue] = useState('open');
  const [search, setSearch] = useState('');
  const open = value === 'open';
  return (
    <ListPage
      title="Aufgaben"
      summary={`${open ? tasks.length : 0} Aufgaben`}
      primary={{ kind: 'action', label: 'Aufgabe anlegen', onClick: () => setValue('open') }}
    >
      <ListPageContent
        tabs={{ label: 'Aufgabenstatus', items: statuses, value, onChange: setValue }}
        search={{
          label: 'Aufgaben durchsuchen',
          placeholder: 'Aufgabe suchen…',
          refresh: 'Aufgaben aktualisieren',
          value: search,
          onChange: setSearch,
        }}
        results={
          open
            ? {
                kind: 'ready',
                content: (
                  <Section
                    title="Heute"
                    count={tasks.length}
                    state={{ kind: 'ready', content: tasks.map((task) => <p key={task}>{task}</p>) }}
                  />
                ),
              }
            : {
                kind: 'empty',
                empty: {
                  title: 'Noch keine erledigten Aufgaben',
                  reason: 'Hier siehst du die Aufgaben, die du abgehakt hast.',
                  nextStep: 'Wechsle zu „Offen“, um eine Aufgabe zu erledigen.',
                },
              }
        }
      />
    </ListPage>
  );
}

/** Real registry styles, including controls outside the employee's main region. */
export function InteractionRegistryFixture() {
  usePressFeedback();
  const [specialty, setSpecialty] = useState('');
  const [duration, setDuration] = useState('1');
  const [date, setDate] = useState<Date>();
  const [month, setMonth] = useState('2026-12');
  return (
    <>
      <section aria-label="Ansicht" className="flex items-center justify-between p-4">
        <Tabs defaultValue="may" panels={false}>
          <TabsList viewSwitch>
            <TabsTrigger value="may">Mai</TabsTrigger>
            <TabsTrigger value="june">Juni</TabsTrigger>
          </TabsList>
        </Tabs>
        <Button size="sm">Kalender</Button>
      </section>
      <section aria-label="Aktionen" className="flex flex-wrap gap-3 p-4">
        {(['default', 'outline', 'ghost', 'destructive', 'link'] as const).map((variant) => (
          <Button key={variant} variant={variant}>
            {variant}
          </Button>
        ))}
        <PlainButton className="rounded-md px-3 py-2">Schlichte Aktion</PlainButton>
        <FormDisclosure>
          <span>Weitere Felder</span>
        </FormDisclosure>
        <Checkbox defaultChecked aria-label="Bestätigt" />
        <Tabs defaultValue="day">
          <TabsList>
            <TabsTrigger value="day">Tag</TabsTrigger>
            <TabsTrigger value="week">Woche</TabsTrigger>
          </TabsList>
        </Tabs>
      </section>
      <section aria-label="Zusammengesetzte Felder" className="flex flex-wrap gap-3 p-4">
        <DurationHoursInput aria-label="Dauer" value={duration} onChange={setDuration} />
        <DatePicker ariaLabel="Datum" value={date} onChange={setDate} />
        <PasswordInput aria-label="Passwort" />
        <MonthPicker ariaLabel="Monat" value={month} onChange={setMonth} />
        <div className="group/cell relative h-16 w-16 shrink-0">
          <PlainButton
            className="absolute right-0.5 top-0.5 z-[1] rounded-md p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-hover hover:text-foreground focus-visible:opacity-100 focus-control group-hover/cell:opacity-100"
            aria-label="Kalendereintrag anlegen"
          >
            +
          </PlainButton>
        </div>
        <ListRow interactive onClick={() => undefined}>
          <a href="#kunde" className={cn('truncate text-sm hover:underline', PRESS_FEEDBACK_CLASS)}>
            Kunde öffnen
          </a>
        </ListRow>
      </section>
      <MetadataSection
        isEditable
        fields={[
          {
            label: 'Bezeichnung',
            value: 'Heizungsanlage',
            editableConfig: { type: 'text', currentValue: 'Heizungsanlage', onSave: async () => undefined },
          },
        ]}
      />
      <section data-field-worker="" aria-label="Hauptbereich" className="p-4">
        <Field label="Name">
          <Input />
        </Field>
        <ListResultRow
          title="Wartung Heizkreisverteiler Untergeschoss Heizungsraumzuleitungserneuerungsarbeiten mit Druckprüfung"
          link={{ href: '#auftrag' }}
          status={phoneStatus(
            <StatusPill domain="job" state="fertig">
              Fertig
            </StatusPill>,
          )}
          meta={<span className="wrap-anywhere">AUF-2026-000412-Heizungsanlage-Untergeschoss</span>}
        />
      </section>
      {/* `will-change-transform` makes the section the fixed banner's containing block, so it covers no other control. */}
      <section aria-label="Hinweis" className="relative h-32 will-change-transform">
        <Banner
          banner={{
            id: 1,
            variant: 'success',
            message: 'Der Bestand wurde umgelagert.',
            actionLabel: 'Rückgängig',
            onAction: () => undefined,
          }}
          onDismiss={() => undefined}
        />
      </section>
      <section aria-label="Anfragedetails">
        <FoundationRecord />
      </section>
      <section aria-label="Anfragenliste">
        <ListFixture />
      </section>
      {createPortal(
        <section aria-label="Portierte Felder" className="space-y-3 p-4">
          <Button>Portal-Aktion</Button>
          <MenuFixture />
          <Input aria-label="Notiz" />
          <SearchableSelect
            ariaLabel="Fachbereich"
            searchPlaceholder="Fachbereich suchen"
            options={[
              { value: 'service', label: 'Kundendienst' },
              { value: 'installation', label: 'Montage' },
            ]}
            value={specialty}
            onChange={setSpecialty}
          />
        </section>,
        document.body,
      )}
    </>
  );
}
