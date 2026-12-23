import { describe, expect, test } from 'bun:test';
import { buildLegacyIntervals } from '@/lib/time-accounts/legacy-intervals';
import {
  createActivitySelection,
  projectTimeSegmentsToLegacyTransitions,
  type TimeSegmentFact,
} from '@/lib/time-tracking/segments';
import { readerMinutes, shiftEndedInBreak } from '@/lib/testing/fixtures/shift-ended-in-break';
import { validateDayEntrySequence } from '@/lib/time-tracking/validation';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import { mergeApplicationCorrection, mergeCorrectionProposal } from './merge-proposal';
import { applyApprovedTimeCorrections } from './projection';
import { createSegmentCorrectionSnapshot } from './segment-snapshot';
import { exceedsLongestOpenTime, splitCorrectionFactsAtMidnight } from './timeline-validation';
import {
  correctionFactToEntry,
  type TimeCorrectionApplicationProjection,
  type TimeCorrectionFact,
  type TimeCorrectionSnapshot,
} from './types';

// A shift of 9 h (07:00 to 16:00 Berlin) that the person never ended on the
// clock; recovery ended it two days later at 16:30 Berlin.
const recovered: TimeSegmentFact = {
  ...createActivitySelection('work'),
  id: 'segment',
  sessionId: 'session',
  organizationId: 'org',
  employeeRecordId: 'person',
  startedAt: '2026-09-07T05:00:00.000Z',
  endedAt: '2026-09-09T14:30:00.000Z',
};
const realStart = '2026-09-07T05:00:00.000Z';
const realEnd = '2026-09-07T14:00:00.000Z';
const NINE_HOURS = 9 * 60;
const before = createSegmentCorrectionSnapshot(recovered, [recovered], 'user');
const template: TimeCorrectionFact = (() => {
  const [first] = before.facts;
  if (!first) throw new Error('Missing source fact fixture.');
  return first;
})();

function proposed(...facts: Array<['clock_in' | 'clock_out', string]>): TimeCorrectionSnapshot {
  return {
    schemaVersion: 1,
    facts: facts.map(([entryType, timestamp]) => ({ ...template, factId: entryType, entryType, timestamp })),
  };
}

/** What the office approves: the merged proposal, split at midnight as submission stores it. */
function approve(proposal: TimeCorrectionSnapshot | null): TimeCorrectionApplicationProjection {
  if (!proposal) throw new Error('Expected an editable source.');
  expect(exceedsLongestOpenTime(proposal.facts)).toBe(false);
  return {
    applicationId: 'application',
    requestId: 'request',
    appliedAt: '2026-09-10T08:00:00.000Z',
    appliedBy: 'office',
    sourceFingerprint: 'version',
    sources: [{ kind: 'canonical_segment', id: recovered.id, version: 'version' }],
    snapshot: { ...proposal, facts: splitCorrectionFactsAtMidnight(proposal.facts) },
  };
}

/** The minutes the time account counts once the correction is approved. */
function countedMinutes(application: TimeCorrectionApplicationProjection): number {
  const raw = projectTimeSegmentsToLegacyTransitions(
    [recovered],
    new Date('2026-09-06T00:00:00.000Z'),
    new Date('2026-09-11T00:00:00.000Z'),
  ).map((point, index) => ({
    ...correctionFactToEntry(
      { ...template, factId: String(index), entryType: point.entryType, timestamp: point.timestamp },
      { ...application, applicationId: 'raw' },
    ),
    id: `raw-${index}`,
    correctionApplicationId: undefined,
    canonicalSegmentId: point.segmentId,
  }));
  const intervals = buildLegacyIntervals(applyApprovedTimeCorrections(raw, [application], 'org'), 'person');
  return intervals.reduce(
    (minutes, interval) => minutes + (Date.parse(interval.endedAt) - Date.parse(interval.startedAt)) / 60_000,
    0,
  );
}

