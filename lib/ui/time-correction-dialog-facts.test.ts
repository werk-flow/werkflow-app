import { expect, test } from 'bun:test';
import {
  buildTimeCorrectionProposedFacts,
  initialCorrectionTimes,
  validateTimeCorrectionTimes,
} from '@/components/zeiterfassung/time-correction-dialog-facts';
import {
  approved,
  boundary,
  candidateFor,
  effectiveEntries,
  liveShift,
  olderShift,
  refusalOf,
  together,
} from '@/lib/testing/fixtures/recorded-days';
import { projectedTransitionEntries } from '@/lib/time-tracking/canonical-entries';
import { applyApprovedTimeCorrections } from '@/lib/time-corrections/projection';
import { createActivitySelection } from '@/lib/time-tracking/segments';
import { createSegmentCorrectionSnapshot } from '@/lib/time-corrections/segment-snapshot';
import {
  endShiftBeforeLastPart,
  mergeApplicationCorrection,
  mergeCorrectionProposal,
  splitSource,
} from '@/lib/time-corrections/merge-proposal';
import {
  correctionTimelineWindow,
  validateCorrectionTimeline,
  splitCorrectionFactsAtMidnight,
} from '@/lib/time-corrections/timeline-validation';
import {
  canChooseEntryCorrectionKind,
  correctionSource,
  entryCorrectionTarget,
  entrySplitIntervals,
} from '@/lib/time-corrections/entry-source';
import {
  correctionFactToEntry,
  type TimeCorrectionFact,
  type TimeCorrectionSnapshot,
} from '@/lib/time-corrections/types';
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

test('a split asks for another time where a piece would be too short for a job to count it', () => {
  const refused = { splitAt: 'Die Trennzeit muss zwischen Beginn und Ende liegen.' };
  const split = (end: string, splitAt: string) => {
    const start = '2026-10-14T06:00:15Z';
    const times = { ...initialCorrectionTimes(start, end), splitAt };
    return validateTimeCorrectionTimes('split', start, times, end);
  };
  expect(split('2026-10-14T06:01:45Z', '2026-10-14T08:01')).toEqual(refused);
  expect(split('2026-10-14T10:00:00Z', '2026-10-14T08:01')).toEqual(refused);
  expect(split('2026-10-14T10:00:00Z', '2026-10-14T08:02')).toEqual({});
  expect(split('2026-10-14T10:00:00Z', '2026-10-14T11:59')).toEqual({});
  expect(split('2026-10-14T09:59:45Z', '2026-10-14T11:59')).toEqual(refused);
});

// The corrected hour and the work after it share one recorded boundary, which stays the end of a break.
test('the end of a break that a correction made work can be corrected, and so can the start after it', () => {
  const at = (time: string) => Date.parse(`2026-09-08T${time}:00Z`);
  const recorded = liveShift('shift', at('06:00'), [
    { kind: 'work', until: at('10:00') },
    { kind: 'break', until: at('11:00') },
    { kind: 'work', until: at('12:00') },
  ]);
  const proposed = [boundary('break_start', at('10:00'), { activityKind: 'work' })];
  const wasWork = candidateFor(recorded, { kind: 'reclassify', source: 'shift-1', proposed });
  if (!wasWork) throw new Error('The first correction was refused');
  const time = approved(recorded, wasWork);
  const shown = effectiveEntries(time).filter(({ timestamp }) => Date.parse(timestamp) === at('11:00'));
  expect(shown.map(({ entryType }) => entryType)).toEqual(['clock_out', 'clock_in']);
  for (const row of shown) {
    const changed = buildTimeCorrectionProposedFacts({
      kind: 'edit',
      entry: row,
      baseEmployeeRecordId: 'person-record',
      jobId: 'none',
      activityKind: 'work',
      ...initialCorrectionTimes(row.timestamp),
      startAt: '2026-09-08T12:45',
    }).map((fact) => ({ ...fact, userId: 'person', isManual: false }));
    const source = entryCorrectionTarget(row)?.id ?? null;
    const candidate = candidateFor(time, { kind: 'edit', source, proposed: changed });
    if (!candidate) throw new Error(`The correction of the ${row.entryType} was refused`);
    expect(refusalOf(time, candidate), row.entryType).toBeNull();
    expect(
      effectiveEntries(approved(time, candidate)).map(({ timestamp }) => timestamp.slice(11, 16)),
      row.entryType,
    ).toEqual(['06:00', '10:00', '10:00', '10:45', '10:45', '12:00']);
  }
});

