/** Under „Fotos“ of a case with a checked photo, which most of them are. */
export const PHOTO_CHECK_NOTE =
  'Die Hinweise und Angaben unter den Fotos kommen von der KI und können falsch sein.';

// Why a photo link or a deletion failed, in the words the office reads.

export const PHOTO_LINK_FAILED = 'Der Link konnte nicht erstellt werden. Bitte versuche es erneut.';
export const PHOTO_CASE_DELETE_FAILED = 'Löschen hat nicht geklappt. Bitte versuche es erneut.';

export const PHOTO_REQUEST_WITHDRAW_FAILED = 'Zurücknehmen hat nicht geklappt. Bitte versuche es erneut.';

export const PHOTO_CASE_REFUSALS: Readonly<Record<string, string>> = {
  organization_changed: 'Du hast inzwischen den Betrieb gewechselt. Lade die Seite neu.',
  automation_not_released: 'Diese Automation ist für deinen Betrieb nicht mehr freigeschaltet.',
  too_many_attempts:
    'Dein Betrieb hat in 24 Stunden 500 Links erstellt, mehr geht nicht. Bitte versuche es später noch einmal.',
  photo_case_not_found: 'Diesen Kunden gibt es hier nicht mehr. Jemand hat ihn gelöscht.',
  photo_case_received: 'Der Kunde hat inzwischen alles geschickt. Ein weiterer Link ist nicht nötig.',
  // The customer sent everything while the office confirmed: nobody has read it yet.
  photo_case_has_request:
    'Der Kunde hat inzwischen alles abgeschickt. Lies es zuerst, danach kannst du es löschen.',
  photo_case_has_work: 'Löschen geht nicht mehr, weil daraus schon Arbeit entstanden ist.',
  photo_case_not_open: 'Diese Anfrage ist nicht mehr offen. Du kannst nichts mehr anfordern.',
  photo_case_changed: 'Hier hat sich gerade etwas geändert. Schau dir den Fall noch einmal an.',
  photo_case_in_use:
    'Löschen geht nicht, weil an der Anfrage noch etwas hängt, zum Beispiel ein weiteres Dokument.',
};
