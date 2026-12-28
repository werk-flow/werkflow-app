import { expect, test } from 'bun:test';
import { missingMotifs, openCaseWords, photoCheckWords } from './case-page';
import { stageOf } from './stages';

test('every result of the check reads in plain words, and a missing check says so', () => {
  expect(photoCheckWords('lesbar', 'das Typenschild')).toBe('Gut zu erkennen');
  expect(photoCheckWords('abgeschnitten', 'das Typenschild')).toBe('Etwas ist abgeschnitten');
  expect(photoCheckWords('nicht_zu_sehen', 'die Anzeige oder die nasse Stelle')).toBe(
    'Die Anzeige oder die nasse Stelle ist nicht zu sehen',
  );
  expect(photoCheckWords(null, 'das Typenschild')).toBe('Nicht geprüft');
});

test('a motif without a photo is named in the order the customer was asked', () => {
  expect(missingMotifs('heizung', ['typenschild'])).toEqual(['Ganzes Gerät', 'Anzeige oder nasse Stelle']);
  expect(missingMotifs('wasser', ['stelle', 'umgebung'])).toEqual([]);
});

test('an unsent case says where it stands; an ended link comes first and keeps the number of photos', () => {
  const words = (stage: 'gesendet' | 'geoeffnet' | 'fotos', unsentPhotos: number, linkExpired = false) =>
    openCaseWords({ stage, unsentPhotos, linkExpired });
  expect(words('gesendet', 0)).toBe('Der Kunde hat den Link noch nicht geöffnet.');
  expect(words('geoeffnet', 0)).toBe('Der Kunde hat den Link geöffnet, aber noch kein Foto geschickt.');
  expect(words('fotos', 1)).toBe(
    'Ein Foto ist angekommen. Du siehst es, sobald der Kunde alles abgeschickt hat.',
  );
  expect(words('fotos', 3)).toBe(
    '3 Fotos sind angekommen. Du siehst sie, sobald der Kunde alles abgeschickt hat.',
  );
  expect(words('gesendet', 0, true)).toBe('Der Link ist abgelaufen.');
  expect(words('fotos', 3, true)).toStartWith('Der Link ist abgelaufen. 3 Fotos sind angekommen.');
});

test('a case stands at the furthest stage it reached, also past a skipped one', () => {
  const at = '2026-12-01T08:00:00.000Z';
  const times = {
    created_at: at,
    link_opened_at: null,
    photos_at: null,
    checked_at: null,
    received_at: null,
  };
  expect(stageOf(times)).toBe('gesendet');
  expect(stageOf({ ...times, link_opened_at: at, photos_at: at })).toBe('fotos');
  expect(stageOf({ ...times, link_opened_at: at, received_at: at })).toBe('bereit');
});
