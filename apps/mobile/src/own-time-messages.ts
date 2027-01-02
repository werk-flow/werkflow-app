import { SHARED_FAILURE_MESSAGES } from '@werkflow/copy/action-messages';
import { formatBerlin } from '@werkflow/copy/berlin-labels';
import { UNCALCULATED_CAUSE_LABELS } from '@werkflow/copy/time-account';
import type { CorrectionFailure } from '@/own-time/correction';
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
export const REVIEW_LABELS = {
  question: 'Rückfrage',
  in_review: 'Korrektur in Prüfung',
  month_closed: 'Monat abgeschlossen',
};
/** New words: the web has the answer's field there, and the phone only leads to it. */
export const ANSWER_ON_WEB = 'Im Browser antworten';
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
  nextStep: 'Ein Admin eröffnet es unter „Regeln & Export“.',
};

export const MONTHS_TITLE = 'Monatswerte';
export const NO_MONTHS = {
  title: 'Noch keine Monatswerte',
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

export const CORRECT = 'Korrigieren';
export const CORRECT_END = 'Ende korrigieren';
/** Which recorded time a correction moves, and what the server has for it. */
export const recordedTime = (edge: 'start' | 'end', timestamp: string): string =>
  `${edge === 'end' ? 'Ende' : 'Beginn'} ${formatBerlin(timestamp, 'time')}, ${formatBerlin(timestamp, 'weekdayDate')}`;

// The form of a correction: components/zeiterfassung/time-correction-dialog*.tsx and its modules.
export const CORRECTION_TITLE = 'Zeitkorrektur';
export const CORRECTION_NOTE = 'Deine Änderung geht zur Prüfung.';
/** New words: the phone keeps no correction, so it has to reach the server at once. */
export const CORRECTION_NEEDS_SIGNAL = 'Zum Einreichen brauchst du Empfang.';
export const CORRECTION_DAY = 'Datum';
export const CORRECTION_TIME = 'Neue Zeit';
export const CORRECTION_REASON = 'Grund';
export const CORRECTION_RELOAD = 'Eingaben verwerfen und Zeiten neu laden';
/** The web's „Speichern“ would leave open where: on this phone, or with the office (docs/technical/phone-design.md). */
export const CORRECTION_SEND = 'Zur Prüfung einreichen';
export const CORRECTION_FILED = 'Die Korrektur wurde zur Prüfung eingereicht.';
/** The unchanged time is a new sentence: on the web it reaches the office as a correction of nothing. */
export const TIME_PROBLEMS = {
  missing: 'Bitte gib Datum und Uhrzeit an.',
  unchanged: 'Diese Zeit ist schon so erfasst. Gib die richtige Zeit an.',
};
export const REASON_PROBLEMS = { missing: 'Bitte gib einen Grund an.' };
/**
 * Why a correction was not filed, and what to do next. The server's answer to the phone names fewer
 * causes than its answer to the web, so four sentences are new and cover each cause it may have.
 */
export const CORRECTION_FAILURES: Record<CorrectionFailure, string> = {
  offline:
    'Gerade kein Netz. Deine Angaben bleiben hier stehen. Reiche sie ein, sobald du wieder Empfang hast.',
  failed:
    'Das Einreichen hat nicht geklappt, aber deine Angaben bleiben hier stehen. Tippe noch einmal auf „Zur Prüfung einreichen“.',
  changed:
    'Der Eintrag hat sich geändert, oder die neue Zeit passt nicht zu deinen anderen Zeiten. Prüfe deine Zeiteinträge und korrigiere dann erneut.',
  closed_period: SHARED_FAILURE_MESSAGES.period_closed,
  invalid:
    'Mit dieser Zeit geht die Korrektur nicht. Das Ende muss nach dem Beginn liegen, und keine Zeit darf in der Zukunft liegen.',
  forbidden: 'Diesen Eintrag kannst du nicht korrigieren. Wende dich an dein Büro.',
  earlier_stands:
    'Diese Korrektur wurde schon mit anderen Angaben gesendet. Die frühere Fassung gilt, deine Änderungen sind nicht gespeichert.',
};
