import { STOPPED_REASONS, type StoppedStatus } from '@werkflow/copy/field-sync';
import { describeActivity, TIME_ACTIVITY_LABELS, type ClockPickerMode } from '@werkflow/copy/clock-actions';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import type { ClockMarker, ShownClock } from '@werkflow/domain/shown-clock-rule';
import { BERLIN_TIME_ZONE } from '@werkflow/domain/berlin';
import {
  chainIsOnlyNotes,
  chainSessionRuns,
  type ClockDeviceView,
  type UnsentTimeEvent,
} from '@werkflow/domain/time-outbox';
import type { ClockState } from '@/clock/clock';

// The clock's German words. They are the web's, word for word: the unsent time's from
// components/clock-unsent-events.tsx and components/clock-unsent-list.tsx, why it stopped from
// `@werkflow/copy/field-sync`, the sheet's from components/clock-fab.tsx, clock-action-list.tsx and
// job-picker-modal.tsx. lib/conventions/phone-clock-words.test.ts compares both sides and names the new
// words, which are marked here (werk-flow/werkflow-planning#700).

const TIME = new Intl.DateTimeFormat('de-DE', {
  timeZone: BERLIN_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
});

export function clockButtonLabel(clock: LiveClockState | null): string {
  if (!clock) return 'Zeiterfassung öffnen';
  return clock.isClockedIn ? 'Laufende Zeiterfassung öffnen' : 'Zeiterfassung starten';
}
/** The sheet's title and the line under it: what runs since when, or what to do. */
export function clockHeading(clock: LiveClockState | null): { title: string; description: string | null } {
  if (!clock) return { title: 'Zeiterfassung', description: null };
  if (!clock.isClockedIn)
    return {
      title: 'Zeiterfassung starten',
      description: 'Wähle, womit du startest. Alles Weitere lässt sich jederzeit wechseln.',
    };
  const running = clock.currentActivity
    ? describeActivity(clock.currentActivity, clock.activeJobInfo)
    : 'Laufende Erfassung';
  return {
    title: 'Laufende Zeiterfassung',
    description: clock.statusStartedAt
      ? `${running} · seit ${TIME.format(new Date(clock.statusStartedAt))} Uhr`
      : running,
  };
}
export const pickerHeading: Record<ClockPickerMode, { title: string; description: string }> = {
  clock_in: { title: 'Einstempeln', description: 'Wähle einen Auftrag aus (optional)' },
  switch: { title: 'Auftrag wechseln', description: 'Wähle den neuen Auftrag' },
  resume: { title: 'Arbeit fortsetzen', description: 'Wähle den Auftrag für die Fortsetzung' },
};
export const WITHOUT_JOB = 'Ohne Auftrag';
export const MARKER_LABELS: Record<NonNullable<ClockMarker>, string> = {
  waiting: 'Wartet auf Netz',
  sending: 'Wird übertragen',
  offline: 'Ohne Netz',
};
/** What the pill beside the clock says; null where the panel of the unsent time `view` says it. */
export const pillOf = ({ marker }: ShownClock, view: ClockDeviceView | null): ClockMarker =>
  view ? null : marker;
export const CLOCK_LOADING = 'Zeitstatus wird geladen…';
export const CLOCK_FAILED = 'Der Zeitstatus konnte nicht sicher geladen werden.';
/** New words: the tap waits in the open app, and its time stays the one of the tap. */
export const TAP_NOT_SAVED =
  'Deine Zeit ist noch nicht gespeichert. Versuche es erneut, die Uhrzeit bleibt erhalten.';
/** New words: a session that is unusually long, or from before the activities, has its steps only on the web. */
export const NEEDS_REVIEW =
  'Diese Erfassung kannst du nur im Browser prüfen und beenden. Danach stempelst du hier wieder.';
export const OPEN_ON_WEB = 'Im Browser öffnen';
export const RETURN_TO_SETTLE =
  'Wähle nach der nächsten Anmeldung wieder diese Organisation aus und öffne die Uhr, um die Zeiten zu klären.';
export const RETURN_TO_ORGANIZATION = 'wenn du dich hier wieder anmeldest und diese Organisation auswählst';
export const UPDATE_FIRST = 'Aktualisiere zuerst die App.';
export const SWITCH_TO_CLOCK = 'Wechsle in die jeweilige Organisation und öffne dort die Uhr.';
export const SETTLE_HERE_AFTER_UPDATE = 'Öffne dann hier die Uhr und kläre die nicht erfassten Zeiten.';
export const SWITCH_TO_SEND = 'Wechsle zum Senden in die jeweilige Organisation.';
export const elsewhereMessage = (what: string): string =>
  `Für mindestens eine andere Organisation warten noch ${what}.`;
