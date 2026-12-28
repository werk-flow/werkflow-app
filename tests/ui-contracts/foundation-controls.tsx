import type { VariantProps } from 'class-variance-authority';
import {
  Archive,
  Download,
  ExternalLink,
  FileCode,
  FilePenLine,
  ImagePlus,
  Pencil,
  Plus,
  Stamp,
} from 'lucide-react';
import { useState } from 'react';
import { de } from 'react-day-picker/locale';
import { FormSteps } from '@/components/shared/form-steps';
import { AreaNav } from '@/components/shared/area-nav';
import { ChecklistRow } from '@/components/shared/checklist-row';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge, CountBadge, type badgeVariants } from '@/components/ui/badge';
import { Button, type buttonVariants } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import { DateTimeField } from '@/components/ui/date-time-field';
import { DurationHoursInput } from '@/components/ui/duration-hours-input';
import { Field } from '@/components/ui/field';
import { FileDropTarget, FileInput } from '@/components/ui/file-input';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { Input } from '@/components/ui/input';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { MonthPicker } from '@/components/ui/month-picker';
import { PageTabLabel } from '@/components/ui/page-tab-label';
import { PasswordInput } from '@/components/ui/password-input';
import { PlainButton } from '@/components/ui/plain-button';
import { Progress } from '@/components/ui/progress';
import { QuantityStepper } from '@/components/ui/quantity-stepper';
import { RadioGroup } from '@/components/ui/radio-group';
import { RefreshButton } from '@/components/ui/refresh-button';
import { RowActionsMenu } from '@/components/ui/row-actions-menu';
import { SearchInput } from '@/components/ui/search-input';
import { SearchableMultiSelect, SearchableSelect } from '@/components/ui/searchable-select';
import { SwitcherSelect } from '@/components/ui/switcher-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SelectWithCreate } from '@/components/ui/select-with-create';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TextLink } from '@/components/ui/text-link';
import { Textarea } from '@/components/ui/textarea';
import { TimeInput } from '@/components/ui/time-input';
import { FieldTableExample } from './foundation-field-table';
import { Block, Columns, Example, Group, ignore, Row } from './foundation-parts';

type ButtonVariant = NonNullable<VariantProps<typeof buttonVariants>['variant']>;
type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>['variant']>;

// Complete by type: a new variant fails the typecheck until the page says what it is for.
const BUTTON_PURPOSE: Readonly<Record<ButtonVariant, { label: string; purpose: string }>> = {
  default: { label: 'Auftrag anlegen', purpose: 'Die eine Hauptaktion je Ansicht.' },
  outline: { label: 'Bearbeiten', purpose: 'Eine weitere Aktion, auch in jeder Zeile.' },
  selected: {
    label: 'Alle Dateien',
    purpose: 'Der gewählte von mehreren Knöpfen oder ein Schalter, der an ist.',
  },
  ghost: { label: 'Abbrechen', purpose: 'Eine Aktion, die nicht ablenken soll.' },
  destructive: { label: 'Endgültig löschen', purpose: 'Nur ein Schritt, den man nicht zurücknehmen kann.' },
  link: { label: 'Alle anzeigen', purpose: 'Ein Link, der allein steht.' },
};
const BADGE_PURPOSE: Readonly<Record<BadgeVariant, string>> = {
  secondary: 'neutral',
  outline: 'Angabe ohne Wertung',
  muted: 'Nebensache',
  plain: 'Mara Beispiel',
  accent: 'Handwerker/in',
  tint: 'Auftrag: Heizung warten',
};
const isButtonVariant = (name: string): name is ButtonVariant => Object.hasOwn(BUTTON_PURPOSE, name);
const isBadgeVariant = (name: string): name is BadgeVariant => Object.hasOwn(BADGE_PURPOSE, name);

const PEOPLE = [
  { value: 'mara', label: 'Mara Beispiel' },
  { value: 'jonas', label: 'Jonas Muster' },
];

/** The states every control has; `shown` forces the app's own hover, press and focus rules. */
const STATES: readonly { label: string; shown?: string; disabled?: boolean; pending?: boolean }[] = [
  { label: 'Normal' },
  { label: 'Zeiger darüber', shown: 'hover' },
  { label: 'Gedrückt', shown: 'active' },
  { label: 'Tastaturfokus', shown: 'focus-visible' },
  { label: 'Gesperrt', disabled: true },
  { label: 'Läuft', pending: true },
];

