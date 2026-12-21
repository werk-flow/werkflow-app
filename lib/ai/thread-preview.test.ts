import { describe, expect, test } from 'bun:test';

import { matchedPreview, threadPreview } from './thread-preview';

describe('the chat list line of a message', () => {
  test('a plain sentence stays as it is', () => {
    expect(threadPreview('Soll ich den Einsatz so anlegen?')).toBe('Soll ich den Einsatz so anlegen?');
  });

  test('markdown keeps its words and loses its syntax, on one line', () => {
    expect(
      threadPreview(
        '## Aufträge ohne Termin\n\n- **A-1042** Heizung *Familie Berger*\n- `A-1043` [Bad Hoffmann](/auftraege/1)\n> Hinweis',
      ),
    ).toBe('Aufträge ohne Termin A-1042 Heizung Familie Berger A-1043 Bad Hoffmann Hinweis');
  });

  test('a code fence leaves its content, and an image its label', () => {
    expect(threadPreview('```json\n{"a": 1}\n```\n![Lieferschein](blob:x)')).toBe('{"a": 1} Lieferschein');
  });

  test('underscore emphasis loses its marks, as star emphasis does', () => {
    expect(threadPreview('_Wartung_ am Freitag, *nicht* am _Montag_.')).toBe(
      'Wartung am Freitag, nicht am Montag.',
    );
    // Emphasis may span a soft line break.
    expect(threadPreview('*Heizung\nprüfen*')).toBe('Heizung prüfen');
  });

  test('a multiplication or an underscore inside a word is no emphasis', () => {
    expect(threadPreview('2 * 3 Rohre, Artikel rohr_15')).toBe('2 * 3 Rohre, Artikel rohr_15');
  });

  test('a message without words has no line', () => {
    expect(threadPreview('  \n**  **\n')).toBeNull();
  });

  test('only the beginning of a long message is read, and its line ends in an ellipsis', () => {
    // Unmatched emphasis marks over the whole message: the line comes from its beginning only, without them.
    const line = threadPreview(`Rohre ${'*a '.repeat(2600)}`);
    expect(line?.startsWith('Rohre a a')).toBe(true);
    expect(line?.endsWith('…')).toBe(true);
    expect(Array.from(line ?? '').length).toBeLessThanOrEqual(160);
  });

  test('a link or emphasis that closes past the read beginning loses its syntax too', () => {
    expect(threadPreview(`[Materialliste](/dokumente/${'a'.repeat(1500)})`)).toBe('Materialliste…');
    const emphasis = threadPreview(`*${'Wartung prüfen. '.repeat(100)}*`);
    expect(emphasis?.startsWith('Wartung prüfen.')).toBe(true);
    expect(emphasis?.endsWith('…')).toBe(true);
  });

  test('a long answer is cut on a character, ending in an ellipsis', () => {
    const line = threadPreview(`${'Übergabe '.repeat(40)}`);
    expect(line).not.toBeNull();
    expect(Array.from(line ?? '').length).toBeLessThanOrEqual(160);
    expect(line?.endsWith('…')).toBe(true);
    expect(line?.startsWith('Übergabe Übergabe')).toBe(true);
  });
});

test('a search hit shows the words before a match deep in a long answer, led by an ellipsis', () => {
  const answer = `${'Erst kommt eine lange Einleitung über die Heizung. '.repeat(40)}Der Brenner von Viessmann braucht einen neuen Filter.`;
  const line = matchedPreview(answer, 'viessmann');
  expect(line).toStartWith('… ');
  expect(line).toContain('Der Brenner von Viessmann braucht');
});

test('a search hit near the start shows the line as the list does', () => {
  expect(matchedPreview('**Viessmann** hat geliefert', 'viessmann')).toBe(
    threadPreview('**Viessmann** hat geliefert'),
  );
});
