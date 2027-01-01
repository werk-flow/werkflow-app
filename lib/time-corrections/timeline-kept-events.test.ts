import { describe, expect, test } from 'bun:test';

import {
  buildTimelineFacts,
  MAX_TIMELINE_ROWS,
  editTimelineRow,
  newTimelineRow,
  resolveCorrectionTimeline,
  timelineRowsFromKeptEvents,
  type CorrectionTimelineRow,
  type KeptClockEvent,
} from './timeline';

const JOB = '40000000-0000-4000-8000-000000000001';
const OTHER_JOB = '40000000-0000-4000-8000-000000000002';
const RECORD = '50000000-0000-4000-8000-000000000001';
const WORK = { kind: 'work', allocationKind: 'unallocated', jobId: null } as const;
const WORK_ON_JOB = { kind: 'work', allocationKind: 'job', jobId: JOB } as const;
const BREAK = { kind: 'break', allocationKind: 'none' } as const;

type Tap = [KeptClockEvent['action'], capturedAt: string, KeptClockEvent['selection']];

/** The rows of these taps, each tap's operation id naming its place. */
function rowsOf(...taps: Tap[]) {
  const events = taps.map(([action, capturedAt, selection], index) => ({
    operationId: `tap-${index}`,
    action,
    capturedAt,
    selection,
  }));
  return timelineRowsFromKeptEvents(events, () => 'empty');
}

/** What a request for the unchanged rows files. */
function filed(dateIso: string, rows: CorrectionTimelineRow[]) {
  const resolved = resolveCorrectionTimeline(dateIso, rows);
  if (!resolved.valid) throw new Error(JSON.stringify(resolved.errors));
  return buildTimelineFacts(resolved.segments, RECORD).map((fact) => [
    fact.entryType,
    fact.timestamp,
    fact.activity.kind,
  ]);
}

