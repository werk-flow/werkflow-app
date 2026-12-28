import { Plus } from 'lucide-react';
import Link from 'next/link';
import type { ReactElement, ReactNode } from 'react';

import { SettingsCheckboxRow } from '@/components/settings/settings-checkbox-row';
import { SettingsNote } from '@/components/settings/settings-note';
import { FormPair } from '@/components/shared/form-layout';
import { Button, BUTTON_WIDTH } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Field } from '@/components/ui/field';
import { Skeleton, skeletonProps } from '@/components/ui/skeleton';

// Einstellungen → Zeiterfassung: what the page and its loading screen share.

const BREAK_DESCRIPTION =
  'Lege fest, ob Pausen weiter manuell gestempelt werden oder automatisch abgezogen werden.';
export const BREAK_GROUP = {
  id: 'pausenregel',
  title: 'Pausenregel',
  description: BREAK_DESCRIPTION,
} as const;
/** Büro reads the rule. */
export const BREAK_READ_GROUP = {
  ...BREAK_GROUP,
  description: `${BREAK_DESCRIPTION} Du kannst diese Regeln einsehen, aber nur der Admin kann sie ändern.`,
} as const;
export const BREAK_SUBMIT = { label: 'Zeiterfassung speichern' } as const;
export const BREAK_FIELDS = {
  mode: { label: 'Art der Pausenbuchung', required: true },
  minutes: {
    autoBreakThresholdMinutes: {
      label: 'Automatische Schwelle (Minuten)',
      required: true,
      description: 'Ab dieser gesamten Anwesenheitszeit wird die automatische Pause berücksichtigt.',
    },
    autoBreakDurationMinutes: {
      label: 'Automatische Pausendauer (Minuten)',
      description: 'Diese Minuten werden automatisch abgezogen, sobald die Schwelle erreicht ist.',
    },
    secondStepThresholdMinutes: {
      label: 'Zweite Schwelle (Minuten)',
      description: 'Ab dieser gesamten Anwesenheitszeit gilt die längere Pause.',
    },
    secondStepDurationMinutes: {
      label: 'Pause gesamt ab der zweiten Schwelle (Minuten)',
      description: 'Die gesamte Pause des Tages, nicht zusätzlich zur ersten Stufe.',
    },
  },
} as const;
const SECOND_STEP_LABEL = 'Zweite Stufe für lange Tage';
export const SECOND_STEP_NOTE_ID = 'break-rule-second-step-note';
/** `startsWithSave`: the step is off in the saved rule. */
function secondStepNote(startsWithSave: boolean): string {
  return `Ab der zweiten Schwelle gilt die längere Gesamtpause. Vorgabe nach ArbZG § 4: ab 9 Stunden insgesamt 45 Minuten.${
    startsWithSave ? ' Sie gilt ab dem Speichern, frühere Tage behalten ihre Pause.' : ''
  }`;
}

type MinutesField = keyof typeof BREAK_FIELDS.minutes;

/** The mode, the first step, the second one below its switch, then what the rule is and what a save leaves alone. */
export function BreakRuleFrame({
  mode,
  minutes,
  secondStep,
  startsWithSave,
  loading = false,
  canEdit,
}: {
  mode: ReactElement;
  minutes: (
    key: MinutesField,
    text: { label: string; required?: boolean; description: string },
  ) => ReactElement;
  secondStep: ReactElement;
  startsWithSave: boolean;
  loading?: boolean;
  canEdit: boolean;
}) {
  const of = (key: MinutesField) => minutes(key, BREAK_FIELDS.minutes[key]);
  return (
    <div className="grid grid-cols-1 gap-4 md:gap-4.5">
      {mode}
      <FormPair>
        {of('autoBreakThresholdMinutes')}
        {of('autoBreakDurationMinutes')}
      </FormPair>
      <div>
        <SettingsCheckboxRow label={SECOND_STEP_LABEL} checkbox={secondStep} />
        <div id={SECOND_STEP_NOTE_ID} className="-mt-1.5">
          <SettingsNote text={secondStepNote(startsWithSave)} loading={loading} />
        </div>
      </div>
      <FormPair>
        {of('secondStepThresholdMinutes')}
        {of('secondStepDurationMinutes')}
      </FormPair>
      <SettingsNote text="Die automatische Pause ist eine Rechenhilfe, kein Nachweis, dass die Pausen nach dem Arbeitszeitgesetz eingehalten wurden." />
      {canEdit && (
        <SettingsNote text="Neue Regeln gelten sofort für offene und kommende Zeiterfassungen. Bereits abgeschlossene Historie wird nicht rückwirkend umgeschrieben." />
      )}
    </div>
  );
}

/** The mode while it loads: its help differs by the mode, so it keeps its place without saying it. */
export function BreakModePlaceholder({ help }: { help: string }) {
  return (
    <Field density="form" {...BREAK_FIELDS.mode} description={<LoadingWords words={help} />}>
      <Skeleton className="h-11 md:h-9" />
    </Field>
  );
}