function ButtonStates({ variant }: { variant: ButtonVariant }) {
  const { label: name, purpose } = BUTTON_PURPOSE[variant];
  return (
    <Group title={variant} note={purpose}>
      <Row>
        {STATES.map(({ label, shown, ...state }) => (
          <Example key={label} label={label}>
            <Button variant={variant} data-shown-state={shown} {...state}>
              {name}
            </Button>
          </Example>
        ))}
      </Row>
    </Group>
  );
}

export function ButtonBlock() {
  return (
    <Block
      title="Buttons"
      purpose="Jede Art in jedem Zustand. Je Ansicht gibt es genau einen gefüllten Button."
    >
      {Object.keys(BUTTON_PURPOSE)
        .filter(isButtonVariant)
        .map((variant) => (
          <ButtonStates key={variant} variant={variant} />
        ))}
      <Group title="Größen" note="Ein Button ohne Text hat immer einen Namen, der beim Zeigen erscheint.">
        <Row>
          <Example label="sm">
            <Button size="sm">Klein</Button>
          </Example>
          <Example label="default">
            <Button>
              <Plus />
              Mit Symbol
            </Button>
          </Example>
          <Example label="default, Freigabe">
            <Button variant="outline">
              <Stamp />
              Freigeben
            </Button>
          </Example>
          <Example label="default, Korrektur">
            <Button variant="outline">
              <FilePenLine />
              Korrigieren
            </Button>
          </Example>
          <Example label="lg">
            <Button size="lg">Groß</Button>
          </Example>
          <Example label="icon">
            <Button size="icon" variant="outline" label="Bearbeiten">
              <Pencil />
            </Button>
          </Example>
          <Example label="Eine Datei öffnen oder laden">
            <Button variant="outline">
              <ExternalLink aria-hidden="true" />
              Öffnen
            </Button>
            <Button variant="outline">
              <Download aria-hidden="true" />
              Herunterladen
            </Button>
            <Button variant="link">
              <FileCode aria-hidden="true" />
              E-Rechnung
            </Button>
          </Example>
          <Example label="RefreshButton">
            <RefreshButton onRefresh={() => Promise.resolve()} />
          </Example>
          <Example label="RowActionsMenu">
            <RowActionsMenu
              actions={[{ label: 'Archivieren', icon: <Archive className="size-4" />, onSelect: ignore }]}
            />
          </Example>
        </Row>
      </Group>
    </Block>
  );
}

const CHECKLIST_EXAMPLES = [
  { label: 'Gasleitung auf Dichtheit prüfen', checked: true, pending: false, readOnly: false },
  {
    label: 'Abgaswerte messen',
    checked: false,
    pending: false,
    readOnly: false,
    note: 'Nachweis erwartet: Messprotokoll',
  },
  { label: 'Anlage entlüften', checked: true, pending: true, readOnly: false },
  { label: 'Kundin einweisen', checked: true, pending: false, readOnly: true },
];

