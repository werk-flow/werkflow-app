import { expect, test } from 'bun:test';
import type { TimeEntry } from '@/lib/time-tracking/types';
import {
  activityCorrectsTimeOnly,
  correctionSource,
  correctsTimeOnly,
  entryCorrectionSource,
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

test('an entry names its source with the version a correction request records and the database rechecks', () => {
  // An applied correction's entry carries the application's fingerprint and the fact it changes.
  expect(entryCorrectionSource(entry)).toEqual({
    kind: 'correction_application',
    id: 'application',
    factId: 'fact',
    version: 'fingerprint',
  });
  // A clock entry carries its segment's last change, the same for every entry of that segment.
  const base: TimeEntry = {
    ...entry,
    correctionApplicationId: undefined,
    correctionSourceFingerprint: undefined,
  };
  const segmentEntry = {
    ...base,
    sourceKind: 'canonical_segment' as const,
    canonicalSegmentId: 'segment',
    sourceVersion: '2026-09-08T07:00:00+00:00',
  };
  expect(entryCorrectionSource({ ...segmentEntry, id: 'segment:0:start' })).toEqual({
    kind: 'canonical_segment',
    id: 'segment',
    version: '2026-09-08T07:00:00+00:00',
  });
  expect(entryCorrectionSource({ ...segmentEntry, id: 'segment:0:end' })).toEqual(
    entryCorrectionSource({ ...segmentEntry, id: 'segment:0:start' }),
  );
  // An entry without a version names no source the server could compare.
  expect(entryCorrectionSource({ ...base, sourceKind: 'legacy_entry', sourceVersion: undefined })).toBeNull();
});

// werk-flow/werkflow-planning#629: a break end of an approved correction also starts the activity
// after the break, so a correction that names it on its own changes its time only. Otherwise
// „Zeit entfernen“ on the end of a Pause would remove the work after it.
test('The entry list corrects only the time of a break boundary of an approved correction', () => {
  const at = (entryType: TimeEntry['entryType']): TimeEntry => ({ ...entry, entryType });
  expect(correctsTimeOnly(at('break_end'))).toBe(true);
  expect(correctsTimeOnly(at('break_start'))).toBe(true);
  expect(correctsTimeOnly(at('clock_in'))).toBe(false);
  expect(correctsTimeOnly(at('clock_out'))).toBe(false);
  expect(correctsTimeOnly({ ...at('break_end'), correctionApplicationId: undefined })).toBe(false);
});

// werk-flow/werkflow-planning#629, CodeRabbit on werk-flow/werkflow-app#774: the Pause row of the
// employee's Verlauf corrects its break start, which the server changes in time only. The work
// after the break starts at the break end and keeps every kind.
test('The Verlauf corrects only the time of a Pause of an approved correction', () => {
  const at = (entryType: TimeEntry['entryType']): TimeEntry => ({ ...entry, entryType });
  expect(activityCorrectsTimeOnly('break', at('break_start'))).toBe(true);
  expect(activityCorrectsTimeOnly('work', at('break_end'))).toBe(false);
  expect(activityCorrectsTimeOnly('travel', at('break_end'))).toBe(false);
  expect(
    activityCorrectsTimeOnly('break', { ...at('break_start'), correctionApplicationId: undefined }),
  ).toBe(false);
});
