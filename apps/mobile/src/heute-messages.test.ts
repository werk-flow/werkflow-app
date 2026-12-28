import { expect, test } from 'bun:test';
import { createActivitySelection } from '@werkflow/domain/activity-selection';
import { CLOCKED_OUT, WORKING } from '@werkflow/domain/fixtures/clock-state';
import { activityLine, asOf, packAge, dateLine, endQuestion, greetingLine, jobLine } from './heute-messages';

const NOW = new Date('2026-11-11T07:12:00.000Z');

test('the greeting names the first name only, and the date is Berlin’s', () => {
  expect(greetingLine(NOW, 'Jonas Muster Beispiel')).toBe('Guten Morgen, Jonas.');
  expect(greetingLine(NOW, null)).toBe('Guten Morgen.');
  expect(dateLine(NOW)).toBe('Mittwoch, 11. November');
  // 00:30 in Berlin.
  expect(dateLine(new Date('2026-12-10T23:30:00.000Z'))).toBe('Freitag, 11. Dezember');
});

test('the card says what runs since when, and names an earlier day', () => {
  expect(activityLine(WORKING, NOW)).toBe('Arbeit seit 07:00 Uhr');
  expect(activityLine({ ...WORKING, currentActivity: createActivitySelection('break') }, NOW)).toBe(
    'Pause seit 07:00 Uhr',
  );
  expect(activityLine({ ...WORKING, statusStartedAt: '2026-11-10T21:00:00.000Z' }, NOW)).toBe(
    'Arbeit seit gestern, 22:00 Uhr',
  );
  expect(activityLine({ ...WORKING, currentActivity: null }, NOW)).toBe('Laufende Erfassung seit 07:00 Uhr');
  expect(activityLine({ ...WORKING, statusStartedAt: null }, NOW)).toBe('Arbeit');
  expect(activityLine(CLOCKED_OUT, NOW)).toBe('Nicht eingestempelt');
});

test('the card names the job only while the time runs on one', () => {
  expect(jobLine(WORKING)).toBe('Heizung tauschen · AUF-1 · Erika Beispiel');
  expect(jobLine({ ...WORKING, currentActivity: createActivitySelection('work') })).toBeNull();
  expect(jobLine(CLOCKED_OUT)).toBeNull();
});

test('the question before the end names what ends', () => {
  expect(endQuestion(WORKING, NOW)).toEqual({
    title: 'Erfassung beenden?',
    message: 'Arbeit seit 07:00 Uhr',
  });
});

test('the age of a kept day stands in Berlin time, and only „offline“ says so', () => {
  const kept = { confirmedAt: NOW.toISOString(), loading: false };
  expect(asOf({ ...kept, noAnswer: 'offline' })).toBe('Offline · Stand 08:12');
  expect(asOf({ ...kept, noAnswer: 'failed' })).toBe('Stand 08:12');
  expect(asOf({ ...kept, noAnswer: null, loading: true })).toBe('Stand 08:12');
  expect(asOf({ ...kept, noAnswer: null })).toBeNull();
  expect(asOf({ confirmedAt: null, loading: true, noAnswer: null })).toBeNull();
});

test('the age of what is shown stands in Berlin time, names an earlier day, and only „offline“ says so', () => {
  const confirmedAt = NOW.toISOString();
  expect(packAge('offline', confirmedAt, NOW)).toBe('Offline · Stand 08:12');
  expect(packAge('failed', confirmedAt, NOW)).toBe('Stand 08:12');
  expect(packAge(null, confirmedAt, NOW)).toBe('Stand 08:12');
  // The day before in Berlin, and 00:30 of the same day.
  expect(packAge('offline', '2026-11-10T22:30:00.000Z', NOW)).toBe('Offline · Stand gestern, 23:30');
  expect(packAge('offline', '2026-11-10T23:30:00.000Z', NOW)).toBe('Offline · Stand 00:30');
});