export function ControlBlock() {
  const [page, setPage] = useState('day');
  return (
    <Block title="Steuerelemente" purpose="Was man ankreuzt, umschaltet oder antippt, ohne etwas zu tippen.">
      <Columns width={320}>
        <Group title="Checkbox" note="Ja oder nein.">
          <Row>
            <Example label="Aus">
              <Checkbox aria-label="Aus" />
            </Example>
            <Example label="An">
              <Checkbox aria-label="An" checked />
            </Example>
            <Example label="Fokus">
              <Checkbox aria-label="Fokus" checked data-shown-state="focus-visible" />
            </Example>
            <Example label="Fehler">
              <Checkbox aria-label="Fehler" aria-invalid />
            </Example>
            <Example label="Gesperrt">
              <Checkbox aria-label="Gesperrt" checked disabled />
            </Example>
          </Row>
        </Group>
        <Group title="Schritte zum Abhaken" note="Die ganze Zeile hakt ab.">
          <ul>
            {CHECKLIST_EXAMPLES.map(({ note, ...tick }) => (
              <ChecklistRow key={tick.label} tick={{ ...tick, onTick: ignore }}>
                {note}
              </ChecklistRow>
            ))}
          </ul>
        </Group>
        <Group title="Tabs" note="Wechselt die Ansicht auf derselben Seite.">
          <Tabs value={page} onValueChange={setPage} panels={false}>
            <TabsList viewSwitch aria-label="Ansicht">
              <TabsTrigger value="day">
                <PageTabLabel label="Tag" />
              </TabsTrigger>
              <TabsTrigger value="week">
                <PageTabLabel label="Woche" />
              </TabsTrigger>
              <TabsTrigger value="month" disabled>
                <PageTabLabel label="Monat" />
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </Group>
        <Group title="AreaNav" note="Wechselt zwischen den Seiten eines Bereichs.">
          <AreaNav
            ariaLabel="Beispielbereich"
            items={[
              { href: '/ui-contracts', label: 'Übersicht' },
              { href: '/zeitkonto', label: 'Zeitkonto' },
              { href: '/urlaub', label: 'Urlaub' },
            ]}
          />
        </Group>
        <Group title="TextLink" note="Ein Link im laufenden Text, immer unterstrichen.">
          <p className="text-sm">
            Die Adresse steht beim <TextLink href="#kunde">Kunden</TextLink>.
          </p>
        </Group>
        <Group title="PlainButton" note="Eine anklickbare Fläche mit eigener Form.">
          <PlainButton className="rounded-md border px-3 py-2 text-sm" data-shown-state="focus-visible">
            Filter „Diese Woche“
          </PlainButton>
        </Group>
        <Group title="FormDisclosure" note="Klappt seltene Felder auf.">
          <FormDisclosure defaultOpen>
            <p className="text-sm text-muted-foreground">Hier stehen die weiteren Felder.</p>
          </FormDisclosure>
        </Group>
        <Group title="Progress" note="Wie weit etwas ist.">
          <Progress value={60} label="Fortschritt: 60 %" />
        </Group>
        <Group title="Badge und Avatar" note="Eine Art, eine Rolle oder ein Name. Ein Zustand ist eine Pill.">
          <Row>
            {Object.keys(BADGE_PURPOSE)
              .filter(isBadgeVariant)
              .map((variant) => (
                <Example key={variant} label={variant}>
                  <Badge variant={variant}>{BADGE_PURPOSE[variant]}</Badge>
                </Example>
              ))}
            <Avatar>
              <AvatarFallback className="text-xs">MB</AvatarFallback>
            </Avatar>
          </Row>
        </Group>
        <Group title="CountBadge" note="Wie viele es sind, auf einem Knopf oder einem Link.">
          <Row>
            <Example label="filled, inline">
              <CountBadge tone="filled" size="inline">
                3
              </CountBadge>
            </Example>
            <Example label="inverted, xs">
              <CountBadge tone="inverted" size="xs">
                3
              </CountBadge>
            </Example>
            <Example label="soft">
              <CountBadge tone="soft">12</CountBadge>
            </Example>
            <Example label="parked">
              <CountBadge tone="parked">5</CountBadge>
            </Example>
            <Example label="waiting, text">
              <CountBadge tone="waiting" size="text">
                2 Rückfragen
              </CountBadge>
            </Example>
          </Row>
        </Group>
      </Columns>
    </Block>
  );
}

function TextFields() {
  const [text, setText] = useState('Mara Beispiel');
  return (
    <Group title="Text" note="Ein Feld in jedem Zustand.">
      <Columns width={240}>
        <Field density="form" label="Normal" description="Ein kurzer Hinweis hilft beim Ausfüllen.">
          <Input value={text} onChange={(event) => setText(event.target.value)} />
        </Field>
        <Field density="form" label="Leer">
          <Input placeholder="Name der Kontaktperson" />
        </Field>
        <Field density="form" label="Zeiger darüber">
          <Input defaultValue="Mara Beispiel" data-shown-state="hover" />
        </Field>
        <Field density="form" label="Tastaturfokus">
          <Input defaultValue="Mara Beispiel" data-shown-state="focus-visible" />
        </Field>
        <Field density="form" label="Pflichtfeld mit Fehler" required error="Gib einen Namen ein.">
          <Input />
        </Field>
        <Field density="form" label="Gesperrt">
          <Input defaultValue="Mara Beispiel" disabled />
        </Field>
        <Field density="form" label="Textarea">
          <Textarea defaultValue="Schlüssel liegt beim Hausmeister." />
        </Field>
        <Field density="form" label="Auswahl">
          <RadioGroup options={PEOPLE} value="mara" onChange={ignore} />
        </Field>
        <Field density="form" label="Auswahl untereinander">
          <RadioGroup options={PEOPLE} value="mara" onChange={ignore} stacked />
        </Field>
        <Field density="form" label="Auswahl gesperrt">
          <RadioGroup options={PEOPLE} value="mara" onChange={ignore} disabled />
        </Field>
        <Field label="SearchInput">
          <SearchInput value="Heizung" onValueChange={ignore} />
        </Field>
        <Field label="PasswordInput">
          <PasswordInput defaultValue="beispiel" />
        </Field>
        <Field label="InputOTP">
          <InputOTP maxLength={6} value="482" onChange={ignore}>
            <InputOTPGroup>
              {[0, 1, 2, 3, 4, 5].map((index) => (
                <InputOTPSlot key={index} index={index} />
              ))}
            </InputOTPGroup>
          </InputOTP>
        </Field>
        <Field label="FileInput">
          <FileInput buttonLabel="Bild auswählen" fileName="anlage.jpg" onSelect={ignore} />
        </Field>
        <Field label="Bild mit Ablage">
          <Button type="button" variant="outline">
            <ImagePlus aria-hidden="true" className="size-4" />
            Profilbild hochladen
          </Button>
        </Field>
        <Field label="FileInput mit Ablage">
          <FileInput
            buttonLabel="Hochladen"
            fileName={null}
            drop={{ words: 'Datei hierher ziehen oder', over: false }}
            onSelect={ignore}
          />
        </Field>
        <FileDropTarget words="Bild hierher ziehen oder" over onChoose={ignore} />
      </Columns>
      <FormSteps
        current="code"
        steps={[
          { key: 'code', label: 'Aktuelle E-Mail bestätigen', description: 'Code an die aktuelle Adresse' },
          { key: 'email', label: 'Neue E-Mail eingeben', description: 'Neue Adresse für das Konto' },
        ]}
      />
      <Field density="form" label="Bestätigungscode">
        <InputOTP maxLength={6} value="" onChange={ignore}>
          <InputOTPGroup sixDigits />
        </InputOTP>
      </Field>
    </Group>
  );
}

