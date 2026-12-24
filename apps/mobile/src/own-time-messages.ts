import { formatBerlin } from '@werkflow/copy/berlin-labels';
import { UNCALCULATED_CAUSE_LABELS } from '@werkflow/copy/time-account';
import type { OwnTimeAccount } from '@/own-time/own-time';
import type { NoAnswer } from '@/session/auth';

// The German words of the person's own time and Zeitkonto. They are the web's, word for word: the
// entries' from components/zeiterfassung/entry-history*.tsx, the Zeitkonto's from its page and
// components/zeiterfassung/time-account-overview-lists.tsx. Those of an activity, a state and a figure
// are shared in `@werkflow/copy`. lib/conventions/phone-own-time-words.test.ts compares both sides and
// names the new words, which are marked here (werk-flow/werkflow-planning#702).

export const ENTRIES_TITLE = 'Zeiteinträge';
/** The reason and the next step are new words: the web names its filters there, and the phone has none. */
export const NO_ENTRIES = {
  title: 'Keine Einträge gefunden',
  reason: 'In diesem Zeitraum hast du keine Zeiten erfasst.',
  nextStep: 'Sobald du die Zeiterfassung startest, stehen deine Zeiten hier.',
};
export const ENTRIES_FAILED = 'Die Einträge konnten nicht geladen werden';
export const ADDED_LATER = 'Nachgetragen';
export const REVIEW_LABELS = { in_review: 'Korrektur in Prüfung', month_closed: 'Monat abgeschlossen' };
/** A job as the web's Verlauf names it: by its number alone when it has no title (`jobOption` in lib/jobs/option-server.ts). */
export const jobLabel = ({ jobNumber, title }: { jobNumber: string | null; title: string }): string =>
  [jobNumber, title].filter(Boolean).join(' · ') || '—';
/** The days a screen shows. The web has two date fields here. */
export const dateRange = (from: string, to: string): string =>
  `${formatBerlin(from, 'date')} – ${formatBerlin(to, 'date')}`;

export const ACCOUNT_TITLE = 'Zeitkonto';
export const ACCOUNT_FAILED = 'Dein Zeitkonto konnte nicht geladen werden';
export const BALANCE_LABEL = 'Aktueller Saldo';
export const openedOn = (date: string): string => `Eröffnet am ${formatBerlin(date, 'date')}`;
export const NO_ACCOUNT = {
  title: 'Noch kein Zeitkonto',
  reason: 'Dein Zeitkonto wurde noch nicht eröffnet. Deine Zeiten werden trotzdem erfasst.',
  nextStep: 'Ein Admin eröffnet es unter „Zeitregeln & Lohnexport“.',
};

export const MONTHS_TITLE = 'Monatsabschlüsse';
export const NO_MONTHS = {
  title: 'Noch keine Monatsabschlüsse',
  reason: 'Das Büro hat noch keinen Monat für dich vorbereitet.',
  nextStep: 'Danach stehen hier deine Monatswerte.',
};
export const MONTH_FIGURES = [
  ['Soll', 'targetMinutes'],
  ['Gewertet', 'creditedMinutes'],
  ['Differenz', 'periodDeltaMinutes'],
] as const;
/** What a screen reader says for the „—“ of a month without values: not calculated is not zero. */
export const NOT_CALCULATED = 'nicht berechnet';
/** Why a month has no values. New words: a cause this version does not know stays unnamed. */
export function notCalculated(causes: readonly string[]): string {
  const known = Object.entries(UNCALCULATED_CAUSE_LABELS).flatMap(([cause, label]) =>
    causes.includes(cause) ? [label] : [],
  );
  return known.length > 0 ? `Nicht berechnet: ${known.join(' · ')}` : 'Nicht berechnet';
}

export const BOOKINGS_TITLE = 'Kontobewegungen';
export const NO_BOOKINGS = {
  title: 'Noch keine Kontobewegungen',
  reason: 'Auf deinem Zeitkonto wurde noch nichts korrigiert, ausgezahlt oder gestrichen.',
  nextStep: 'Jede solche Buchung erscheint hier.',
};
/** What an incomplete list leaves out; null for a complete one. */
export const olderMonths = ({ periods, hasMorePeriods }: OwnTimeAccount): string | null =>
  hasMorePeriods
    ? `Hier stehen die letzten ${periods.length} Monate. Ältere Monate sind im Saldo enthalten.`
    : null;
export const olderBookings = ({ events, hasMoreEvents }: OwnTimeAccount): string | null =>
  hasMoreEvents
    ? `Hier stehen die letzten ${events.length} Kontobewegungen. Ältere Bewegungen sind im Saldo enthalten.`
    : null;

/** New words: the phone keeps no own time, so without signal and without an earlier answer there is none. */
const NO_SIGNAL =
  'Du bist offline. Deine Zeiten und dein Zeitkonto stehen hier, sobald du wieder Empfang hast.';
/** What stands in place of own time when the server did not answer. */
export const noOwnTime = (noAnswer: NoAnswer, failed: string): string =>
  noAnswer === 'offline' ? NO_SIGNAL : failed;