export const lostAccessMessage = (what: string): string =>
  `Für eine oder mehrere Organisationen, auf die du keinen Zugriff mehr hast, warten noch ${what}. Kläre sie mit dem jeweiligen Büro.`;
export const WEB_OPEN_FAILED =
  'Du kannst die Zeiterfassung gerade nicht im Browser öffnen. Versuche es erneut.';
export const PAGE_OPEN_FAILED = 'Du kannst die Seite gerade nicht im Browser öffnen. Versuche es erneut.';
/** New words, for every screen: a stop must not wait until somebody opens the clock. */
export const TIME_STOPPED = 'Auf diesem Gerät liegen noch Zeiten, die nicht erfasst wurden.';
export const OPEN_CLOCK = 'Zeiterfassung öffnen';

export const UNSENT_TITLE = 'Noch nicht übertragen';
export const SEND_NOW = 'Jetzt senden';
export const SEND_AGAIN = 'Erneut senden';
export const DELETE = 'Löschen';
/** The server can require an update while the end question is open. */
export const END_AFTER_UPDATE =
  'Die Erfassung konnte nicht beendet werden. Aktualisiere zuerst die App und beende dann die Erfassung.';
export const CHANGE_PENDING = 'Wird bearbeitet';
export const CORRECT_ON_WEB = 'Zeitkorrektur im Browser beantragen';
export const STORAGE_FAILED = 'Der Speicher deines Geräts hat nicht geantwortet. Bitte versuche es erneut.';

/** New words: the phone knows it from the server's answers. With signal it takes no tap until its clock is right. */
export const WRONG_CLOCK: Record<NonNullable<ClockState['wrongClock']>, string> = {
  refused:
    'Die Uhr deines Geräts geht falsch. Stelle sie auf automatisch, dann kannst du hier wieder stempeln.',
  unproven:
    'Die Uhr deines Geräts geht falsch. Stelle sie auf automatisch, sonst stimmen deine Zeiten nicht.',
};

type ChainStatus = 'pending' | StoppedStatus;
/** What the whole chain waits for: its first event's state. A held one waits behind the clock's own record. */
export function chainStatus(view: ClockDeviceView): ChainStatus {
  const status = view.events[0]?.status ?? 'pending';
  return status === 'held' ? 'unreadable' : status;
}
const CHAIN_LABELS: Record<ChainStatus, string> = {
  pending: 'Wartet auf Netz',
  failed: 'Nicht übertragen',
  conflict: 'Konflikt',
  correction: 'Korrektur nötig',
  unreadable: 'Nicht lesbar',
};

/** What the panel's pill says: the chain's state, and with signal that a pending one is on its way (decision 0010). */
export function chainPill(
  view: ClockDeviceView,
  { marker }: ShownClock,
  outdated: boolean,
): { state: ChainStatus | 'sending'; label: string } {
  const state = chainStatus(view);
  if (state === 'pending' && outdated) return { state, label: 'Wartet auf Update' };
  return state === 'pending' && marker === 'sending'
    ? { state: marker, label: MARKER_LABELS[marker] }
    : { state, label: CHAIN_LABELS[state] };
}

/** New words, by the code of a failed time whose own reason names a step that an app that is too old cannot take. */
const FAILED_BEFORE_UPDATE: Partial<Record<string, string>> = {
  expired:
    'Diese Zeiten warten seit mehr als 7 Tagen. Erst nach dem Update versucht WerkFlow wieder automatisch, sie zu senden. Du kannst schon jetzt eine Zeitkorrektur beantragen oder die Zeiten löschen.',
  organization_mismatch:
    'Diese Zeiten gehören zu einer anderen Organisation. Aktualisiere zuerst die App. Wechsle dann zur anderen Organisation und tippe auf „Erneut senden“.',
};

