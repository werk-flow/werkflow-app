import type { ReactElement, ReactNode } from 'react';

import { SettingsNote } from '@/components/settings/settings-note';
import { FormPair } from '@/components/shared/form-layout';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

// Einstellungen → Zeiterfassung: what the page and its loading screen share.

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
  'Ein fester Betrag für jede Bereitschaftswoche oder -schicht aus „Service → Bereitschaft“. Der Lohnexport eines abgeschlossenen Monats führt ihn je Person unter der Lohnart „Bereitschaftspauschale“ aus „Regeln & Export“. Eine Woche zählt im Monat ihres Donnerstags, für alle, die donnerstags um 12 Uhr Bereitschaft haben. Einsätze werden weiter nach Stunden bezahlt.';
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

export const CLOSURE_GROUP = {
  id: 'betriebsruhe',
  title: 'Betriebsruhe',
  description:
    'Trage betriebsfreie Tage ein (z. B. Betriebsferien oder Brückentage). An diesen Tagen ist die Sollarbeitszeit 0. Vergangene Tage können nicht geändert werden.',
} as const;
export const CLOSURE_SUBMIT_LABEL = 'Eintragen';
export const CLOSURE_FIELDS = {
  date: { label: 'Datum', required: true },
  label: { label: 'Bezeichnung (optional)' },
} as const;

/** What is in force today, then every change with who made it, newest start first. */
export function DatedHistory({
  today,
  note,
  label,
  children,
  start,
}: {
  today: ReactNode;
  note?: string | undefined;
  /** Names the list of changes. */
  label: string;
  /** The changes; without one, `start` says what has been in force from the beginning. */
  children?: ReactNode;
  start: string;
}) {
  return (
    <div className="grid grid-cols-1 gap-2 text-action">
      <p className="wrap-anywhere">
        Heute: <span className="font-medium">{today}</span>
      </p>
      {note && <SettingsNote text={note} />}
      {children ? (
        <ul aria-label={label} className="divide-y">
          {children}
        </ul>
      ) : (
        <SettingsNote text={start} />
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

export function ClosureDayRow({
  date,
  label,
  action,
}: {
  date: ReactNode;
  label: ReactNode;
  action?: ReactNode;
}) {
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

export function LoadingWords({ words }: { words: string }) {
  return (
    <Skeleton className="inline-block">
      <span className="invisible">{words}</span>
    </Skeleton>
  );
}

/** The card a group stands in until the page has its own frame. */
export function TimeGroupCard({ children }: { children: ReactNode }) {
  return (
    <Card>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
