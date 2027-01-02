import { expect, test } from 'bun:test';
import { attachFailureMessage, formatLinkCount, oversizedMessage, uploadFailureMessage } from './format';

test('one link, linked document or failed upload uses singular nouns and verbs', () => {
  expect(attachFailureMessage(0, 1)).toContain('Das Dokument konnte');
  expect(formatLinkCount(1)).toBe('1 Verknüpfung');
  expect(attachFailureMessage(1, 2)).toBe('1 Dokument verknüpft, 2 fehlgeschlagen.');
  expect(uploadFailureMessage(1)).toContain('1 Datei konnte');
  expect(oversizedMessage(1)).toMatch(/1 Datei ist .* und wird /);
});

test('several links, linked documents or failed uploads use plural nouns and verbs', () => {
  expect(attachFailureMessage(0, 2)).toContain('Die Dokumente konnten');
  expect(formatLinkCount(2)).toBe('2 Verknüpfungen');
  expect(attachFailureMessage(2, 1)).toBe('2 Dokumente verknüpft, 1 fehlgeschlagen.');
  expect(uploadFailureMessage(2)).toContain('2 Dateien konnten');
  expect(oversizedMessage(2)).toMatch(/2 Dateien sind .* und werden /);
});
