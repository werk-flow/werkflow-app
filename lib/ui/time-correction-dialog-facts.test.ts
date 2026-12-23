import { expect, test } from 'bun:test';
import {
  buildTimeCorrectionProposedFacts,
  initialCorrectionTimes,
  validateTimeCorrectionTimes,
} from '@/components/zeiterfassung/time-correction-dialog-facts';
import type { TimeEntry } from '@/lib/time-tracking/types';

// docs/features/time-tracking.md, "Corrections": splitting keeps the source's activity and job.
const timestamp = '2026-10-14T08:00:00.000Z';
const entry: TimeEntry = {
  id: 'drive',
  organizationId: 'organization',
  userId: 'person',
  entryType: 'clock_in',
  timestamp,
  activityKind: 'travel',
  jobId: 'recorded-job',
  isManual: false,
  status: 'approved',
  reviewedBy: null,
  reviewedAt: null,
  createdAt: timestamp,
  updatedAt: timestamp,
};

test('switching from an edited activity or job picker to split keeps the recorded activity and job', () => {
  const facts = buildTimeCorrectionProposedFacts({
    kind: 'split',
    entry,
    baseEmployeeRecordId: 'record',
    activityKind: 'work',
    jobId: 'unsaved-picker-job',
    startAt: '2026-10-14T10:00',
    splitAt: '2026-10-14T11:00',
    endAt: '2026-10-14T12:00',
  });
  expect(facts).toHaveLength(4);
  for (const fact of facts) expect(fact).toMatchObject({ activityKind: 'travel', jobId: 'recorded-job' });
});

test('without a recorded end the fields keep their one-hour Berlin clock defaults', () => {
  const opensOn = (recordedAt: string, startAt: string, later: string) =>
    expect(initialCorrectionTimes(recordedAt), recordedAt).toEqual({ startAt, splitAt: later, endAt: later });
  opensOn('2026-10-14T08:00:59.000Z', '2026-10-14T10:00', '2026-10-14T11:00');
  opensOn('2026-12-31T22:30:00.000Z', '2026-12-31T23:30', '2027-01-01T00:30');
  // The two 02:20s of the repeated autumn hour, and 01:20 before the skipped spring hour.
  opensOn('2026-10-25T00:20:00.000Z', '2026-10-25T02:20', '2026-10-25T03:20');
  opensOn('2026-10-25T01:20:00.000Z', '2026-10-25T02:20', '2026-10-25T03:20');
  opensOn('2026-03-29T00:20:00.000Z', '2026-03-29T01:20', '2026-03-29T03:20');
});

test('start, split and end are ordered by their instants, not by their text', () => {
  const split = (recordedAt: string, startAt: string, splitAt: string, endAt: string) =>
    validateTimeCorrectionTimes('split', recordedAt, { startAt, splitAt, endAt });
  const outOfOrder = { splitAt: 'Die Trennzeit muss zwischen Beginn und Ende liegen.' };
  expect(split(timestamp, '2026-10-14T10:00', '2026-10-14T10:30', '2026-10-14T11:00')).toEqual({});
  expect(split(timestamp, '2026-10-14T10:00', '2026-10-14T11:00', '2026-10-14T11:00')).toEqual(outOfOrder);
  // 02:30 is skipped in spring and means 03:30, after the end at 03:20.
  expect(
    split('2026-03-29T00:20:00.000Z', '2026-03-29T01:20', '2026-03-29T02:30', '2026-03-29T03:20'),
  ).toEqual(outOfOrder);
  expect(
    split('2026-10-25T01:20:33.123Z', '2026-10-25T02:20', '2026-10-25T02:30', '2026-10-25T02:40'),
  ).toEqual({});
});

test('a time field that names no time asks for one, and only where the kind shows it', () => {
  const missing = 'Bitte gib Datum und Uhrzeit an.';
  const times = { startAt: '2026-10-14T10:00', splitAt: '', endAt: '2026-10-14' };
  expect(validateTimeCorrectionTimes('split', timestamp, times)).toEqual({
    splitAt: missing,
    endAt: missing,
  });
  expect(validateTimeCorrectionTimes('edit', timestamp, times)).toEqual({});
  expect(validateTimeCorrectionTimes('edit', timestamp, { ...times, startAt: '' })).toEqual({
    startAt: missing,
  });
  expect(validateTimeCorrectionTimes('delete', timestamp, { ...times, startAt: '' })).toEqual({});
});

test('a split opens on the recorded end and elapsed midpoint, down to a Berlin minute', () => {
  for (const [start, end, splitAt, endAt] of [
    ['2026-10-14T05:00Z', '2026-10-14T10:00Z', '2026-10-14T09:30', '2026-10-14T12:00'],
    ['2026-12-31T22:45Z', '2026-12-31T23:10Z', '2026-12-31T23:57', '2027-01-01T00:10'],
    ['2026-03-29T00:40Z', '2026-03-29T01:20Z', '2026-03-29T03:00', '2026-03-29T03:20'],
  ] as const) {
    const times = initialCorrectionTimes(start, end);
    expect(times, start).toMatchObject({ splitAt, endAt });
    expect(validateTimeCorrectionTimes('split', start, times, end)).toEqual({});
  }
});

test('a split across the repeated hour sends each unchanged bound exactly and the second 02:05', () => {
  const start = '2026-10-25T00:40:23.123Z';
  const end = '2026-10-25T01:30:45.456Z';
  const times = initialCorrectionTimes(start, end);
  expect(times).toEqual({
    startAt: '2026-10-25T02:40',
    splitAt: '2026-10-25T02:05',
    endAt: '2026-10-25T02:30',
  });
  const send = (changes: Partial<typeof times>) => {
    const fields = { ...times, ...changes };
    expect(validateTimeCorrectionTimes('split', start, fields, end)).toEqual({});
    return buildTimeCorrectionProposedFacts({
      kind: 'split',
      entry: { ...entry, timestamp: start },
      recordedEnd: end,
      baseEmployeeRecordId: 'record',
      activityKind: 'travel',
      jobId: 'recorded-job',
      ...fields,
    }).map((fact) => fact.timestamp);
  };
  const middle = '2026-10-25T01:05:00.000Z';
  expect(send({})).toEqual([start, middle, middle, end]);
  expect(send({ startAt: '2026-10-25T02:45' })).toEqual(['2026-10-25T00:45:00.000Z', middle, middle, end]);
  expect(send({ endAt: '2026-10-25T02:20' })).toEqual([start, middle, middle, '2026-10-25T01:20:00.000Z']);
});

test('a split with no interior minute asks for a valid split without extending the activity', () => {
  const start = '2026-10-14T08:00:11Z';
  const end = '2026-10-14T08:01:00Z';
  const times = initialCorrectionTimes(start, end);
  expect(times.endAt).toBe('2026-10-14T10:01');
  expect(validateTimeCorrectionTimes('split', start, times, end)).toEqual({
    splitAt: 'Die Trennzeit muss zwischen Beginn und Ende liegen.',
  });
});
