import { clockJobLabel, TIME_ACTIVITY_LABELS } from '@werkflow/copy/clock-actions';
import { greeting } from '@werkflow/copy/greeting';
import { recentTimeLabel } from '@werkflow/copy/recent-time-label';
import { BERLIN_TIME_ZONE, formatBerlinLocalDate } from '@werkflow/domain/berlin';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { END_AFTER_UPDATE } from '@/clock-messages';
import { timeOf } from '@/heute/visits';
import type { NoAnswer } from '@/session/auth';
import type { DayState } from '@/store/day';

// The German words of „Heute“. They are the web's, word for word: the day's from
// components/dashboard/worker-start-sections.tsx, the clock's from components/clock-fab.tsx and
// components/zeiterfassung/zeiterfassung-dashboard-hero.tsx, the visit's from
// components/auftraege/work-pack/. lib/conventions/phone-today-words.test.ts compares both sides and
// names the new words, which are marked here (werk-flow/werkflow-planning#702).

const DATE = new Intl.DateTimeFormat('de-DE', {
  timeZone: BERLIN_TIME_ZONE,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
/** „Freitag, 11. Dezember“ */
export const dateLine = (now: Date): string => DATE.format(now);
/** „Guten Morgen, Jonas.“ The profile has first and last name in one text, so its first word stands for the first name. */
export const greetingLine = (now: Date, name: string | null): string =>
  greeting(now, name?.trim().split(/\s+/)[0] ?? null);

/** „07:12“. An earlier day is named, so its time never reads as today's. */
const timeSince = (instant: string, now: Date): string =>
  formatBerlinLocalDate(instant) < formatBerlinLocalDate(now)
    ? recentTimeLabel(instant, now)
    : timeOf(instant);

/** What runs since when: „Arbeit seit 07:12 Uhr“. */
export function activityLine(
  { isClockedIn, currentActivity, statusStartedAt }: LiveClockState,
  now: Date,
): string {
  if (!isClockedIn) return 'Nicht eingestempelt';
  const activity = currentActivity ? TIME_ACTIVITY_LABELS[currentActivity.kind] : 'Laufende Erfassung';
  return statusStartedAt ? `${activity} seit ${timeSince(statusStartedAt, now)} Uhr` : activity;
}
/** The job the running time counts for; null without one, and while a break runs. */
export const jobLine = ({ currentActivity, activeJobInfo }: LiveClockState): string | null =>
  currentActivity?.allocationKind === 'job' ? clockJobLabel(activeJobInfo) : null;

export const TOTAL = 'Gesamtzeit';
/** In place of a total the phone cannot count. */
export const NO_TOTAL = '—';
/** New words: the end is one tap away on this card, so it asks first. */
export const endQuestion = (clock: LiveClockState, now: Date): { title: string; message: string } => ({
  title: 'Erfassung beenden?',
  message: activityLine(clock, now),
});
export const END = 'Erfassung beenden';
export const endFailed = (outdated: boolean): { title: string; message: string } => ({
  title: END,
  message: outdated
    ? END_AFTER_UPDATE
    : 'Die Erfassung konnte nicht beendet werden. Bitte versuche es erneut.',
});

/** The pill of a visit the clock runs on. */
export const VISIT_STATES = { work: 'Läuft', travel: 'Fahrt', break: 'Pause' };
/** New word, from the signed-off picture: in front of the times of the visit the clock runs on. */
export const NOW_AT = 'Jetzt';
export const CALL = 'Anrufen';
export const ROUTE = 'Route';
export const callLabel = (name: string | null): string => `${name ?? 'Kontakt'} anrufen`;
export const routeLabel = (address: string): string => `Navigation zu ${address} öffnen`;
/** New words: the phone has no app for it, so the person gets what they need to go on. */
export const callFailed = (number: string): { title: string; message: string } => ({
  title: 'Anruf nicht möglich',
  message: `Dieses Gerät konnte den Anruf nicht starten. Die Nummer ist ${number}.`,
});
export const routeFailed = (address: string): { title: string; message: string } => ({
  title: 'Karte nicht geöffnet',
  message: `Dieses Gerät konnte keine Karten-App öffnen. Die Adresse ist ${address}.`,
});

/** Keep the last confirmation visible until the day itself comes back, also after access was confirmed. */
export function asOf({
  loading,
  noAnswer,
  confirmedAt,
}: Pick<DayState, 'loading' | 'noAnswer' | 'confirmedAt'>): string | null {
  if (!confirmedAt || (!loading && !noAnswer)) return null;
  return noAnswer === 'offline' ? `Offline · Stand ${timeOf(confirmedAt)}` : `Stand ${timeOf(confirmedAt)}`;
}

/** When the server confirmed what is shown. New: „Stand“ alone, with signal. */
export function packAge(noAnswer: NoAnswer | null, confirmedAt: string, now = new Date()): string {
  const time = timeSince(confirmedAt, now);
  return noAnswer === 'offline' ? `Offline · Stand ${time}` : `Stand ${time}`;
}

export const FREE_DAY = {
  title: 'Keine Einsätze heute',
  reason: 'Heute ist nichts für dich geplant.',
  nextStep: 'Erwartest du einen Einsatz, frag im Büro nach.',
};
export const NO_DAY_TITLE = 'Keine Einsätze auf diesem Gerät';
/** After a failed answer the banner above holds the next step. */
export const NO_DAY_STEP: Record<NoAnswer, string | null> = {
  offline: 'Sobald du wieder Netz hast, erscheinen deine Einsätze hier.',
  failed: null,
};