export const RULE_LABELS = {
  counts: 'Zählt als Arbeitszeit',
  doesNotCount: 'Zählt nicht als Arbeitszeit',
} as const;

export const STANDBY_START = `Seit Beginn: ${RULE_LABELS.doesNotCount}.`;
export const ALLOWANCE_OFF = 'Aus';
export const ALLOWANCE_START = `Seit Beginn: ${ALLOWANCE_OFF}.`;

const STANDBY_RULE_GROUP = { id: 'bereitschaft', title: 'Bereitschaft ohne Einsatz' } as const;
/** `zeitkonto`: the rule already decides there as well. A reader learns who changes it. */
export function standbyRuleHeading({ zeitkonto, canEdit }: { zeitkonto: boolean; canEdit: boolean }) {
  const description = `Rufbereitschaft, also Bereitschaft von zu Hause oder ohne festen Ort: Zählt sie als Arbeitszeit, auch wenn kein Einsatz kommt? Das gilt für Tag, Woche und Überstunden${
    zeitkonto ? ' und für das Zeitkonto' : ''
  }. Bereitschaft vor Ort und jeder Notdienst-Einsatz zählen immer.`;
  const reader = ' Du kannst die Regel einsehen, aber nur der Admin kann sie ändern.';
  return { ...STANDBY_RULE_GROUP, description: canEdit ? description : description + reader };
}
export const STANDBY_RULE_SUBMIT = { label: 'Regel speichern' } as const;
export const STANDBY_RULE_FIELDS = {
  choice: { label: 'Bereitschaft ohne Einsatz', required: true },
  date: { label: 'Gilt ab', required: true },
} as const;

const ALLOWANCE_DESCRIPTION =
  'Ein fester Betrag für jede Bereitschaftswoche oder Bereitschaftsschicht aus „Service → Bereitschaft“. Der Lohnexport eines abgeschlossenen Monats führt ihn je Person unter der Lohnart „Bereitschaftspauschale“ aus „Regeln & Export“. Eine Woche zählt im Monat ihres Donnerstags, für alle, die donnerstags um 12 Uhr Bereitschaft haben. Einsätze werden weiter nach Stunden bezahlt.';
export const ALLOWANCE_GROUP = {
  id: 'bereitschaftspauschale',
  title: 'Bereitschaftspauschale',
  description: ALLOWANCE_DESCRIPTION,
} as const;
export const ALLOWANCE_READ_GROUP = {
  ...ALLOWANCE_GROUP,
  description: `${ALLOWANCE_DESCRIPTION} Du kannst die Pauschale einsehen, aber nur der Admin kann sie ändern.`,
} as const;
export const ALLOWANCE_SUBMIT = { label: 'Pauschale speichern' } as const;
export const ALLOWANCE_FIELDS = {
  unit: { label: 'Pauschale', required: true },
  amount: { label: 'Betrag in Euro', required: true },
  date: { label: 'Gilt ab', required: true },
} as const;

const HOLIDAY_DESCRIPTION =
  'Wähle das Bundesland, dessen gesetzliche Feiertage für die Sollarbeitszeit gelten. An Feiertagen ist die Sollzeit 0.';
export const HOLIDAY_GROUP = {
  id: 'feiertage',
  title: 'Feiertagskalender',
  description: HOLIDAY_DESCRIPTION,
} as const;
export const HOLIDAY_READ_GROUP = {
  ...HOLIDAY_GROUP,
  description: `${HOLIDAY_DESCRIPTION} Du kannst den Feiertagskalender einsehen, aber nur der Admin kann ihn ändern.`,
} as const;
export const HOLIDAY_SUBMIT = { label: 'Feiertagskalender speichern' } as const;
export const HOLIDAY_FIELD = {
  label: 'Bundesland',
  description:
    'Die Auswahl gilt ab jetzt; frühere Zeiträume werden nicht rückwirkend geändert. WerkFlow zeigt die Wirkung des gewählten Kalenders, ersetzt aber keine rechtliche Prüfung.',
} as const;

export const NO_CLOSURE_DAYS = {
  title: 'Keine Betriebsruhe-Tage eingetragen.',
  reason: 'Der Betrieb arbeitet an jedem Werktag außer den Feiertagen.',
  nextStep: 'Trag Betriebsferien und Brückentage unten ein.',
} as const;
export const CLOSURE_GROUP = {
  id: 'betriebsruhe',
  title: 'Betriebsruhe',
  description:
    'Trage betriebsfreie Tage ein (z. B. Betriebsferien oder Brückentage). An diesen Tagen ist die Sollarbeitszeit 0. Vergangene Tage können nicht geändert werden.',
} as const;
export const CLOSURE_SUBMIT = { label: 'Eintragen', icon: Plus } as const;
export const CLOSURE_FIELDS = {
  date: { label: 'Datum', required: true },
  label: { label: 'Bezeichnung (optional)' },
} as const;

