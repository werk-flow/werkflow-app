import { expect, test } from 'bun:test';
import type { TimeEntry } from '@/lib/time-tracking/types';
import {
  correctionSource,
  correctsTimeOnly,
  entryCorrectionKinds,
  entryCorrectionTarget,
} from './entry-source';
import { calendarCorrectionBoundaries } from './calendar-draft';
import { correctionFactToEntry } from './types';

const entry = correctionFactToEntry(
  {
    factId: 'fact',
    employeeRecordId: 'employee',
    userId: 'user',
    entryType: 'clock_in',
    timestamp: '2026-09-08T06:00:00.000Z',
    jobId: null,
    activityKind: 'work',
    isManual: true,
  },
  {
    applicationId: 'application',
    appliedAt: '2026-09-09T06:00:00.000Z',
    appliedBy: 'approver',
    sourceFingerprint: 'fingerprint',
  },
);

test('Verlauf can correct added time using the same application source as the calendar', () => {
  expect(correctionSource(entry)).toEqual({ kind: 'correction_application', id: 'application' });
  expect(entryCorrectionTarget(entry)).toEqual({
    kind: 'correction_application',
    id: 'application',
    factId: 'fact',
  });
  expect(entryCorrectionTarget({ ...entry, id: 'unrelated' })).toBeNull();
  expect(
    calendarCorrectionBoundaries({ sourceEntries: [entry], updates: [] }, [
      { userId: 'user', employeeRecordId: 'employee' },
    ])?.map((boundary) => boundary.source),
  ).toEqual([{ kind: 'correction_application', id: 'application', version: 'fingerprint' }]);
});

test('clock and legacy entries keep their correction sources', () => {
  const base: TimeEntry = { ...entry, correctionApplicationId: undefined };
  expect(
    correctionSource({ ...base, sourceKind: 'canonical_segment', canonicalSegmentId: 'segment' }),
  ).toEqual({ kind: 'canonical_segment', id: 'segment' });
  expect(correctionSource({ ...base, sourceKind: 'legacy_entry', id: 'legacy' })).toEqual({
    kind: 'legacy_entry',
    id: 'legacy',
  });
});

// werk-flow/werkflow-planning#629: a break end of an approved correction also starts the activity
// after the break, so a correction that names it on its own changes its time only. Otherwise
// „Zeit entfernen“ on the end of a Pause would remove the work after it.
test('A boundary corrected on its own offers only a new time', () => {
  expect(entryCorrectionKinds({ isOffice: true, timeOnly: true })).toEqual(['edit']);
  expect(entryCorrectionKinds({ isOffice: false, timeOnly: false })).not.toContain('reassign');
  expect(entryCorrectionKinds({ isOffice: true, timeOnly: false })).toContain('reassign');
});

test('The entry list corrects only the time of a break boundary of an approved correction', () => {
  const at = (entryType: TimeEntry['entryType']): TimeEntry => ({ ...entry, entryType });
  expect(correctsTimeOnly(at('break_end'))).toBe(true);
  expect(correctsTimeOnly(at('break_start'))).toBe(true);
  expect(correctsTimeOnly(at('clock_in'))).toBe(false);
  expect(correctsTimeOnly(at('clock_out'))).toBe(false);
  expect(correctsTimeOnly({ ...at('break_end'), correctionApplicationId: undefined })).toBe(false);
});
