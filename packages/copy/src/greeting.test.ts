import { describe, expect, test } from 'bun:test';
import { greetByName, greeting, greetingWords, LONGEST_GREETING } from './greeting';

// Instants in UTC, so the cases hold on a server in UTC and in any browser zone. Berlin is UTC+1 in winter
// and UTC+2 in summer; 2026 switches on 29 March (02:00 → 03:00) and 25 October (03:00 → 02:00).
describe('greeting', () => {
  test.each([
    ['winter, 04:59 Berlin is still evening', '2026-01-14T03:59:00Z', 'Guten Abend'],
    ['winter, 05:00 Berlin is morning', '2026-01-14T04:00:00Z', 'Guten Morgen'],
    ['winter, 10:59 Berlin is morning', '2026-01-14T09:59:00Z', 'Guten Morgen'],
    ['winter, 11:00 Berlin is day', '2026-01-14T10:00:00Z', 'Guten Tag'],
    ['winter, 17:59 Berlin is day', '2026-01-14T16:59:00Z', 'Guten Tag'],
    ['winter, 18:00 Berlin is evening', '2026-01-14T17:00:00Z', 'Guten Abend'],
    ['winter, 23:59 Berlin is evening', '2026-01-14T22:59:00Z', 'Guten Abend'],
    ['winter, 00:00 Berlin is evening', '2026-01-14T23:00:00Z', 'Guten Abend'],
    ['summer, 04:59 Berlin is still evening', '2026-07-14T02:59:00Z', 'Guten Abend'],
    ['summer, 05:00 Berlin is morning', '2026-07-14T03:00:00Z', 'Guten Morgen'],
    ['summer, 11:00 Berlin is day', '2026-07-14T09:00:00Z', 'Guten Tag'],
    ['summer, 18:00 Berlin is evening', '2026-07-14T16:00:00Z', 'Guten Abend'],
    ['spring switch, 04:59 summer time is still evening', '2026-03-29T02:59:00Z', 'Guten Abend'],
    ['spring switch, 05:00 summer time is morning', '2026-03-29T03:00:00Z', 'Guten Morgen'],
    ['autumn switch, 04:59 winter time is still evening', '2026-10-25T03:59:00Z', 'Guten Abend'],
    ['autumn switch, 05:00 winter time is morning', '2026-10-25T04:00:00Z', 'Guten Morgen'],
  ])('%s', (_, instant, words) => {
    expect(greeting(instant, 'Tobias')).toBe(`${words}, Tobias.`);
  });

  test('greets without a name when the profile has none', () => {
    expect(greeting('2026-01-14T09:00:00Z', null)).toBe('Guten Morgen.');
    expect(greeting('2026-01-14T09:00:00Z', '  ')).toBe('Guten Morgen.');
  });

  test('a title greets without a full stop, also without a name', () => {
    expect(greetByName('Guten Abend', ' Anna ')).toBe('Guten Abend, Anna');
    expect(greetByName('Guten Abend', null)).toBe('Guten Abend');
    expect(greetByName('Guten Abend', '')).toBe('Guten Abend');
  });

  test('no hour greets in more letters than the words that hold the room', () => {
    for (let hour = 0; hour < 24; hour += 1)
      expect(greetingWords(new Date(Date.UTC(2026, 0, 14, hour))).length).toBeLessThanOrEqual(
        LONGEST_GREETING.length,
      );
  });
});
