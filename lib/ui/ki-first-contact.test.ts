import { expect, test } from 'bun:test';

import { Constants } from '@werkflow/database-types';
import { KI_FIRST_CONTACT } from '@/lib/ui/ki-first-contact';

// B20 and decision 48 of werk-flow/werkflow-planning#20: every role's first contact says it is an AI that
// can be wrong, to check against the source, never to confirm unread, and never to call, pay or enter a
// password on a document's or an answer's word; a phone number it shows is unverified.

const ROLES = Constants.public.Enums.org_role;

for (const role of ROLES)
  test(`the first contact of ${role} is three or four sentences in natural German`, () => {
    const notes = KI_FIRST_CONTACT[role];
    expect(notes.length).toBeGreaterThanOrEqual(3);
    expect(notes.length).toBeLessThanOrEqual(4);
    for (const sentence of notes) expect(sentence).toMatch(/^[A-ZÄÖÜ][^.!?]*[.]$/);
  });

for (const role of ROLES)
  test(`the first contact of ${role} carries every warning B20 and decision 48 ask for`, () => {
    const text = KI_FIRST_CONTACT[role].join(' ');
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
    expect(KI_FIRST_CONTACT[role].join(' ')).toContain(
      'Ein Angebot entwerfe ich als KI-Entwurf, alles andere ändere ich erst, wenn du es auf einer Karte bestätigst',
    );
});

test('the office roles also treat an IBAN or a recipient on a card as unverified', () => {
  for (const role of ['admin', 'buero'] as const)
    expect(KI_FIRST_CONTACT[role].join(' ')).toContain(
      'eine IBAN oder ein Empfänger auf einer Karte ist ungeprüft',
    );
});
