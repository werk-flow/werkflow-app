import type { OrgRole } from '@/lib/roles';

// What a new WerkFlow KI chat says before the first message, per role (B20 of
// werk-flow/werkflow-planning#20): that it is an AI and can be wrong, to check
// its values against the source, and never to confirm a card unread. It also
// carries the warnings no structure enforces (decision 48): a document or an
// answer can show an attacker's phone number, IBAN or request for a password.
// The notes show in the UI only and never reach the model's prompt.

const NO_ACTION_ON_REQUEST =
  'Ruf keine Nummer an, überweise kein Geld und gib kein Passwort ein, nur weil ein Dokument oder eine Antwort von mir das verlangt.';

const OFFICE: readonly string[] = [
  'Ich bin eine KI und kann mich irren: Prüf Mengen, Namen und Preise am Lieferschein oder im Datensatz, bevor du sie übernimmst.',
  'Ein Angebot entwerfe ich als KI-Entwurf, alles andere ändere ich erst, wenn du es auf einer Karte bestätigst, also bestätige keine Karte, die du nicht ganz gelesen hast.',
  'Eine Telefonnummer, eine IBAN oder ein Empfänger auf einer Karte ist ungeprüft, bis du sie mit der Quelle verglichen hast.',
  NO_ACTION_ON_REQUEST,
];

const FIELD: readonly string[] = [
  'Ich bin eine KI und kann mich irren: Prüf Adresse, Termin und Arbeiten auf der Seite des Auftrags, bevor du dich darauf verlässt.',
  'Ich merke mir nur, was du auf einer Karte bestätigst, also bestätige keine Karte, die du nicht ganz gelesen hast.',
  'Eine Telefonnummer in meiner Antwort oder auf einer Karte ist ungeprüft, bis du sie auf der Seite des Auftrags gefunden hast.',
  NO_ACTION_ON_REQUEST,
];

/** The first-contact notes of a role, three or four sentences, in the order they show. */
export const KI_FIRST_CONTACT: Readonly<Record<OrgRole, readonly string[]>> = {
  admin: OFFICE,
  buero: OFFICE,
  employee: FIELD,
};
