import type { UnsentEventStatus } from '@werkflow/domain/time-outbox-status';

// How the clock names the events a phone holds unsent (decision record 0010,
// the 2026-11-11 amendment "the time outbox"): the app's clock sheet and the
// page a phone shows without signal render the same list.

export type StoppedStatus = Exclude<UnsentEventStatus, 'pending' | 'held'>;

/** Why the server refused an event, by its code. An unknown code gets the neutral sentence. */
const REFUSAL_REASONS: Partial<Record<string, string>> = {
  forbidden: 'Du hast für diesen Auftrag oder diese Organisation keine Berechtigung mehr.',
  organization_mismatch:
    'Diese Zeiten gehören zu einer anderen Organisation. Wechsle dorthin und sende sie erneut.',
  closed_period:
    'Der Monat dieser Zeiten ist bereits abgeschlossen. Ein Admin muss ihn zuerst wieder öffnen.',
  outside_recording_window: 'Diese Zeiten sind älter als 7 Tage und können nicht mehr übertragen werden.',
  expired:
    'Diese Zeiten warten seit mehr als 7 Tagen. WerkFlow versucht weiter, sie zu senden. Du kannst eine Korrektur beantragen oder sie löschen.',
};

/** What changed on the server, by the conflict's code. */
const CONFLICT_REASONS: Partial<Record<string, string>> = {
  unconfirmed_online:
    'Die Verbindung brach ab, als du gestempelt hast. Vielleicht ist die Zeit schon erfasst: Prüfe deine Zeiterfassung. Stimmt sie, lösche die Zeiten hier. Fehlt etwas, beantrage eine Korrektur.',
  version_conflict:
    'Deine Zeiterfassung wurde inzwischen geändert, zum Beispiel vom Büro oder auf einem anderen Gerät. Die Zeiten unten sind nicht erfasst.',
  office_changed:
    'Das Büro hat inzwischen etwas geändert: Der Auftrag ist gesperrt oder abgeschlossen, oder für den Tag ist Urlaub eingetragen. Die Zeiten unten sind nicht erfasst.',
  recovery_required:
    'Deine laufende Erfassung ist ungewöhnlich lang und muss zuerst geprüft werden. Die Zeiten unten sind nicht erfasst.',
};

export const STOPPED_REASONS: Record<StoppedStatus, (code: string | null) => string> = {
  failed: (code) =>
    (code && REFUSAL_REASONS[code]) ??
    'Der Server hat diese Zeiten nicht angenommen. Sie sind nicht erfasst.',
  conflict: (code) =>
    (code && CONFLICT_REASONS[code]) ??
    'Der Stand deiner Zeiterfassung hat sich geändert. Die Zeiten unten sind nicht erfasst.',
  correction: (code) =>
    code === 'device_clock_wrong'
      ? 'Die Uhr deines Geräts ging beim Senden falsch, deshalb werden die Zeiten unten nicht mehr gesendet. Stelle die Uhr auf automatisch. Neue Zeiten ohne Netz werden erst wieder erfasst, wenn du die Zeiten unten gelöscht hast.'
      : 'Diese Zeiten sind älter als 24 Stunden und werden nicht mehr automatisch erfasst. Beantrage eine Zeitkorrektur, das Büro prüft sie.',
  // Behind a record in front of a wrong clock's times nothing is sent once it is gone: those are settled next.
  unreadable: (code) =>
    code === 'device_clock_wrong'
      ? 'Eine Stempelzeit auf diesem Gerät stammt aus einer anderen App-Version und kann hier nicht gelesen werden. Lade die App neu. Bleibt sie stehen, lege sie beiseite: Sie bleibt auf dem Gerät. Danach siehst du, was du mit den übrigen Zeiten tun kannst.'
      : 'Eine Stempelzeit auf diesem Gerät stammt aus einer anderen App-Version und kann hier nicht gelesen werden. Neue Stempelzeiten warten dahinter. Lade die App neu. Bleibt sie stehen, lege sie beiseite: Sie bleibt auf dem Gerät, und deine neuen Stempelzeiten werden wieder übertragen.',
};
