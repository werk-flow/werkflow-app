import { expect, test } from 'bun:test';
import { concernOf, missingMotifs, openCaseWords, photoCheckWords } from './case-page';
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
    openCaseWords({ stage, unsentPhotos, linkExpired, sent: null });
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

test('a further request asks for photos or words, so an opened link says that nothing came', () => {
  expect(openCaseWords({ stage: 'geoeffnet', unsentPhotos: 0, linkExpired: false, sent: {} })).toBe(
    'Der Kunde hat den Link geöffnet, aber noch nichts geschickt.',
  );
});

test('the concern leaves out each further answer the description holds, and keeps one the office changed', () => {
  const answers = [
    { answeredAt: '2026-12-26T09:00:00.000Z', text: 'Unten links.' },
    // Shortly before midnight UTC it is the next day in Germany.
    { answeredAt: '2026-12-24T23:30:00.000Z', text: 'Es kostet $& mehr.' },
    { answeredAt: '2026-12-24T08:00:00.000Z', text: null },
  ];
  const first = 'Es tropft.\n\nWas geht nicht? Beides';
  const second = 'Nachgereicht am 25.12.2026:\nEs kostet $& mehr.';
  const third = 'Nachgereicht am 26.12.2026:\nUnten links.';
  expect(concernOf([first, second, third].join('\n\n'), answers)).toBe(first);
  expect(concernOf([first, second.replace('mehr', 'weniger'), third].join('\n\n'), answers)).toBe(
    `${first}\n\n${second.replace('mehr', 'weniger')}`,
  );
  expect(concernOf([second, third].join('\n\n'), answers)).toBe('');
  expect(concernOf(null, answers)).toBe('');
  // The office corrected the measurement: the customer's shorter answer is only its beginning.
  const corrected = 'Nachgereicht am 26.12.2026:\nDruck 15 bar';
  expect(
    concernOf(`${first}\n\n${corrected}`, [{ answeredAt: '2026-12-26T09:00:00.000Z', text: 'Druck 1' }]),
  ).toBe(`${first}\n\n${corrected}`);
});

test('a case stands at the furthest stage it reached, also past a skipped one', () => {
  const at = '2026-12-01T08:00:00.000Z';
  const times = {
    started_at: at,
    link_opened_at: null,
    photos_at: null,
    checked_at: null,
    received_at: null,
  };
  expect(stageOf(times)).toBe('gesendet');
  expect(stageOf({ ...times, link_opened_at: at, photos_at: at })).toBe('fotos');
  expect(stageOf({ ...times, link_opened_at: at, received_at: at })).toBe('bereit');
});
