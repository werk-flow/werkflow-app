import { describe, expect, test } from 'bun:test';
import { readerMinutes } from '@/lib/testing/fixtures/shift-ended-in-break';
import { correctionFact } from '@/lib/testing/time-correction-arbitraries';
import type { TimeCorrectionFact } from '@/lib/time-corrections/types';
import { recordedVisitWindow } from '@/lib/work-artifacts/visit-window';
import type { TimeEntry } from './types';

// docs/features/time-tracking.md, "Corrections": a fact that starts or continues time and carries
// the activity "break" is break up to the next fact, in the weekly view as in the Zeitkonto.

// Berlin is UTC+1 on these dates, so midnight is 23:00.
const at = (time: string) => Date.parse(`2025-01-${time}:00.000Z`);
let facts = 0;
const fact = (entryType: TimeCorrectionFact['entryType'], time: string, onBreak = false) =>
  correctionFact(
    `fact-${facts++}`,
    entryType,
    at(time),
    onBreak ? { activityKind: 'break', activity: { kind: 'break', allocationKind: 'none' } } : {},
  );
const both = (work: number, rest: number) => ({ weeklyView: { work, rest }, timeAccount: { work, rest } });

describe('Time whose starting fact carries the activity "break"', () => {
  test('after a break end is break up to the later clock-out', () => {
    const stored = [
      fact('clock_in', '14T07:00'),
      fact('break_start', '14T11:00', true),
      fact('break_end', '14T11:30', true),
      fact('clock_out', '14T12:00', true),
    ];
    expect(readerMinutes(stored)).toEqual(both(240, 60));
  });

  test('over midnight is break on both days, though the second day has no break start', () => {
    const stored = [
      fact('clock_in', '14T19:00'),
      fact('break_start', '14T22:30', true),
      fact('break_end', '14T22:50', true),
      fact('clock_out', '14T23:00', true),
      fact('clock_in', '14T23:00', true),
      fact('clock_out', '14T23:30', true),
    ];
    expect(readerMinutes(stored)).toEqual(both(210, 60));
  });

  test('from midnight is break before a break start that a correction moved to 00:10', () => {
    const stored = [
      fact('clock_in', '14T19:00'),
      fact('break_start', '14T22:30', true),
      fact('break_end', '14T23:00', true),
      fact('clock_out', '14T23:00', true),
      fact('clock_in', '14T23:00', true),
      fact('break_start', '14T23:10', true),
      fact('break_end', '14T23:30', true),
      fact('clock_out', '14T23:30', true),
    ];
    expect(readerMinutes(stored)).toEqual(both(210, 60));
  });

  test('is break when a correction made a whole interval a break', () => {
    expect(readerMinutes([fact('clock_in', '14T07:00', true), fact('clock_out', '14T08:00', true)])).toEqual(
      both(0, 60),
    );
  });

  test('ends at a later clock-in, which starts work', () => {
    const stored = [
      fact('clock_in', '14T07:00'),
      fact('break_start', '14T08:00', true),
      fact('break_end', '14T08:20', true),
      fact('clock_in', '14T08:30'),
      fact('clock_out', '14T09:00'),
    ];
    expect(readerMinutes(stored)).toEqual(both(90, 30));
  });

  test('keeps its minutes when the break start after it has no end yet', () => {
    const open = [fact('clock_in', '14T08:00', true), fact('break_start', '14T08:10', true)];
    expect(readerMinutes(open)).toEqual(both(0, 10));
  });

  test('is no part of the visit that a new work report suggests', () => {
    const entry = (
      id: string,
      entryType: TimeEntry['entryType'],
      time: string,
      onBreak = false,
    ): TimeEntry => ({
      id,
      userId: 'person',
      organizationId: 'org',
      entryType,
      timestamp: new Date(at(time)).toISOString(),
      isManual: false,
      jobId: 'job',
      status: 'approved',
      reviewedBy: null,
      reviewedAt: null,
      createdAt: '2025-01-14T00:00:00.000Z',
      updatedAt: '2025-01-14T00:00:00.000Z',
      activityKind: onBreak ? 'break' : 'work',
    });
    const window = recordedVisitWindow(
      [
        entry('pause-start', 'clock_in', '14T08:00', true),
        entry('pause-end', 'clock_out', '14T10:00', true),
        entry('work-start', 'clock_in', '14T10:00'),
        entry('work-end', 'clock_out', '14T12:00'),
      ],
      { jobId: 'job', userId: 'person', now: new Date(at('14T13:00')) },
    );
    expect(window).toEqual({ startedAt: '2025-01-14T10:00:00.000Z', endedAt: '2025-01-14T12:00:00.000Z' });
  });
});