const range = { from: '2026-09-07T22:00:00Z', to: '2026-09-09T21:59:59.999Z' };
function facts(types: TimeEntry['entryType'][]): TimeCorrectionFact[] {
  return types.map((entryType, i) => ({
    factId: String(i),
    userId: 'user',
    employeeRecordId: 'employee',
    timestamp: new Date(Date.parse('2026-09-08T06:00Z') + i * 3_600_000).toISOString(),
    entryType,
    activityKind: entryType === 'break_start' ? 'break' : 'work',
    isManual: false,
    jobId: null,
  }));
}
function applied(fact: TimeCorrectionFact) {
  return correctionFactToEntry(fact, {
    applicationId: 'day',
    appliedAt: entry.createdAt,
    appliedBy: 'office',
    sourceFingerprint: 'version',
  });
}

test('the activity action and the server agree on complete applied sessions', () => {
  for (const types of [
    ['clock_in', 'clock_out'],
    ['clock_in', 'break_start', 'break_end', 'clock_out'],
    ['clock_in', 'break_start', 'break_end', 'break_start', 'break_end', 'clock_out'],
    ['break_end', 'clock_out'],
    ['clock_in', 'break_end', 'clock_out'],
    ['clock_in', 'break_start', 'break_end'],
  ] satisfies TimeEntry['entryType'][][]) {
    const session = facts(types);
    const target = session.find((f) => f.entryType === 'break_end') ?? session[0];
    if (!target) throw new Error('Missing target');
    const changed = mergeApplicationCorrection({
      kind: 'reallocate',
      before: { schemaVersion: 1, facts: session },
      proposed: { schemaVersion: 1, facts: [{ ...target, jobId: 'other' }] },
      factId: target.factId,
      newFactIdPrefix: 'change',
    });
    const intervals = entrySplitIntervals(session.map(applied), range);
    expect(intervals.has(applied(target).id), types.join()).toBe(changed.success);
  }
});

// Same sessions as application-correction.test.ts. Times are UTC, so 22:00 is Berlin midnight.
// Keys are the fact indexes with activity choices, including the last activity's clock-out.
for (const [label, sessions, expected] of [
  [
    'ordinary last activity and a sibling',
    ['08:00 10:00 10:30 12:00', '13:00 15:00'],
    { 0: true, 2: true, 3: true, 4: true, 5: true },
  ],
  ['two breaks', ['07:00 09:00 09:15 12:00 12:30 15:00'], { 0: true, 2: false, 4: true, 5: true }],
  [
    'break over midnight',
    ['21:00 21:50 22:00 22:00', '22:00 22:00 22:10 23:00'],
    { 0: false, 6: false, 7: false },
  ],
  [
    'break starting at midnight',
    ['19:00 20:00 20:30 22:00', '22:00 22:00 22:20 23:00'],
    { 0: true, 2: false, 3: false, 6: false, 7: false },
  ],
  [
    'break ending at midnight',
    ['19:00 21:40 22:00 22:00', '22:00 22:30 22:45 23:00'],
    { 0: false, 4: false, 6: true, 7: true },
  ],
  ['shift ending in a break', ['08:00 12:00 12:30 12:30'], { 0: false }],
  ['plain pair', ['08:00 10:00'], { 0: true, 1: true }],
  ['plain pairs meeting at midnight', ['21:00 22:00', '22:00 23:00'], { 0: true, 1: true, 2: true, 3: true }],
] as const) {
  test('deletion choices agree with the server for ' + label, () => {
    const stored = sessions
      .flatMap((session) => {
        const times = session.split(' ');
        const types = times.map((_, i): TimeEntry['entryType'] => {
          if (i === 0) return 'clock_in';
          if (i === times.length - 1) return 'clock_out';
          return i % 2 === 1 ? 'break_start' : 'break_end';
        });
        return facts(types).map((fact, i) => ({ ...fact, timestamp: '2026-10-14T' + times[i] + ':00.000Z' }));
      })
      .map((fact, i) => ({ ...fact, factId: String(i) }));
    const rows = stored.map(applied);
    const intervals = entrySplitIntervals(rows, { from: '2026-10-13T22:00Z', to: '2026-10-15T22:00Z' });
    const offered: Record<number, boolean> = {};
    for (const [i, row] of rows.entries()) {
      const interval = intervals.get(row.id);
      if (!interval) continue;
      const merged = mergeApplicationCorrection({
        kind: 'delete',
        before: { schemaVersion: 1, facts: stored },
        proposed: { schemaVersion: 1, facts: [] },
        factId: String(i),
        newFactIdPrefix: 'change',
      });
      const allowed = canChooseEntryCorrectionKind(row, interval, true, 'delete');
      expect(allowed, row.id).toBe(merged.success);
      offered[i] = allowed;
    }
    expect(offered).toEqual(expected);
  });
}

