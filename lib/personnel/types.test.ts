import { expect, test } from 'bun:test';

import {
  ACCESS_STATE_LABELS,
  EMPLOYMENT_TYPE_LABELS,
  EMPLOYMENT_TYPES,
  employmentTypeLabel,
  getAccessState,
} from './types';

test('a known employment type reads as its label', () => {
  for (const employmentType of EMPLOYMENT_TYPES)
    expect(employmentTypeLabel(employmentType)).toBe(EMPLOYMENT_TYPE_LABELS[employmentType]);
});

test('an unknown employment type reads as neutral German, never as its code', () => {
  expect(employmentTypeLabel('werkstudent')).toBe('Beschäftigungsart unbekannt');
  expect(employmentTypeLabel('toString')).toBe('Beschäftigungsart unbekannt');
});

test('a record whose person deleted their login says „Ohne Login“, though it still names them', () => {
  const record = { userId: 'person', inviteId: null };
  expect(ACCESS_STATE_LABELS[getAccessState(record, false, false)]).toBe('Mit Login');
  expect(ACCESS_STATE_LABELS[getAccessState(record, false, true)]).toBe('Ohne Login');
});