describe('an edit of a recovery-ended segment that spans several days', () => {
  test('the uncorrected source counts every day up to the recovery end', () => {
    expect(before.facts.map((fact) => fact.entryType)).toEqual([
      'clock_in',
      'clock_out',
      'clock_in',
      'clock_out',
      'clock_in',
      'clock_out',
    ]);
    expect(countedMinutes(approve(before))).toBe(57.5 * 60);
  });

  test('a whole clock_in/clock_out pair replaces the source and counts only its span', () => {
    const proposal = mergeCorrectionProposal(
      'edit',
      before,
      proposed(['clock_in', realStart], ['clock_out', realEnd]),
    );
    expect(proposal?.facts.map((fact) => [fact.entryType, fact.timestamp])).toEqual([
      ['clock_in', realStart],
      ['clock_out', realEnd],
    ]);
    expect(countedMinutes(approve(proposal))).toBe(NINE_HOURS);
  });

  test('a new end alone ends the segment there and drops the later days', () => {
    const proposal = mergeCorrectionProposal('edit', before, proposed(['clock_out', realEnd]));
    expect(countedMinutes(approve(proposal))).toBe(NINE_HOURS);
  });

  test('a new start alone keeps every day up to the recovery end', () => {
    const proposal = mergeCorrectionProposal(
      'edit',
      before,
      proposed(['clock_in', '2026-09-07T06:00:00.000Z']),
    );
    expect(countedMinutes(approve(proposal))).toBe(56.5 * 60);
  });

  test('a later new end replaces the close instead of adding a second one', () => {
    const laterEnd = '2026-09-09T15:00:00.000Z';
    const proposal = mergeCorrectionProposal('edit', before, proposed(['clock_out', laterEnd]));
    const closes = proposal?.facts.filter((fact) => fact.entryType === 'clock_out') ?? [];
    expect(proposal?.facts.at(-1)?.timestamp).toBe(laterEnd);
    expect(
      closes.filter((fact) => Date.parse(fact.timestamp) > Date.parse(recovered.endedAt ?? '')),
    ).toHaveLength(1);
    expect(closes.some((fact) => fact.timestamp === recovered.endedAt)).toBe(false);
    expect(countedMinutes(approve(proposal))).toBe(58 * 60);
  });

  test('a pair edit keeps a source whose pieces differ in a qualifier', () => {
    const travel = (travelRole: 'driver' | 'passenger'): TimeActivitySelection => ({
      kind: 'travel',
      allocationKind: 'unallocated',
      jobId: null,
      travelRoute: 'company_to_site',
      travelRole,
    });
    const [firstIn, firstOut, secondIn, secondOut] = before.facts;
    if (!firstIn || !firstOut || !secondIn || !secondOut) throw new Error('Missing source fact fixture.');
    const mixed: TimeCorrectionSnapshot = {
      schemaVersion: 1,
      facts: [
        { ...firstIn, activityKind: 'travel', activity: travel('driver') },
        { ...firstOut, activityKind: 'travel', activity: travel('driver') },
        { ...secondIn, activityKind: 'travel', activity: travel('passenger') },
        { ...secondOut, activityKind: 'travel', activity: travel('passenger') },
      ],
    };
    const proposal = mergeCorrectionProposal(
      'edit',
      mixed,
      proposed(['clock_in', realStart], ['clock_out', realEnd]),
    );
    expect(proposal?.facts).toHaveLength(4);
    expect(proposal?.facts.map((fact) => fact.activity)).toEqual(mixed.facts.map((fact) => fact.activity));
  });

  test('a new end on a daytime switch keeps the later piece (07:00-12:00 and 12:00-16:00 Berlin)', () => {
    const [firstIn, firstOut, secondIn, secondOut] = before.facts;
    if (!firstIn || !firstOut || !secondIn || !secondOut) throw new Error('Missing source fact fixture.');
    const daytime: TimeCorrectionSnapshot = {
      schemaVersion: 1,
      facts: [
        { ...firstIn, timestamp: '2026-09-07T05:00:00.000Z' },
        { ...firstOut, timestamp: '2026-09-07T10:00:00.000Z' },
        { ...secondIn, timestamp: '2026-09-07T10:00:00.000Z' },
        { ...secondOut, timestamp: '2026-09-07T14:00:00.000Z' },
      ],
    };
    const proposal = mergeCorrectionProposal(
      'edit',
      daytime,
      proposed(['clock_out', '2026-09-07T09:00:00.000Z']),
    );
    expect(proposal?.facts.map((fact) => [fact.entryType, fact.timestamp])).toEqual([
      ['clock_in', '2026-09-07T05:00:00.000Z'],
      ['clock_out', '2026-09-07T09:00:00.000Z'],
      ['clock_in', '2026-09-07T10:00:00.000Z'],
      ['clock_out', '2026-09-07T14:00:00.000Z'],
    ]);
  });

  test('a new end keeps the later pieces when a daytime join sits before a midnight split', () => {
    const [firstIn, firstOut, secondIn, secondOut, thirdIn, thirdOut] = before.facts;
    if (!firstIn || !firstOut || !secondIn || !secondOut || !thirdIn || !thirdOut)
      throw new Error('Missing source fact fixture.');
    // 07:00-12:00, 12:00-24:00 and 00:00-16:00 Berlin: one daytime join, then midnight.
    const mixed: TimeCorrectionSnapshot = {
      schemaVersion: 1,
      facts: [
        { ...firstIn, timestamp: '2026-09-07T05:00:00.000Z' },
        { ...firstOut, timestamp: '2026-09-07T10:00:00.000Z' },
        { ...secondIn, timestamp: '2026-09-07T10:00:00.000Z' },
        { ...secondOut, timestamp: '2026-09-07T22:00:00.000Z' },
        { ...thirdIn, timestamp: '2026-09-07T22:00:00.000Z' },
        { ...thirdOut, timestamp: '2026-09-08T14:00:00.000Z' },
      ],
    };
    const proposal = mergeCorrectionProposal(
      'edit',
      mixed,
      proposed(['clock_out', '2026-09-07T09:00:00.000Z']),
    );
    expect(proposal?.facts.map((fact) => fact.timestamp)).toEqual([
      '2026-09-07T05:00:00.000Z',
      '2026-09-07T09:00:00.000Z',
      '2026-09-07T10:00:00.000Z',
      '2026-09-07T22:00:00.000Z',
      '2026-09-07T22:00:00.000Z',
      '2026-09-08T14:00:00.000Z',
    ]);
  });
});

