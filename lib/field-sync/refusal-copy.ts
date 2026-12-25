import type { FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import type { FieldSyncKind } from './operations';

// How Aufgaben tells Admin and Büro about a colleague's phone work the server
// refused (decision record 0010, the refusal record amendment). The phone's
// own sentences to the person are in `@werkflow/copy/field-sync`. „Du“ is the
// office reader here, never the person who captured the work. The record keeps
// no payload, so no sentence says what was captured.

/** The codes of a recorded refusal: the rest settle nothing, wait on the phone or belong to another organization. */
type RecordedCode = Exclude<
  FieldSyncVerdict['code'],
  | 'accepted'
  | 'replayed'
  | 'organization_mismatch'
  | 'unauthenticated'
  | 'unavailable'
  | 'upload_missing'
  | 'update_required'
>;

/** What the person captured. TypeScript fails on a kind without a name. */
const WORK_NAMES: Record<FieldSyncKind, string> = {
  'time.transition': 'Stempelzeit',
  'time.correction_request': 'Zeitkorrektur',
  'work_artifact.draft': 'Entwurf eines Arbeitsnachweises',
  'work_artifact.customer_decision': 'Kundenentscheidung',
  // A customer's signature is uploaded and registered like a photo, and the record does not tell them apart.
  'document.register': 'Foto oder Unterschrift',
  'material.booking': 'Materialbuchung',
  'job.visit_outcome': 'Rückmeldung zum Besuch',
};

/** Why the server refused it, for every kind without its own sentence. TypeScript fails on a code without one. */
const REASONS: Record<RecordedCode, string> = {
  forbidden:
    'Dafür fehlte die Berechtigung, zum Beispiel weil der Auftrag nicht oder nicht mehr zugewiesen war.',
  not_found: 'Der Auftrag wurde nicht gefunden. Vielleicht wurde er gelöscht.',
  closed_period: 'Der Monat ist bereits abgeschlossen. Ein Admin muss ihn zuerst wieder öffnen.',
  invalid: 'Die Angaben waren unvollständig oder passten nicht zusammen.',
  outside_recording_window:
    'Die Zeit kam mehr als 7 Tage nach dem Stempeln an und wird deshalb nicht mehr erfasst.',
  idempotency_conflict:
    'Dieselbe Eingabe kam schon einmal mit anderem Inhalt an. Diese Fassung wurde nicht übernommen.',
  version_conflict: 'Der Auftrag war inzwischen auf einem anderen Stand.',
  office_changed: 'Der Auftrag wurde inzwischen geändert, abgeschlossen oder storniert.',
  recovery_required: 'Eine Zeiterfassung lief ungewöhnlich lange und musste zuerst geprüft werden.',
  correction_required:
    'Die Zeit kam mehr als 24 Stunden nach dem Stempeln an. Dafür ist eine Zeitkorrektur nötig.',
  device_clock_wrong:
    'Die Uhr des Handys ging beim Senden falsch. Auf die angezeigte Uhrzeit ist deshalb kein Verlass.',
  completion_blocked:
    'Der Auftrag ließ sich nicht abschließen, weil noch etwas offen war, zum Beispiel eine laufende Zeit, ein Pflichtpunkt oder ein Nachweis.',
};

/** Where a code means something else for one kind. */
const REASONS_OF_KIND: Partial<Record<FieldSyncKind, Partial<Record<RecordedCode, string>>>> = {
  'time.transition': {
    version_conflict:
      'Die Zeiterfassung war inzwischen auf einem anderen Stand, zum Beispiel durch eine Änderung im Büro oder auf einem anderen Gerät.',
    office_changed: 'Der Auftrag war gesperrt oder abgeschlossen, oder für den Tag war Urlaub eingetragen.',
  },
  'time.correction_request': {
    forbidden: 'Dafür fehlte die Berechtigung, oder der Zeiteintrag, um den es geht, wurde nicht gefunden.',
    version_conflict:
      'Die erfasste Zeit wurde inzwischen geändert, oder es gab dazu schon eine offene Zeitkorrektur.',
    office_changed: 'Die Zeitkorrektur wurde inzwischen schon bearbeitet.',
  },
  'work_artifact.draft': {
    not_found:
      'Eine Angabe im Entwurf wurde nicht gefunden: der Einsatzort, der Punkt der Arbeitsanweisung oder die zuständige Person.',
    version_conflict:
      'Diesen Arbeitsnachweis gab es schon. Der Entwurf vom Handy hat ihn nicht überschrieben.',
    office_changed: 'Der Arbeitsnachweis wurde inzwischen ungültig gesetzt.',
  },
  'work_artifact.customer_decision': {
    forbidden:
      'Dafür fehlte die Berechtigung, oder der Arbeitsnachweis oder die Unterschrift ließ sich nicht zuordnen.',
    version_conflict: 'Für diese Version war bereits eine Kundenentscheidung erfasst.',
    office_changed:
      'Der Arbeitsnachweis wurde inzwischen geändert oder ungültig gesetzt, oder die Unterschrift wurde gelöscht. Die Entscheidung gilt deshalb nicht für die aktuelle Version.',
  },
  'material.booking': {
    not_found: 'Der Auftrag, das Material oder das Lager wurde nicht gefunden.',
    version_conflict: 'Es war weniger Material entnommen oder verfügbar, als gebucht werden sollte.',
    office_changed:
      'Das Material am Auftrag wurde inzwischen geändert oder entfernt, oder der Artikel oder das Lager ist archiviert.',
  },
  'job.visit_outcome': {
    forbidden: 'Der Auftrag war schon abgeschlossen oder storniert, oder er war nicht mehr zugewiesen.',
    office_changed: 'Der Auftrag wurde abgeschlossen oder storniert, bevor die Rückmeldung angekommen ist.',
  },
};

// A release after this one may record a kind or a code this build does not know (environments.md,
// the migration rule), so both lookups take any text.
const names: ReadonlyMap<string, string> = new Map(Object.entries(WORK_NAMES));
const reasons: ReadonlyMap<string, string> = new Map(Object.entries(REASONS));
const reasonsOfKind: ReadonlyMap<string, string> = new Map(
  Object.entries(REASONS_OF_KIND).flatMap(([kind, own]) =>
    Object.entries(own).map(([code, sentence]): [string, string] => [`${kind} ${code}`, sentence]),
  ),
);

/** The recorded kind as the office reads it. */
export function refusedWorkName(kind: string): string {
  return names.get(kind) ?? 'Eingabe vom Handy';
}

/** Why the server refused the recorded operation, as the office reads it. */
export function refusedWorkReason(kind: string, code: string): string {
  return (
    reasonsOfKind.get(`${kind} ${code}`) ??
    reasons.get(code) ??
    'WerkFlow konnte die Eingabe nicht übernehmen.'
  );
}

/** The settle action, and what the reader should know before and after it. */
export const SETTLE_REFUSAL_COPY = {
  action: 'Als erledigt markieren',
  before:
    'WerkFlow kennt den Inhalt der Eingabe nicht. Frag bei der Person nach und ergänze, was fehlt. Markiere den Eintrag danach als erledigt.',
  after: 'Auf dem Handy kann die Eingabe noch stehen. Die Person löscht sie dort selbst.',
  failures: { not_found: 'Diesen Eintrag gibt es nicht mehr.' },
  fallback: 'Der Eintrag konnte nicht als erledigt markiert werden. Versuche es in einem Moment erneut.',
} as const;
