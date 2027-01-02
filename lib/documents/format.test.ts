import { expect, test } from 'bun:test';
import { attachFailureMessage, formatLinkCount, oversizedMessage, uploadFailureMessage } from './format';

test('one link, linked document or failed upload uses singular nouns and verbs', () => {
  expect(formatLinkCount(1)).toBe('1 Verknüpfung');
  expect(attachFailureMessage(1, 2)).toBe('1 Dokument verknüpft, 2 fehlgeschlagen.');
  expect(uploadFailureMessage(1)).toBe('1 Datei konnte nicht hochgeladen werden.');
  expect(oversizedMessage(1)).toBe('1 Datei ist größer als 50 MB und wird nicht hochgeladen.');
});

test('several links, linked documents or failed uploads use plural nouns and verbs', () => {
  expect(formatLinkCount(2)).toBe('2 Verknüpfungen');
  expect(attachFailureMessage(2, 1)).toBe('2 Dokumente verknüpft, 1 fehlgeschlagen.');
  expect(uploadFailureMessage(2)).toBe('2 Dateien konnten nicht hochgeladen werden.');
  expect(oversizedMessage(2)).toBe('2 Dateien sind größer als 50 MB und werden nicht hochgeladen.');
});