describe('a new end of time over midnight', () => {
  // Berlin is UTC+2 here, so midnight is 22:00.
  const at = (time: string) => `2026-10-14T${time}:00.000Z`;
  const travel = createActivitySelection('travel');
  const fact = (
    factId: string,
    entryType: TimeCorrectionFact['entryType'],
    time: string,
    activity: TimeActivitySelection = createActivitySelection('work'),
  ): TimeCorrectionFact => ({
    ...template,
    factId,
    entryType,
    timestamp: at(time),
    activity,
    activityKind: activity.kind,
  });
  const endAt = (time: string, facts: TimeCorrectionFact[]) =>
    mergeCorrectionProposal('edit', { schemaVersion: 1, facts }, proposed(['clock_out', at(time)]))?.facts ??
    [];
  const pause = createActivitySelection('break');

  test('closes the activity that runs at the new end, not the last one of the night', () => {
    const night = [
      fact('in', 'clock_in', '18:00'),
      fact('pause', 'break_start', '19:00', pause),
      fact('drive', 'break_end', '19:30', travel),
      fact('close', 'clock_out', '22:00', travel),
      fact('open', 'clock_in', '22:00', travel),
      fact('out', 'clock_out', '23:00', travel),
    ];
    const closeOf = (time: string) => {
      const facts = endAt(time, night);
      return [facts.length, facts.at(-1)?.factId, facts.at(-1)?.activity];
    };
    expect(closeOf('18:30')).toEqual([2, 'out', createActivitySelection('work')]);
    expect(closeOf('19:15')).toEqual([3, 'out', pause]);
    expect(closeOf('21:00')).toEqual([4, 'out', travel]);
  });

  test('inside a gap closes nothing, so the day’s sequence refuses it', () => {
    const facts = endAt('19:15', [
      fact('in', 'clock_in', '18:00'),
      fact('gap', 'clock_out', '19:00'),
      fact('resume', 'clock_in', '19:30'),
      fact('close', 'clock_out', '22:00'),
      fact('open', 'clock_in', '22:00'),
      fact('out', 'clock_out', '23:00'),
    ]);
    const application = approve(before);
    expect(validateDayEntrySequence(facts.map((item) => correctionFactToEntry(item, application)))).toEqual({
      valid: false,
      failure: { error: 'sequence_clock_out_while_clocked_out', at: at('19:15') },
    });
  });

  test('keeps no time after it when a switch follows midnight', () => {
    // 20:00–24:00, 00:00–00:30 and, after a switch, 00:30–01:00 Berlin.
    const facts = endAt('21:00', [
      fact('in', 'clock_in', '18:00'),
      fact('close', 'clock_out', '22:00'),
      fact('open', 'clock_in', '22:00'),
      fact('switch', 'clock_out', '22:30'),
      fact('drive', 'clock_in', '22:30', travel),
      fact('out', 'clock_out', '23:00', travel),
    ]);
    expect(facts.map((item) => [item.entryType, item.timestamp])).toEqual([
      ['clock_in', at('18:00')],
      ['clock_out', at('21:00')],
    ]);
  });
});

