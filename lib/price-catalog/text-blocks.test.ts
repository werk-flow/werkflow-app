import { describe, expect, test } from 'bun:test';

import {
  appendTextBlock,
  parseTextBlockForm,
  TEXT_BLOCK_BODY_FIELD,
  TEXT_BLOCK_NAME_FIELD,
} from './text-blocks';

describe('inserting a Textbaustein copies its text into the field', () => {
  test.each([
    [
      'an empty field takes the text alone',
      '',
      'Vielen Dank für Ihre Anfrage.',
      'Vielen Dank für Ihre Anfrage.',
    ],
    [
      'a typed text keeps its place, the Baustein follows after an empty line',
      'Sehr geehrte Damen und Herren,',
      'wir bieten an:',
      'Sehr geehrte Damen und Herren,\n\nwir bieten an:',
    ],
    [
      'a text ending in a line break gets one more',
      'Erster Absatz.\n',
      'Zweiter.',
      'Erster Absatz.\n\nZweiter.',
    ],
    [
      'a text ending in an empty line gets none',
      'Erster Absatz.\n\n',
      'Zweiter.',
      'Erster Absatz.\n\nZweiter.',
    ],
    ['every typed character stays, trailing spaces included', 'Absatz  ', 'Zweiter.', 'Absatz  \n\nZweiter.'],
  ])('%s', (_case, current, text, expected) => {
    expect(appendTextBlock(current, text, 4000)).toBe(expected);
  });

  test('a text that would grow past the limit is refused, never cut', () => {
    expect(appendTextBlock('a'.repeat(10), 'b'.repeat(8), 20)).toBe(`${'a'.repeat(10)}\n\n${'b'.repeat(8)}`);
    expect(appendTextBlock('a'.repeat(10), 'b'.repeat(9), 20)).toBeNull();
  });
});

describe('a Textbaustein form', () => {
  test('a filled form sends its trimmed name and text', () => {
    expect(
      parseTextBlockForm({ kind: 'schluss', name: ' Schluss Wartung ', body: ' Mit freundlichen Grüßen \n' }),
    ).toEqual({
      ok: true,
      value: { kind: 'schluss', name: 'Schluss Wartung', body: 'Mit freundlichen Grüßen' },
    });
  });

  test('a missing name or text names its field, and a text over 4000 characters is refused', () => {
    const empty = parseTextBlockForm({ kind: 'position', name: ' ', body: '' });
    expect(empty.ok ? null : empty.errors).toEqual({
      [TEXT_BLOCK_NAME_FIELD]: 'Gib dem Textbaustein einen Namen.',
      [TEXT_BLOCK_BODY_FIELD]: 'Schreib den Text, den der Baustein einfügt.',
    });
    const long = parseTextBlockForm({ kind: 'position', name: 'Lang', body: 'x'.repeat(4001) });
    expect(long.ok ? null : long.errors).toEqual({
      [TEXT_BLOCK_BODY_FIELD]: 'Der Text hat höchstens 4000 Zeichen.',
    });
  });
});