describe('the rows of a session a phone kept without signal', () => {
  test('work, its break and the work after it are filed at the captured minutes', () => {
    const { rows, startKey } = rowsOf(
      ['start', '2026-11-09T06:00:41.000Z', WORK],
      ['switch', '2026-11-09T11:00:12.000Z', BREAK],
      ['switch', '2026-11-09T11:30:03.000Z', WORK],
      ['end', '2026-11-09T15:00:59.000Z', null],
    );
    expect(startKey).toBe('tap-0');
    expect(filed('2026-11-09', rows)).toEqual([
      ['clock_in', '2026-11-09T06:00:00.000Z', 'work'],
      ['break_start', '2026-11-09T11:00:00.000Z', 'break'],
      ['break_end', '2026-11-09T11:30:00.000Z', 'work'],
      ['clock_out', '2026-11-09T15:00:00.000Z', 'work'],
    ]);
  });

  test('each activity keeps its job and the details live capture asked for', () => {
    const { rows } = rowsOf(
      [
        'start',
        '2026-11-09T06:00:00.000Z',
        {
          kind: 'travel',
          allocationKind: 'job',
          jobId: JOB,
          travelRoute: 'company_to_site',
          travelRole: 'driver',
        },
      ],
      ['switch', '2026-11-09T07:00:00.000Z', WORK_ON_JOB],
      ['switch', '2026-11-09T09:00:00.000Z', { kind: 'callout', allocationKind: 'job', jobId: OTHER_JOB }],
      [
        'switch',
        '2026-11-09T10:00:00.000Z',
        { kind: 'standby', allocationKind: 'none', standbyContext: 'on_site' },
      ],
      [
        'switch',
        '2026-11-09T11:00:00.000Z',
        { kind: 'internal_activity', allocationKind: 'internal_activity', internalType: 'training' },
      ],
      ['end', '2026-11-09T12:00:00.000Z', null],
    );
    expect(rows).toMatchObject([
      { kind: 'travel', jobId: JOB, travelRoute: 'company_to_site', travelRole: 'driver' },
      { kind: 'work', jobId: JOB },
      { kind: 'callout', jobId: OTHER_JOB },
      { kind: 'standby', jobId: null, standbyContext: 'on_site' },
      { kind: 'internal_activity', jobId: null, internalType: 'training' },
    ]);
  });

  test('a start without an end has an empty end, and an end kept alone an empty start', () => {
    expect(rowsOf(['start', '2026-11-09T06:00:00.000Z', WORK])).toMatchObject({
      rows: [{ start: '07:00', end: '' }],
      startKey: 'tap-0',
    });
    expect(rowsOf(['end', '2026-11-09T15:00:00.000Z', null])).toMatchObject({
      rows: [{ start: '', end: '16:00' }],
      startKey: 'tap-0',
    });
  });

  test('an activity left within its minute has no time to file, and the next one holds the start', () => {
    expect(
      rowsOf(
        ['start', '2026-11-09T06:00:05.000Z', WORK],
        ['switch', '2026-11-09T06:00:40.000Z', WORK_ON_JOB],
        ['end', '2026-11-09T07:00:00.000Z', null],
      ),
    ).toMatchObject({ rows: [{ start: '07:00', end: '08:00', jobId: JOB }], startKey: 'tap-1' });
  });

  test('a night goes on after midnight on the next day', () => {
    const { rows } = rowsOf(
      ['start', '2026-11-09T21:00:00.000Z', WORK],
      ['switch', '2026-11-09T22:45:00.000Z', BREAK],
      ['switch', '2026-11-09T23:15:00.000Z', WORK],
      ['end', '2026-11-10T01:00:00.000Z', null],
    );
    expect(filed('2026-11-09', rows).map(([, timestamp]) => timestamp)).toEqual([
      '2026-11-09T21:00:00.000Z',
      '2026-11-09T22:45:00.000Z',
      '2026-11-09T23:15:00.000Z',
      '2026-11-10T01:00:00.000Z',
    ]);
  });

  test('a day that ended during its break is filed with that break and its captured end', () => {
    const { rows, startKey } = rowsOf(
      ['start', '2026-11-09T06:00:00.000Z', WORK],
      ['switch', '2026-11-09T10:00:00.000Z', BREAK],
      ['end', '2026-11-09T10:30:00.000Z', null],
    );
    expect(startKey).toBe('tap-0');
    expect(filed('2026-11-09', rows)).toEqual([
      ['clock_in', '2026-11-09T06:00:00.000Z', 'work'],
      ['break_start', '2026-11-09T10:00:00.000Z', 'break'],
      ['clock_out', '2026-11-09T10:30:00.000Z', 'break'],
    ]);
  });

  test('only the break that ended the session may stand last, and only after an activity', () => {
    const { rows } = rowsOf(
      ['start', '2026-11-09T06:00:00.000Z', WORK],
      ['switch', '2026-11-09T10:00:00.000Z', BREAK],
      ['end', '2026-11-09T10:30:00.000Z', null],
    );
    const later = newTimelineRow('later', { start: '12:00', end: '13:00' });
    const added = rows.map((row) => ({ ...row, endsSession: false }));
    const workedToTheEnd = rowsOf(
      ['start', '2026-11-09T06:00:00.000Z', WORK],
      ['switch', '2026-11-09T10:00:00.000Z', WORK_ON_JOB],
      ['end', '2026-11-09T10:30:00.000Z', null],
    ).rows.map((row, index) => (index === 1 ? editTimelineRow(row, { kind: 'break' }) : row));
    for (const refused of [[...rows, later], added, rows.slice(1), workedToTheEnd])
      expect(resolveCorrectionTimeline('2026-11-09', refused).valid).toBe(false);
  });

  test('a tap in the first pass of the repeated autumn hour starts empty, so no hour is lost', () => {
    const night = (start: string) =>
      rowsOf(
        ['start', start, WORK],
        ['switch', '2026-10-25T01:30:00.000Z', WORK_ON_JOB],
        ['end', '2026-10-25T03:00:00.000Z', null],
      );
    expect(night('2026-10-25T00:15:00.000Z')).toEqual({ rows: [newTimelineRow('empty')], startKey: null });
    expect(filed('2026-10-25', night('2026-10-24T23:30:00.000Z').rows).map(([, at]) => at)).toEqual([
      '2026-10-24T23:30:00.000Z',
      '2026-10-25T01:30:00.000Z',
      '2026-10-25T01:30:00.000Z',
      '2026-10-25T03:00:00.000Z',
    ]);
  });

  test('a session with more activities than a timeline holds starts empty and names no kept start', () => {
    const quarterHours = (count: number) =>
      Array.from({ length: count }, (_, index): Tap => {
        const capturedAt = new Date(Date.parse('2026-11-09T06:00:00.000Z') + index * 15 * 60_000);
        return [index === 0 ? 'start' : 'switch', capturedAt.toISOString(), WORK];
      });
    expect(rowsOf(...quarterHours(MAX_TIMELINE_ROWS))).toMatchObject({ startKey: 'tap-0' });
    expect(rowsOf(...quarterHours(MAX_TIMELINE_ROWS + 1))).toEqual({
      rows: [newTimelineRow('empty')],
      startKey: null,
    });
  });
});