/** What happens next with the unsent time, or why it stopped. */
export function chainReason(view: ClockDeviceView, outdated: boolean): string {
  const status = chainStatus(view);
  // New words: signal alone does not send from an app that is too old (werk-flow/werkflow-planning#701).
  if (status === 'pending' && outdated)
    return 'Deine Zeiten sind auf diesem Gerät gespeichert und werden nach dem Update gesendet.';
  if (status === 'pending')
    return 'Deine Zeiten sind auf diesem Gerät gespeichert und werden gesendet, sobald es Netz hat.';
  // New words: the web can reload itself and set the record aside, the phone updates the app. Behind a
  // record in front of notes nothing is sent once it is gone: the notes are settled next.
  if (view.events[0]?.status === 'held')
    return 'Die gespeicherte Uhr auf diesem Gerät stammt aus einer anderen App-Version. Deine Zeiten bleiben gespeichert. Aktualisiere die App, damit es weitergeht.';
  if (status === 'unreadable')
    return chainIsOnlyNotes(view)
      ? 'Eine Zeit auf diesem Gerät stammt aus einer anderen App-Version. Aktualisiere die App. Bleibt die Zeit stehen, lösche sie hier. Danach siehst du, was du mit den übrigen Zeiten tun kannst.'
      : 'Eine Zeit auf diesem Gerät stammt aus einer anderen App-Version. Alle anderen Zeiten warten dahinter. Aktualisiere die App.';
  // New words: on the phone every tap waits behind the notes, not only one without signal.
  if (chainIsOnlyNotes(view))
    return 'Die Uhr deines Geräts ging beim Senden falsch, deshalb werden die Zeiten unten nicht mehr gesendet. Stelle die Uhr auf automatisch. Neue Zeiten werden erst wieder erfasst, wenn du die Zeiten unten gelöscht hast.';
  const code = view.events[0]?.code ?? null;
  const reason = STOPPED_REASONS[status](code);
  if (status !== 'failed' || !outdated || code === 'outside_recording_window') return reason;
  // New words: „Erneut senden“ is not offered now, and „Löschen“ must not look like the only step left.
  return (
    (code && FAILED_BEFORE_UPDATE[code]) ?? `${reason} Nach dem Update kannst du die Zeiten erneut senden.`
  );
}

/** What settles a stopped chain of a session the server still holds open: a correction beside it would count the time twice. */
const OPEN_SESSION = 'Diese Zeiten gehören zu einer Zeiterfassung, die noch läuft. So gehst du vor:';
const openSessionSteps = (onlyNotes: boolean): string[] => [
  'Notiere dir die Zeiten unten.',
  'Lösche sie hier.',
  'Beende die laufende Zeiterfassung über die Uhr.',
  `Beantrage dann eine Zeitkorrektur mit ${onlyNotes ? 'den richtigen' : 'diesen'} Zeiten.`,
];
/** The order that settles notes of a wrong clock: only the person knows the right times. */
const NOTE_STEPS = [
  'Vergleiche die Zeiten unten mit deiner Zeiterfassung.',
  'Beantrage für jede Erfassung, die fehlt oder falsch ist, eine Zeitkorrektur mit den richtigen Zeiten.',
  'Lösche danach die Zeiten hier.',
];
/** The steps that settle the chain in their order, beside the server's clock `confirmed`; null when its buttons say it all. */
export function chainSteps(
  view: ClockDeviceView,
  confirmed: LiveClockState | null,
): { intro: string; steps: string[] } | null {
  // What this version cannot read is settled first, and an update may still send the times behind it.
  if (['pending', 'unreadable'].includes(chainStatus(view))) return null;
  const onlyNotes = chainIsOnlyNotes(view);
  if (chainSessionRuns(view, confirmed)) return { intro: OPEN_SESSION, steps: openSessionSteps(onlyNotes) };
  return onlyNotes ? { intro: 'So gehst du vor:', steps: NOTE_STEPS } : null;
}

export function eventLabel(event: UnsentTimeEvent): string {
  if (event.status === 'unreadable') return 'Nicht lesbare Stempelzeit';
  if (event.action === 'end' || !event.selection) return 'Erfassung beendet';
  return `${TIME_ACTIVITY_LABELS[event.selection.kind]} gestartet`;
}
const DATE_TIME = new Intl.DateTimeFormat('de-DE', {
  timeZone: BERLIN_TIME_ZONE,
  dateStyle: 'medium',
  timeStyle: 'short',
});
/** 13.09.2026, 08:15 */
export const eventTime = ({ capturedAt }: UnsentTimeEvent): string => DATE_TIME.format(new Date(capturedAt));

/**
 * The question before a person deletes what the phone holds unsent. The times of notes, and of a session
 * that still runs, are the person's only record, so they stand in it.
 */
export function deletionQuestion(
  view: ClockDeviceView,
  confirmed: LiveClockState | null,
): { title: string; message: string } {
  const { length } = view.events;
  const said =
    length === 1
      ? 'Die Stempelzeit wird von diesem Gerät gelöscht und nicht erfasst.'
      : `Die ${length} Stempelzeiten werden von diesem Gerät gelöscht und nicht erfasst.`;
  const times = view.events.map((event) => `${eventLabel(event)}: ${eventTime(event)}`);
  return {
    title: 'Nicht übertragene Zeiten löschen?',
    message:
      chainIsOnlyNotes(view) || chainSessionRuns(view, confirmed) ? [said, '', ...times].join('\n') : said,
  };
}

export const UNAVAILABLE_INSTRUCTION = 'Zugehöriger Arbeitsschritt nicht verfügbar';
