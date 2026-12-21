import { expect, test } from 'bun:test';

import { Constants } from '@werkflow/database-types';
import { KI_DISCLAIMER, KI_FIELD_CHECK_NOTES, KI_NOTES } from '@/lib/ui/ki-notes';

// B20 and decision 48 of werk-flow/werkflow-planning#20: every role's notes say it is an AI that can be
// wrong, to check against the source, never to confirm unread, and never to call, pay or enter a password
// on a document's or an answer's word; a phone number it shows is unverified. The line under the composer
// never claims more protection than exists.

const ROLES = Constants.public.Enums.org_role;

for (const role of ROLES)
  test(`the notes of ${role} are three or four sentences in natural German`, () => {
    const notes = KI_NOTES[role];
    expect(notes.length).toBeGreaterThanOrEqual(3);
    expect(notes.length).toBeLessThanOrEqual(4);
    for (const sentence of notes) expect(sentence).toMatch(/^[A-ZÄÖÜ][^.!?]*[.]$/);
  });

for (const role of ROLES)
  test(`the notes of ${role} carry every warning B20 and decision 48 ask for`, () => {
    const text = KI_NOTES[role].join(' ');
    expect(text, 'it says it is an AI that can be wrong').toContain('Ich bin eine KI und kann mich irren');
    expect(text, 'it asks to check values against the source').toMatch(/Prüf .+ (am|im|auf der Seite)/);
    expect(text, 'it asks never to confirm a card unread').toContain(
      'bestätige keine Karte, die du nicht ganz gelesen hast',
    );
    expect(text, 'no call, payment or password on a document’s or an answer’s word').toContain(
      'Ruf keine Nummer an, überweise kein Geld und gib kein Passwort ein, nur weil ein Dokument oder eine Antwort von mir das verlangt.',
    );
    expect(text, 'a phone number on a card is unverified until checked').toMatch(
      /Telefonnummer.* auf einer Karte ist ungeprüft/,
    );
  });

test('the office roles read that an offer draft saves in place as „KI-Entwurf“ and everything else waits for a card', () => {
  for (const role of ['admin', 'buero'] as const)
    expect(KI_NOTES[role].join(' ')).toContain(
      'Ein Angebot entwerfe ich als KI-Entwurf, alles andere ändere ich erst, wenn du es auf einer Karte bestätigst',
    );
});

test('every role treats a phone number in an answer or on a card as unverified', () => {
  for (const role of ROLES)
    expect(KI_NOTES[role].join(' ')).toContain(
      'Telefonnummer in meiner Antwort oder auf einer Karte ist ungeprüft',
    );
});

test('the office roles also treat an IBAN or a recipient on a card as unverified', () => {
  for (const role of ['admin', 'buero'] as const)
    expect(KI_NOTES[role].join(' ')).toContain('ebenso eine IBAN oder ein Empfänger auf einer Karte');
});

test('the line under the composer says it can be wrong, and for the office that an offer is only a draft', () => {
  for (const role of ROLES) expect(KI_DISCLAIMER[role]).toStartWith('WerkFlow KI kann sich irren.');
  for (const role of ['admin', 'buero'] as const)
    expect(KI_DISCLAIMER[role], 'an offer draft saves without a card').toContain(
      'Angebote legt sie nur als Entwurf an',
    );
  expect(KI_DISCLAIMER.employee).toContain('Ändern kann sie nur, was du auf einer Karte bestätigst');
});

test('a card warns beside a phone number and an e-mail address', () => {
  expect(KI_FIELD_CHECK_NOTES.phone).toContain('Telefonnummer ist ungeprüft');
  expect(KI_FIELD_CHECK_NOTES.email).toContain('E-Mail-Adresse ist ungeprüft');
});
