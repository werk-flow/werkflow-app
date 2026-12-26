import { expect, test } from 'bun:test';
import type { TimeEntry } from '@/lib/time-tracking/types';
import {
  activityCorrectsTimeOnly,
  canChooseEntryCorrectionKind,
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

// A shift over midnight has several entries of one type, so the dialog says which one it opened.
test('the dialog names a live entry by its recorded time, and the own-time read does not', () => {
  const live: TimeEntry = {
    ...entry,
    correctionApplicationId: undefined,
    sourceKind: 'canonical_segment',
    canonicalSegmentId: 'segment',
    correctionSourceFingerprint: undefined,
    sourceVersion: 'version',
    timestamp: '2026-09-08T22:00:00+00:00',
  };
  const source = { kind: 'canonical_segment' as const, id: 'segment' };
  expect(entryCorrectionTarget(live)).toEqual({ ...source, originalTimestamp: '2026-09-08T22:00:00.000Z' });
  expect(entryCorrectionSource(live)).toEqual({ ...source, version: 'version' });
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

// werk-flow/werkflow-planning#1241: beside a break that a correction made work, an entry shows a start of
// work where its source holds a boundary of the break, and the server goes by the stored boundary.
test('What a start of work offers beside a corrected break follows the boundary that is stored', () => {
  const shown = (entryType: TimeEntry['entryType']): TimeEntry => ({
    ...entry,
    recorded: [{ ...entry, entryType }],
  });
  // The start of the corrected break itself: its time only.
  expect(correctsTimeOnly(shown('break_start'))).toBe(true);
  expect(activityCorrectsTimeOnly('work', shown('break_start'))).toBe(true);
  // The activity after it goes on in its session, so it cannot move to another person alone.
  expect(activityCorrectsTimeOnly('work', shown('break_end'))).toBe(false);
  expect(canChooseEntryCorrectionKind(entry, undefined, true, 'reassign')).toBe(true);
  expect(canChooseEntryCorrectionKind(shown('break_end'), undefined, true, 'reassign')).toBe(false);
  // A live entry finds its boundary by the type it shows, and the segment holds no start of work there.
  const live = { correctionApplicationId: undefined, sourceKind: 'canonical_segment' as const };
  const start: TimeEntry = {
    ...entry,
    ...live,
    canonicalSegmentId: 'segment',
    sourceVersion: '2026-09-08T07:00:00+00:00',
  };
  expect(entryCorrectionSource(start)).not.toBeNull();
  expect(entryCorrectionSource({ ...start, recorded: [{ ...start, entryType: 'break_end' }] })).toBeNull();
});

// werk-flow/werkflow-planning#1190: a split keeps the recorded start and end, and each of its two
// pieces may stay open for 24 hours, or for the whole 25-hour day of the autumn clock change.
test.each([
  ['24 hours', '2026-09-08T06:00:00.000Z', '2026-09-09T06:00:00.000Z', true],
  ['48 hours', '2026-09-08T06:00:00.000Z', '2026-09-10T06:00:00.000Z', true],
  ['a minute more', '2026-09-08T06:00:00.000Z', '2026-09-10T06:01:00.000Z', false],
  ['72 hours', '2026-09-08T06:00:00.000Z', '2026-09-11T06:00:00.000Z', false],
  // From 00:30 on that day to 23:50 on the next one: 24.5 hours until midnight, and 23:50 after it.
  [
    '48 hours and 20 minutes from the 25-hour day',
    '2026-10-24T22:30:00.000Z',
    '2026-10-26T22:50:00.000Z',
    true,
  ],
])(
  'Live work of %s offers a split only when both pieces can be short enough',
  (_name, from, to, isOffered) => {
    const live: TimeEntry = { ...entry, correctionApplicationId: undefined, sourceKind: 'canonical_segment' };
    const start = { ...live, timestamp: from };
    const interval = {
      start,
      end: { ...live, entryType: 'clock_out' as const, timestamp: to },
      canDelete: true,
      canReassign: true,
    };
    expect(canChooseEntryCorrectionKind(start, interval, false, 'split')).toBe(isOffered);
  },
);