function canonical(fact: TimeCorrectionFact, segment: string): TimeEntry {
  return {
    ...applied(fact),
    correctionApplicationId: undefined,
    canonicalSegmentId: segment,
    sourceKind: 'canonical_segment',
  };
}

function splitFacts(start: TimeEntry, end: TimeEntry) {
  const times = initialCorrectionTimes(start.timestamp, end.timestamp);
  return buildTimeCorrectionProposedFacts({
    kind: 'split',
    entry: start,
    recordedEnd: end.timestamp,
    baseEmployeeRecordId: 'employee',
    activityKind: 'work',
    jobId: 'none',
    ...times,
  }).map((fact) => ({ ...fact, userId: 'user', isManual: false }));
}

test('all four rows split the entire 23:00–01:00 segment and keep both hours after the server merge', () => {
  const segment = {
    ...createActivitySelection('work'),
    id: 'overnight',
    sessionId: 'session',
    organizationId: 'org',
    employeeRecordId: 'employee',
    startedAt: '2026-09-08T21:00:00.000Z',
    endedAt: '2026-09-08T23:00:00.000Z',
  };
  const before = createSegmentCorrectionSnapshot(segment, [segment], 'user');
  const rows = before.facts.map((f) => canonical(f, segment.id));
  const intervals = entrySplitIntervals(rows, range);
  expect(rows).toHaveLength(4);
  const minutes = (list: TimeCorrectionFact[]) =>
    list.reduce((sum, f) => sum + (f.entryType === 'clock_in' ? -1 : 1) * Date.parse(f.timestamp), 0) /
    60_000;
  expect(minutes(before.facts)).toBe(120);
  for (const row of rows) {
    const bounds = intervals.get(row.id);
    if (!bounds) throw new Error('No split on ' + row.id);
    const proposed = splitFacts(bounds.start, bounds.end);
    const merged = splitSource(before, { schemaVersion: 1, facts: proposed }, null, 'new');
    if (!merged.success) throw new Error('Server refused split: ' + merged.error);
    const after = splitCorrectionFactsAtMidnight(merged.snapshot.facts);
    expect(minutes(after)).toBe(minutes(before.facts));
    expect(after.map((f) => f.timestamp)).toEqual(before.facts.map((f) => f.timestamp));
  }
  for (const partial of [rows.slice(0, 2), rows.slice(2), rows.slice(0, 3)]) {
    expect(entrySplitIntervals(partial, range).size).toBe(0);
  }
});

test('a canonical pair clipped by either end of the read window cannot replace its source', () => {
  const rows = facts(['clock_in', 'clock_out']).map((f) => canonical(f, 'work'));
  expect(entrySplitIntervals(rows, range).size).toBe(2);
  expect(entrySplitIntervals(rows, { ...range, from: '2026-09-08T06:00Z' }).size).toBe(0);
  expect(entrySplitIntervals(rows, { ...range, to: '2026-09-08T07:00Z' }).size).toBe(0);
});

test('a split is refused on a single legacy boundary and accepted beside a break, which keeps its boundary', () => {
  for (const legacy of [true, false]) {
    const session = legacy
      ? facts(['clock_in', 'clock_out'])
      : facts(['clock_in', 'break_start', 'break_end', 'clock_out']);
    const rows = session.map(
      (f, i): TimeEntry =>
        legacy
          ? { ...applied(f), correctionApplicationId: undefined, sourceKind: 'legacy_entry' }
          : canonical(f, ['first', 'pause', 'last', 'last'][i] ?? ''),
    );
    for (const row of rows) {
      if (row.entryType === 'break_start') continue;
      const source = correctionSource(row);
      const offset = row.canonicalSegmentId === 'last' ? 2 : 0;
      const start = rows[offset];
      const end = rows[offset + 1];
      if (!source || !start || !end) throw new Error('Missing source');
      const before = session.filter((_, i) => correctionSource(rows[i])?.id === source.id);
      const proposed = { schemaVersion: 1 as const, facts: splitFacts(start, end) };
      // Only the break holds where the work before it ends.
      const endAtBreak = !legacy && offset === 0 ? end.timestamp : null;
      const split = splitSource({ schemaVersion: 1, facts: before }, proposed, endAtBreak, 'new');
      if (legacy) expect(split).toEqual({ success: false, error: 'calendar_incomplete_source' });
      else {
        if (!split.success) throw new Error('Server refused split: ' + split.error);
        const kept = split.snapshot.facts.filter(({ factId }) => !factId.startsWith('new:'));
        expect(kept).toEqual(before);
        expect(split.snapshot.facts).toHaveLength(before.length + 2);
      }
      const interval = entrySplitIntervals(rows, range).get(row.id) ?? null;
      expect(canChooseEntryCorrectionKind(row, interval, true, 'split')).toBe(!legacy);
      expect(canChooseEntryCorrectionKind(row, interval, true, 'edit')).toBe(true);
    }
  }
});

