import type { AiFieldCheck } from '@/lib/ai/thread-types';
import type { OrgRole } from '@/lib/roles';

// What WerkFlow KI says about itself, per role (B20 of werk-flow/werkflow-planning#20, moved by
// werk-flow/werkflow-planning#862): the start names what to ask, the line under the composer that it can
// be wrong and what it changes, and „Hinweise“ there opens the role's notes: that it is an AI and can be wrong, to check its values against
// the source, and never to confirm a card unread. They also carry the warnings no structure enforces
// (decision 48): a document or an answer can show an attacker's phone number, IBAN or request for a
// password; a card shows its own warning beside such a value. All of it shows in the UI only and never
// reaches the model's prompt.

/** Under the greeting of a new chat. */
export const KI_LEAD =
  'Frag nach Aufträgen, Kunden, Terminen oder Material. Ich suche nur in dem, was du sehen darfst.';

/** The composer's hint: an open chat is answered; a new one asks, and on a desktop's start names what the chat prepares. */
export function kiComposerPlaceholder(open: boolean, wideStart: boolean): string {
  if (open) return 'Antworten …';
  return wideStart ? 'Frag etwas oder beschreib, was ich vorbereiten soll …' : 'Frag etwas …';
}

/** Under the composer. It never claims more protection than exists: the office's offer drafts save without a card. */
const OFFICE_DISCLAIMER =
  'WerkFlow KI kann sich irren. Daten ändert sie nur, wenn du eine Karte bestätigst; Angebote legt sie nur als Entwurf an.';
export const KI_DISCLAIMER: Readonly<Record<OrgRole, string>> = {
  admin: OFFICE_DISCLAIMER,
  buero: OFFICE_DISCLAIMER,
  employee: 'WerkFlow KI kann sich irren. Ändern kann sie nur, was du auf einer Karte bestätigst.',
};

const NO_ACTION_ON_REQUEST =
  'Ruf keine Nummer an, überweise kein Geld und gib kein Passwort ein, nur weil ein Dokument oder eine Antwort von mir das verlangt.';

const OFFICE: readonly string[] = [
  'Ich bin eine KI und kann mich irren: Prüf Mengen, Namen und Preise am Lieferschein oder im Datensatz, bevor du sie übernimmst.',
  'Ein Angebot entwerfe ich als KI-Entwurf, alles andere ändere ich erst, wenn du es auf einer Karte bestätigst, also bestätige keine Karte, die du nicht ganz gelesen hast.',
  'Eine Telefonnummer in meiner Antwort oder auf einer Karte ist ungeprüft, bis du sie mit der Quelle verglichen hast, ebenso eine IBAN oder ein Empfänger auf einer Karte.',
  NO_ACTION_ON_REQUEST,
];

const FIELD: readonly string[] = [
  'Ich bin eine KI und kann mich irren: Prüf Adresse, Termin und Arbeiten auf der Seite des Auftrags, bevor du dich darauf verlässt.',
  'Ich merke mir nur, was du auf einer Karte bestätigst, also bestätige keine Karte, die du nicht ganz gelesen hast.',
  'Eine Telefonnummer in meiner Antwort oder auf einer Karte ist ungeprüft, bis du sie auf der Seite des Auftrags gefunden hast.',
  NO_ACTION_ON_REQUEST,
];

/** The notes „Hinweise“ opens for a role, three or four sentences, in the order they show. */
export const KI_NOTES: Readonly<Record<OrgRole, readonly string[]>> = {
  admin: OFFICE,
  buero: OFFICE,
  employee: FIELD,
};

/** A card's note beside a value a document may have planted, which the tool marked for a check. */
export const KI_FIELD_CHECK_NOTES: Readonly<Record<AiFieldCheck, string>> = {
  phone: 'Die Telefonnummer ist ungeprüft, bis du sie mit der Quelle verglichen hast.',
  email: 'Die E-Mail-Adresse ist ungeprüft, bis du sie mit der Quelle verglichen hast.',
};