const DAY = new Date(2026, 11, 14);

function ValueFields() {
  return (
    <>
      <Group title="Auswahl" note="Kurze feste Listen als Select, alles andere mit Suche.">
        <Columns width={240}>
          <Field label="Select">
            <Select value="hoch">
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="hoch">Hoch</SelectItem>
                <SelectItem value="mittel">Mittel</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="SearchableSelect">
            <SearchableSelect options={PEOPLE} value="mara" onChange={ignore} />
          </Field>
          <Field label="SearchableMultiSelect">
            <SearchableMultiSelect
              options={PEOPLE}
              selectedIds={PEOPLE.map(({ value }) => value)}
              onSelectionChange={ignore}
            />
          </Field>
          <Field label="SwitcherSelect">
            <SwitcherSelect
              id="foundation-switcher"
              options={[{ value: 'nord', label: 'Betrieb Nord', description: 'Admin' }]}
              value="nord"
              onChange={ignore}
              ariaLabel="Betrieb wählen"
              listLabel="Deine Betriebe"
              placeholder="Betrieb wählen"
              searchPlaceholder="Betrieb suchen …"
              emptyMessage="Kein Betrieb gefunden"
              disabled={false}
              action={{ label: 'Betrieb anlegen', icon: <Plus className="size-4" />, onClick: ignore }}
            />
          </Field>
          <Field label="SelectWithCreate" error="Wähle eine Person.">
            <SelectWithCreate
              items={PEOPLE}
              getOption={(person) => person}
              value=""
              onValueChange={ignore}
              createLabel="Person anlegen"
              renderCreateDialog={() => null}
              placeholder="Person wählen"
            />
          </Field>
        </Columns>
      </Group>
      <Group title="Datum, Zeit und Menge" note="Eigene Felder statt der Auswahl des Browsers.">
        <Columns width={240}>
          <Field label="DatePicker">
            <DatePicker value={DAY} onChange={ignore} />
          </Field>
          <Field label="TimeInput">
            <TimeInput value="07:30" onChange={ignore} />
          </Field>
          <Field label="DateTimeField">
            <DateTimeField value="2026-12-14T07:30" onChange={ignore} idPrefix="foundation-visit" />
          </Field>
          <Field label="MonthPicker">
            <MonthPicker value="2026-12" onChange={ignore} />
          </Field>
          <Field label="DurationHoursInput">
            <DurationHoursInput value="1,5" onChange={ignore} />
          </Field>
          <Field label="QuantityStepper">
            <QuantityStepper value="3" onChange={ignore} unitLabel="Stück" />
          </Field>
          <Example label="Calendar: die Monatsansicht hinter dem DatePicker">
            <Calendar
              mode="single"
              selected={DAY}
              defaultMonth={DAY}
              today={new Date(2026, 11, 15)}
              locale={de}
            />
          </Example>
        </Columns>
      </Group>
    </>
  );
}

export function FieldBlock() {
  return (
    <Block
      title="Felder"
      purpose="Alles, was einen Wert aufnimmt. Beschriftung, Hinweis und Fehler kommen immer vom selben Rahmen."
    >
      <TextFields />
      <ValueFields />
      <FieldTableExample />
    </Block>
  );
}
