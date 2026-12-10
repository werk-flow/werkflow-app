// Rule test: a change of `merken` previews on the card exactly as app_private.changed_person_memory
// applies it (supabase/tests/ai_memories.sql): one line added, or the one equal line replaced or
// removed, and never past the cap (werk-flow/werkflow-planning#538).
import { expect, test } from 'bun:test';

import { PERSON_MEMORY_CAP_BYTES, changedNote, personMemoryChange } from '@/lib/ai/memory/note';

const NOTE = 'Ich mag kurze Antworten.\nAngebote immer mit Skonto.';

test('a change adds a line at the end, or replaces or removes the one equal line', () => {
  expect(changedNote('', { aktion: 'hinzufuegen', neu: 'Erste Zeile' })).toEqual({ note: 'Erste Zeile' });
  expect(changedNote(NOTE, { aktion: 'hinzufuegen', neu: 'Ich bin Monteur.' })).toEqual({
    note: `${NOTE}\nIch bin Monteur.`,
  });
  expect(
    changedNote(NOTE, { aktion: 'ersetzen', alt: 'Angebote immer mit Skonto.', neu: 'Ohne Skonto.' }),
  ).toEqual({ note: 'Ich mag kurze Antworten.\nOhne Skonto.' });
  expect(changedNote(NOTE, { aktion: 'entfernen', alt: 'Ich mag kurze Antworten.' })).toEqual({
    note: 'Angebote immer mit Skonto.',
  });
});

test('a note whose text reads like a refusal is still a note', () => {
  expect(changedNote('', { aktion: 'hinzufuegen', neu: 'not_found' })).toEqual({ note: 'not_found' });
  expect(changedNote('too', { aktion: 'ersetzen', alt: 'too', neu: 'too_large' })).toEqual({
    note: 'too_large',
  });
});

test('a line that is not exactly one line of the note changes nothing', () => {
  expect(changedNote(NOTE, { aktion: 'entfernen', alt: 'Skonto' })).toEqual({ refused: 'not_found' });
  expect(changedNote('Zeile\nZeile', { aktion: 'entfernen', alt: 'Zeile' })).toEqual({
    refused: 'not_found',
  });
  expect(changedNote('', { aktion: 'ersetzen', alt: 'Zeile', neu: 'Neu' })).toEqual({ refused: 'not_found' });
});

test('a change past the cap is refused, counted in UTF-8 bytes', () => {
  const full = 'ä'.repeat(PERSON_MEMORY_CAP_BYTES / 2 - 1);
  expect(changedNote(full, { aktion: 'hinzufuegen', neu: 'a' })).toEqual({ note: `${full}\na` });
  expect(changedNote(full, { aktion: 'hinzufuegen', neu: 'ab' })).toEqual({ refused: 'too_large' });
});

test('a change names the lines its action needs and nothing else', () => {
  const parses = (input: unknown) => personMemoryChange.safeParse(input).success;
  expect(parses({ aktion: 'hinzufuegen', neu: 'Zeile' })).toBe(true);
  expect(parses({ aktion: 'hinzufuegen', alt: 'Zeile', neu: 'Zeile' })).toBe(false);
  expect(parses({ aktion: 'ersetzen', neu: 'Zeile' })).toBe(false);
  expect(parses({ aktion: 'entfernen', alt: 'Zeile', neu: 'Zeile' })).toBe(false);
  expect(parses({ aktion: 'hinzufuegen', neu: '   ' })).toBe(false);
  expect(parses({ aktion: 'hinzufuegen', neu: 'Eins\nZwei' })).toBe(false);
  // An existing line is named exactly as stored, indented or longer than a new line may be.
  const indented = `  ${'a'.repeat(400)}`;
  expect(personMemoryChange.parse({ aktion: 'entfernen', alt: indented })).toEqual({
    aktion: 'entfernen',
    alt: indented,
  });
  expect(changedNote(`${indented}\nB`, { aktion: 'entfernen', alt: indented })).toEqual({ note: 'B' });
  expect(parses({ aktion: 'hinzufuegen', neu: 'Zeile', userId: 'x' })).toBe(false);
});