describe('a new end of a shift that ended in a break', () => {
  // Berlin is UTC+2 here, so midnight is 22:00.
  const at = (time: string) => `2026-10-14T${time}:00.000Z`;
  const shift = (start: string, breakStart: string, end: string) => {
    const { work, pause } = shiftEndedInBreak(
      Date.parse(at(start)),
      Date.parse(at(breakStart)),
      Date.parse(at(end)),
    );
    return { work: work.facts, pause: pause.facts };
  };
  // 08:00–12:00 work and 12:00–12:30 break; 20:00–23:30 work and 23:30–00:30 break (Berlin).
  const shifts = { day: shift('06:00', '10:00', '10:30'), night: shift('18:00', '21:30', '22:30') };
  type EndType = 'clock_out' | 'break_end';

  /** The shift with its end corrected, on the live-captured break or on an approved correction. */
  const endedAt = (
    { work, pause }: { work: TimeCorrectionFact[]; pause: TimeCorrectionFact[] },
    source: 'live' | 'approved',
    entryType: EndType,
    time: string,
  ): TimeCorrectionFact[] => {
    const change: TimeCorrectionSnapshot = {
      schemaVersion: 1,
      facts: [{ ...template, entryType, timestamp: at(time) }],
    };
    if (source === 'live') {
      const merged = mergeCorrectionProposal('edit', { schemaVersion: 1, facts: pause }, change);
      if (!merged) throw new Error('Expected an editable source.');
      return splitCorrectionFactsAtMidnight([...work, ...merged.facts]);
    }
    const facts = [...work, ...pause];
    const result = mergeApplicationCorrection({
      kind: 'edit',
      before: { schemaVersion: 1, facts },
      proposed: change,
      factId: facts.findLast((fact) => fact.entryType === entryType)?.factId,
      newFactIdPrefix: 'new',
    });
    if (!result.success) throw new Error(result.error);
    return result.snapshot.facts;
  };
  const both = (work: number, rest: number) => ({ weeklyView: { work, rest }, timeAccount: { work, rest } });

  test('counts its recorded minutes the same in both views', () => {
    expect(readerMinutes([...shifts.day.work, ...shifts.day.pause])).toEqual(both(240, 30));
    expect(readerMinutes([...shifts.night.work, ...shifts.night.pause])).toEqual(both(210, 60));
  });

  const sources = ['live', 'approved'] as const;
  const endTypes: EndType[] = ['clock_out', 'break_end'];
  for (const source of sources) {
    for (const entryType of endTypes) {
      test(`by day moves the break with it (${source}, ${entryType})`, () => {
        // To 13:00 and to 12:15.
        expect(readerMinutes(endedAt(shifts.day, source, entryType, '11:00'))).toEqual(both(240, 60));
        expect(readerMinutes(endedAt(shifts.day, source, entryType, '10:15'))).toEqual(both(240, 15));
      });

      test(`by night moves the break with it (${source}, ${entryType})`, () => {
        // To 01:00 and to 00:15.
        expect(readerMinutes(endedAt(shifts.night, source, entryType, '23:00'))).toEqual(both(210, 90));
        expect(readerMinutes(endedAt(shifts.night, source, entryType, '22:15'))).toEqual(both(210, 45));
      });
    }
  }

  test('on the evening before leaves nothing after midnight', () => {
    for (const entryType of endTypes) {
      const facts = endedAt(shifts.night, 'live', entryType, '21:45');
      expect(readerMinutes(facts)).toEqual(both(210, 15));
      expect(facts.at(-1)?.timestamp).toBe(at('21:45'));
    }
  });
});
