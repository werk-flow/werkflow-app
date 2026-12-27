import { expect, test } from 'bun:test';
import { createActivitySelection } from '@werkflow/domain/activity-selection';
import { CLOCKED_OUT, WORKING } from '@werkflow/domain/fixtures/clock-state';
import { activityLine, endQuestion, jobLine } from './heute-messages';

const NOW = new Date('2026-11-11T07:12:00.000Z');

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
