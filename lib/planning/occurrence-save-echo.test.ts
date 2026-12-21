import { describe, expect, test } from 'bun:test';

import type { RealtimeChangeEvent } from '@/lib/realtime/events';
import { occurrenceSaveEcho } from './occurrence-save-echo';

const echo = occurrenceSaveEcho({
  occurrenceId: 'occ',
  version: 2,
  jobId: 'job',
  replacedAssignmentIds: ['old-assignment'],
});

function change(
  table: RealtimeChangeEvent['table'],
  row: Record<string, unknown> | null,
  old: Record<string, unknown> | null = null,
): RealtimeChangeEvent {
  return { table, eventType: row ? 'INSERT' : 'DELETE', new: row, old };
}

describe('the rows one visit save wrote', () => {
  test('are its occurrence, its replaced and new assignments, its job and the job team', () => {
    expect(echo.names(change('planning_occurrences', { id: 'occ', version: 2 }))).toBe(true);
    expect(echo.names(change('planning_occurrences', { id: 'occ', version: 3 }))).toBe(false);
    expect(echo.names(change('jobs', { id: 'occ', version: 2 }))).toBe(false);
    expect(echo.wrote(change('planning_occurrences', { id: 'occ' }))).toBe(true);
    expect(echo.wrote(change('planning_occurrence_assignments', null, { id: 'old-assignment' }))).toBe(true);
    expect(echo.wrote(change('planning_occurrence_assignments', { id: 'new', occurrence_id: 'occ' }))).toBe(
      true,
    );
    expect(echo.wrote(change('jobs', { id: 'job' }))).toBe(true);
    expect(echo.wrote(change('job_assignments', { id: 'member', job_id: 'job' }))).toBe(true);
  });

  test('exclude every row of another visit or job', () => {
    expect(echo.wrote(change('planning_occurrences', { id: 'other' }))).toBe(false);
    expect(echo.wrote(change('planning_occurrence_assignments', null, { id: 'other-assignment' }))).toBe(
      false,
    );
    expect(echo.wrote(change('planning_occurrence_assignments', { id: 'new', occurrence_id: 'other' }))).toBe(
      false,
    );
    expect(echo.wrote(change('jobs', { id: 'other-job' }))).toBe(false);
    expect(echo.wrote(change('job_assignments', { id: 'member', job_id: 'other-job' }))).toBe(false);
    expect(echo.wrote(change('clients', { id: 'occ' }))).toBe(false);
  });

  test('a visit without a job wrote no job row', () => {
    const internal = occurrenceSaveEcho({
      occurrenceId: 'occ',
      version: 2,
      jobId: null,
      replacedAssignmentIds: [],
    });
    expect(internal.wrote(change('jobs', { id: null }))).toBe(false);
    expect(internal.wrote(change('job_assignments', { job_id: null }))).toBe(false);
  });
});
