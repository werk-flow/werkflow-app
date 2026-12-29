export const COMPARE = 'Versionen vergleichen';
export const OLD_SIGNED = 'Unterschriebene Version';
export const OLD_ANSWER = 'Beantwortete Version';
export const CURRENT = 'Aktuelle Version';
export const REQUIRED = 'Ja';
export const NOT_REQUIRED = 'Nein';
export const OFFICE_FAILED = 'Die Kundenentscheidung konnte nicht gelöscht werden. Bitte versuche es erneut.';
export const MISSING = 'Keine Angabe';
export const REPLACED = { photo: 'Foto ersetzt', file: 'Anhang ersetzt' };
export const REMOVED = { photo: 'Foto entfernt', file: 'Anhang entfernt' };
export const ADDED = { photo: 'Foto hinzugefügt', file: 'Anhang hinzugefügt' };
export const ATTACHMENT_ROLE = { supporting_evidence: 'Nachweis', closure_proof: 'Abschlussnachweis' };
export const ATTACHMENTS = 'Anhänge';
export const COMPARE_FAILED =
  'Die aktuelle Version konnte nicht geladen werden. Die Kundenentscheidung bleibt auf diesem Gerät.';
export const SIGNAL = 'Für den Vergleich brauchst du Netz. Die Kundenentscheidung bleibt auf diesem Gerät.';
export const VOIDED =
  'Das Büro hat den Arbeitsnachweis für ungültig erklärt. Du kannst keine neue Kundenentscheidung einholen.';
export const ANSWERED =
  'Für diese Version ist bereits eine Kundenentscheidung erfasst. Sie wird jetzt angezeigt.';
export const UNCHANGED =
  'Die Version ist unverändert. Kläre mit dem Büro, warum die Kundenentscheidung nicht übertragen wurde.';
export const SAME_CONTENT = 'Die Angaben in beiden Versionen sind gleich.';
export const SHOW = 'Aktuelle Version vorlegen';
export const OFFICE = 'Dem Büro überlassen';
export const OFFICE_QUESTION = {
  title: 'Kundenentscheidung auf diesem Gerät löschen?',
  message:
    'Die bisherige Antwort und die Unterschrift werden auf diesem Gerät gelöscht. Bitte kläre den Fall mit dem Büro.',
};
export const FRESH =
  'Für die aktuelle Version brauchst du eine neue Kundenentscheidung. Sie ersetzt die bisherige Antwort und Unterschrift auf diesem Gerät.';
export const CANCEL_REVIEW = 'Ohne Antwort zurück';
export const EXIT_CONFIRM =
  'Die neuen Eingaben gehen verloren. Die bisherige Kundenentscheidung bleibt auf dem Gerät.';
export const versionNumber = (n: number) => `Version ${n}`;
