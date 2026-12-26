// Why a photo link or a deletion failed, in the words the office reads.

export const PHOTO_LINK_FAILED = 'Der Link konnte nicht erstellt werden. Bitte versuche es erneut.';
export const PHOTO_CASE_DELETE_FAILED = 'Der Kunde konnte nicht gelöscht werden. Bitte versuche es erneut.';

export const PHOTO_CASE_REFUSALS: Readonly<Record<string, string>> = {
  organization_changed: 'Du hast inzwischen den Betrieb gewechselt. Lade die Seite neu.',
  automation_not_released: 'Diese Automation ist für deinen Betrieb nicht mehr freigeschaltet.',
  too_many_attempts:
    'Dein Betrieb hat in 24 Stunden 500 Links erstellt, mehr geht nicht. Bitte versuche es später noch einmal.',
  photo_case_not_found: 'Diesen Kunden gibt es hier nicht mehr. Jemand hat ihn gelöscht.',
  photo_case_received: 'Der Kunde hat inzwischen alles geschickt. Ein weiterer Link ist nicht nötig.',
  photo_case_has_request: 'Aus diesen Fotos ist inzwischen eine Anfrage geworden. Löschen geht nicht mehr.',
};