/** The time rules live in the Zeiterfassung area (owner ruling 2, 2026-09-03); settings only links there. */
export const TIME_RULES_GROUP = {
  id: 'zeitkonto-regeln',
  title: 'Zeitkonten, Regeln & Lohnexport',
  description:
    'Arbeitszeitregeln, Zeitkonten und die Lohnarten-Zuordnung werden im Bereich Zeiterfassung gepflegt.',
} as const;
const TIME_RULES_LINK = 'Zu den Zeitkonto-Regeln';
const TIME_RULES_BUTTON = { variant: 'outline', className: BUTTON_WIDTH['form-submit'] } as const;

export function TimeRulesLink({ loading = false }: { loading?: boolean }) {
  return (
    <div className="flex">
      {loading ? (
        <ButtonSkeleton {...TIME_RULES_BUTTON}>{TIME_RULES_LINK}</ButtonSkeleton>
      ) : (
        <Button asChild {...TIME_RULES_BUTTON}>
          <Link href="/zeiterfassung/einstellungen">{TIME_RULES_LINK}</Link>
        </Button>
      )}
    </div>
  );
}

/** What is in force today, then every change with who made it, newest start first. */
export function DatedHistory({
  today,
  note,
  label,
  children,
  start,
  loading = false,
}: {
  today: ReactNode;
  note?: string | undefined;
  /** Names the list of changes. */
  label: string;
  /** The changes; without one, `start` says what has been in force from the beginning. */
  children?: ReactNode;
  start: string;
  loading?: boolean;
}) {
  return (
    <div className="grid grid-cols-1 gap-2 text-action">
      <p className="wrap-anywhere">
        Heute: <span className="font-medium">{today}</span>
      </p>
      {note && <SettingsNote text={note} loading={loading} />}
      {children ? (
        <ul aria-label={label} className="divide-y">
          {children}
        </ul>
      ) : (
        <SettingsNote text={start} loading={loading} />
      )}
    </div>
  );
}

export function HistoryEntry({ change, record }: { change: string; record: string }) {
  return (
    <li className="py-2.5 wrap-anywhere">
      <span className="font-medium tabular-nums">{change}</span>
      <span className="block tabular-nums text-muted-foreground">{record}</span>
    </li>
  );
}

/** The standby rule's switches start at a day; until the first one the Zeitkonto keeps its own rules. */
export const ZEITKONTO_NOTE =
  'Bis zum Startdatum der ersten Umstellung gelten für Bereitschaft im Zeitkonto eure bisherigen Gutschriftregeln.';

/** A form that starts a change at a date: its fields, then what the change leaves alone. */
export function DatedChangeFields({ children, note }: { children: ReactNode; note: string }) {
  return (
    <div className="grid grid-cols-1 gap-4 md:gap-4.5">
      {children}
      <SettingsNote text={note} />
    </div>
  );
}

export const STANDBY_RULE_NOTE =
  'Die Regel gilt für jeden Tag ab dem Datum. Abgeschlossene Monate und erfasste Minuten bleiben, wie sie sind.';
export const ALLOWANCE_NOTE =
  'Die Pauschale gilt ab dem Datum. Abgeschlossene Monate und frühere Lohnexporte bleiben, wie sie sind.';

/** The unit with its amount, then the date. Switched off, the allowance has no amount. */
export function AllowanceFields({
  unit,
  amount,
  date,
}: {
  unit: ReactElement;
  amount: ReactElement | null;
  date: ReactElement;
}) {
  return (
    <>
      {amount ? (
        <FormPair>
          {unit}
          {amount}
        </FormPair>
      ) : (
        unit
      )}
      {date}
    </>
  );
}

/** The region, and for the Admin when a change starts. */
export function HolidayRegionFrame({ field, canEdit }: { field: ReactElement; canEdit: boolean }) {
  return (
    <div className="grid grid-cols-1 gap-4 md:gap-4.5">
      {field}
      {canEdit && <SettingsNote text="Änderungen gelten ab dem Zeitpunkt der Speicherung." />}
    </div>
  );
}

/** The closure days in divided rows, or why there are none, then the fields of a new one. */
export function ClosureDaysFrame({
  days,
  date,
  label,
}: {
  days: ReactNode;
  date: ReactElement;
  label: ReactElement;
}) {
  return (
    <div className="grid grid-cols-1 gap-4 md:gap-4.5">
      {days}
      <FormPair>
        {date}
        {label}
      </FormPair>
    </div>
  );
}

export function ClosureDayRows({ children }: { children: ReactNode }) {
  return <ul className="divide-y border-b">{children}</ul>;
}

export function ClosureDayRow({ date, label, action }: { date: string; label: string; action?: ReactNode }) {
  return (
    <li className="flex min-h-14 items-center justify-between gap-3 py-1.5 text-action">
      <div className="min-w-0 wrap-anywhere">
        <p className="font-medium tabular-nums">{date}</p>
        <p className="text-muted-foreground">{label}</p>
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </li>
  );
}

/** Unseen words inside a sentence or a paragraph, where a `Skeleton`, a block, may not stand. */
export function LoadingWords({ words }: { words: string }) {
  return (
    <span {...skeletonProps('inline-block')}>
      <span className="invisible">{words}</span>
    </span>
  );
}