// W = work, B = break. A stamped deletion removes one segment's transitions, and the last one after a
// break ends the shift where that break began. The server refuses one that breaks the sequence, leaves
// a day without its end or ends running time.
for (const [label, kinds, target, finish, refusal, closed, offered, scenario] of [
  ['first work', 'WBW', 0, '13:00', 'correction_timeline_conflict', true, false],
  ['middle work', 'WBWBW', 2, '15:00', 'correction_timeline_conflict', true, false],
  ['interior break', 'WBW', 1, '13:00', 'correction_timeline_conflict', true, false],
  ['last work', 'WBW', 2, '13:00', null, true, true],
  ['last work ending at Berlin midnight', 'WBW', 2, '22:00', 'correction_timeline_conflict', false, false],
  ['final break', 'WB', 1, '13:00', null, true, true],
  ['first of two activities without a break', 'WW', 0, '13:00', null, true, true],
  ['second of two activities without a break', 'WW', 1, '13:00', null, true, true],
  ['clipped end', 'WBW', 2, '13:00', null, true, true, 'end'],
  ['clipped start', 'WBW', 0, '13:00', 'correction_timeline_conflict', true, false, 'start'],
  ['running shift', 'WBW', 2, null, 'correction_ends_running_time', false, false],
  [
    'still running past Berlin midnight',
    'WBW',
    2,
    null,
    'correction_ends_running_time',
    false,
    false,
    'overnight',
  ],
] as const) {
  test('stamped deletion of ' + label, () => {
    const at = (time: string) => '2026-09-08T' + time + ':00.000Z';
    const now = new Date(at(!finish && scenario !== 'overnight' ? '15:00' : '22:30'));
    const session = Array.from(kinds, (kind, i) => ({
      ...createActivitySelection(kind === 'B' ? 'break' : 'work'),
      id: String(i),
      employeeRecordId: 'employee',
      organizationId: 'org',
      sessionId: 'session',
      startedAt: at(String(10 + i) + ':00'),
      endedAt: i === kinds.length - 1 ? finish && at(finish) : at(String(11 + i) + ':00'),
    }));
    const project = ({ from, to }: typeof range) =>
      projectedTransitionEntries(
        session.map((segment) => ({
          segment,
          row: { created_at: segment.startedAt, updated_at: segment.endedAt ?? segment.startedAt },
        })),
        new Map([['employee', 'user']]),
        { from: new Date(from), to: new Date(to), now },
      );
    const segment = session[target];
    if (!segment) throw new Error('Missing segment');
    const parts = session.slice(0, target + 1).map((part) => ({
      id: part.id,
      facts: createSegmentCorrectionSnapshot(part, session, 'user', now).facts,
    }));
    const shiftEnd = endShiftBeforeLastPart(parts, 'new');
    const before: TimeCorrectionSnapshot = {
      schemaVersion: 1,
      facts: shiftEnd?.before ?? parts.at(-1)?.facts ?? [],
    };
    const snapshot = shiftEnd
      ? { ...before, facts: shiftEnd.proposed }
      : mergeCorrectionProposal('delete', before, { schemaVersion: 1, facts: [] });
    const window = correctionTimelineWindow(before.facts);
    if (!snapshot || !window) throw new Error('Missing deletion proposal or timeline');
    const entries = project(window);
    const candidate = {
      applicationId: 'new',
      requestId: 'request',
      appliedBy: 'office',
      appliedAt: timestamp,
      sourceFingerprint: 'version',
      sources: (shiftEnd?.changed ?? [segment]).map(({ id }) => ({
        id,
        kind: 'canonical_segment' as const,
        version: 'version',
      })),
      snapshot,
    };
    expect(
      validateCorrectionTimeline({
        entries,
        organizationId: 'org',
        applications: [],
        candidates: [candidate],
        affectedDays: window.affectedDays,
        running: new Map(
          finish ? [] : [[segment.id, { userId: 'user', kind: segment.kind, startedAt: segment.startedAt }]],
        ),
      }),
    ).toBe(refusal);
    expect(entries.at(-1)?.entryType === 'clock_out').toBe(finish !== null);
    const remaining = applyApprovedTimeCorrections(entries, [candidate], 'org');
    expect(remaining.at(-1)?.entryType === 'clock_out').toBe(closed);

    const visible = { ...range };
    if (scenario === 'start') visible.from = at('10:30');
    if (scenario === 'end') visible.to = at('12:30');
    const rows = project(visible);
    const intervals = entrySplitIntervals(rows, visible);
    const targets = rows.filter((row) => row.canonicalSegmentId === segment.id);
    expect(targets.length).toBeGreaterThan(0);
    for (const row of targets) {
      const interval = intervals.get(row.id) ?? null;
      const history = { entries: rows, range: visible };
      expect(canChooseEntryCorrectionKind(row, interval, true, 'delete', history), row.id).toBe(offered);
      for (const kind of ['edit', 'reclassify', 'reallocate'] as const) {
        expect(canChooseEntryCorrectionKind(row, interval, true, kind, history)).toBe(true);
      }
      // Work with both ends in view, that no midnight hides; beside a break too.
      const hasBothEnds = kinds === 'WW' || ['first work', 'middle work', 'last work'].includes(label);
      expect(canChooseEntryCorrectionKind(row, interval, true, 'split', history)).toBe(hasBothEnds);
      expect(canChooseEntryCorrectionKind(row, interval, true, 'reassign', history)).toBe(kinds === 'WW');
    }
  });
}

