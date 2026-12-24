import { STOPPED_REASONS, type StoppedStatus } from '@werkflow/copy/field-sync';
import { BERLIN_TIME_ZONE } from '@werkflow/domain/berlin';
import { chainIsOnlyNotes, type ClockDeviceView, type UnsentTimeEvent } from '@werkflow/domain/time-outbox';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';

// The clock's German words. They are the web's, word for word: the unsent time's from
// components/clock-unsent-events.tsx and components/clock-unsent-list.tsx, why it stopped from
// `@werkflow/copy/field-sync`. New words are marked (werk-flow/werkflow-planning#700).

export const UNSENT_TITLE = 'Noch nicht übertragen';
export const SEND_NOW = 'Jetzt senden';
export const SEND_AGAIN = 'Erneut senden';
export const DELETE = 'Löschen';
export const STORAGE_FAILED = 'Der Speicher deines Geräts hat nicht geantwortet. Bitte versuche es erneut.';

/** New words: the phone knows it from the server's answers, before a time is refused for it. */
export const PHONE_CLOCK_WRONG =
  'Die Uhr deines Geräts geht falsch. Stelle sie auf automatisch, sonst stimmen deine Zeiten nicht.';

type ChainStatus = 'pending' | StoppedStatus;
/** What the whole chain waits for: its first event's state. */
export function chainStatus(view: ClockDeviceView): ChainStatus {
  const status = view.events[0]?.status;
  return status === undefined || status === 'held' ? 'pending' : status;
}
export const CHAIN_LABELS: Record<ChainStatus, string> = {
  pending: 'Wartet auf Netz',
  failed: 'Nicht übertragen',
  conflict: 'Konflikt',
  correction: 'Korrektur nötig',
  unreadable: 'Nicht lesbar',
};

/** What happens next with the unsent time, or why it stopped. */
export function chainReason(view: ClockDeviceView): string {
  const status = chainStatus(view);
  if (status === 'pending')
    return 'Deine Zeiten sind auf diesem Gerät gespeichert und werden gesendet, sobald es Netz hat.';
  // New words: the web can reload itself and set the record aside, the phone updates the app.
  if (status === 'unreadable')
    return 'Eine Zeit auf diesem Gerät stammt aus einer anderen App-Version. Neue Zeiten warten dahinter. Aktualisiere die App.';
  // New words: on the phone every tap waits behind the notes, not only one without signal.
  if (chainIsOnlyNotes(view))
    return 'Die Uhr deines Geräts ging beim Senden falsch, deshalb sind die Zeiten unten nicht erfasst. Stelle die Uhr auf automatisch. Neue Zeiten werden erst wieder erfasst, wenn du die Zeiten unten gelöscht hast.';
  return STOPPED_REASONS[status](view.events[0]?.code ?? null);
}

/** The order that settles notes of a wrong clock: only the person knows the right times. */
export const NOTE_STEPS = [
  'Vergleiche die Zeiten unten mit deiner Zeiterfassung.',
  'Beantrage für jede Erfassung, die fehlt oder falsch ist, eine Zeitkorrektur mit den richtigen Zeiten.',
  'Lösche danach die Zeiten hier.',
];

const ACTIVITY_LABELS: Record<TimeActivitySelection['kind'], string> = {
  work: 'Arbeit',
  travel: 'Fahrt',
  break: 'Pause',
  standby: 'Bereitschaft',
  callout: 'Notdienst',
  internal_activity: 'Intern',
};
export function eventLabel(event: UnsentTimeEvent): string {
  if (event.status === 'unreadable') return 'Nicht lesbare Stempelzeit';
  if (event.action === 'end' || !event.selection) return 'Erfassung beendet';
  return `${ACTIVITY_LABELS[event.selection.kind]} gestartet`;
}
const DATE_TIME = new Intl.DateTimeFormat('de-DE', {
  timeZone: BERLIN_TIME_ZONE,
  dateStyle: 'medium',
  timeStyle: 'short',
});
/** 13.09.2026, 08:15 */
export const eventTime = ({ capturedAt }: UnsentTimeEvent): string => DATE_TIME.format(new Date(capturedAt));

/** The question before a person deletes what the phone holds unsent. Notes are their only record, so their times stand in it. */
export function deletionQuestion(view: ClockDeviceView): { title: string; message: string } {
  const { length } = view.events;
  const said =
    length === 1
      ? 'Die Stempelzeit wird von diesem Gerät gelöscht und nicht erfasst.'
      : `Die ${length} Stempelzeiten werden von diesem Gerät gelöscht und nicht erfasst.`;
  const times = view.events.map((event) => `${eventLabel(event)}: ${eventTime(event)}`);
  return {
    title: 'Nicht übertragene Zeiten löschen?',
    message: chainIsOnlyNotes(view) ? [said, '', ...times].join('\n') : said,
  };
}