test('time that still runs offers no deletion, split or reassignment, also where the view closes it at midnight', () => {
  const running = {
    ...createActivitySelection('work'),
    id: 'night',
    employeeRecordId: 'employee',
    organizationId: 'org',
    sessionId: 'session',
    startedAt: '2026-09-08T18:00:00.000Z',
    endedAt: null,
  };
  // Only the evening before: the segment runs on, but its last row here is the clock-out at 00:00.
  const rows = projectedTransitionEntries(
    [{ segment: running, row: { created_at: running.startedAt, updated_at: running.startedAt } }],
    new Map([['employee', 'user']]),
    {
      from: new Date(range.from),
      to: new Date('2026-09-08T21:59:59.999Z'),
      now: new Date('2026-09-09T04:00:00.000Z'),
    },
  );
  expect(rows.map(({ entryType }) => entryType)).toEqual(['clock_in', 'clock_out']);
  const offers = (row: TimeEntry, interval: null | undefined) =>
    (['edit', 'reclassify', 'reallocate', 'delete', 'split', 'reassign'] as const).filter((kind) =>
      canChooseEntryCorrectionKind(row, interval, true, kind),
    );
  for (const row of rows) {
    for (const interval of [null, undefined])
      expect(offers(row, interval)).toEqual(['edit', 'reclassify', 'reallocate']);
    expect(offers({ ...row, isRunning: undefined }, undefined)).toContain('delete');
  }
});

test('a forgotten clock-out on an earlier day changes nothing in what a later shift offers', () => {
  const at = (time: string, day = 6) => Date.parse(`2026-11-0${day}T${time}:00+01:00`);
  const forgotten = olderShift('forgotten', at('08:00', 5), [{ kind: 'work', until: at('12:00', 5) }]);
  const history = { ...forgotten, entries: forgotten.entries.slice(0, -1) };
  const range = { from: '2026-11-01T00:00:00Z', to: '2026-11-30T00:00:00Z' };
  // A shift that ends at midnight has no clear new end, so its last work stays.
  for (const [until, offered] of [
    [at('17:00'), true],
    [at('00:00', 7), false],
  ] as const) {
    const day = liveShift('day', at('08:00'), [
      { kind: 'work', until: at('12:00') },
      { kind: 'break', until: at('12:30') },
      { kind: 'work', until },
    ]);
    const lastWork = day.entries.find(({ entryType }) => entryType === 'break_end');
    if (!lastWork) throw new Error('The shift goes on after its break.');
    for (const time of [day, together(history, day)]) {
      const window = { entries: time.entries, range };
      const deletion = candidateFor(time, { kind: 'delete', source: 'day-2' });
      expect(deletion !== null && refusalOf(time, deletion) === null).toBe(offered);
      expect(canChooseEntryCorrectionKind(lastWork, null, true, 'delete', window)).toBe(offered);
      expect(canChooseEntryCorrectionKind(lastWork, null, true, 'reassign', window)).toBe(false);
    }
  }
});
