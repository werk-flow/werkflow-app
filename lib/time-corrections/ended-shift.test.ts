import { describe, expect, test } from 'bun:test';
import {
  appliedFact,
  approved,
  boundary,
  candidateFor,
  liveShift,
  olderShift,
  refusalOf,
  storedSplit,
  together,
  type Piece,
  type RecordedTime,
} from '@/lib/testing/fixtures/recorded-days';
import { proposeCalendarCorrection } from './calendar-proposal';
import { splitCorrectionFactsAtMidnight } from './timeline-validation';
import type { TimeCorrectionApplicationProjection, TimeCorrectionFact } from './types';

// werk-flow/werkflow-planning#1170: a correction never leaves a shift without its end that had one.

/** A Berlin wall time of 3 November 2025, or of the day `day` after it. */
const at = (wallTime: string, day = 0): number => Date.parse(`2025-11-0${3 + day}T${wallTime}:00+01:00`);
const work = (until: number | null): Piece => ({ kind: 'work', until });
const pause = (until: number | null): Piece => ({ kind: 'break', until });
const colleague = { userId: 'colleague', employeeRecordId: 'colleague-record' };

const endedInWork = liveShift('shift', at('08:00'), [
  work(at('12:00')),
  pause(at('12:30')),
  work(at('16:00')),
]);
const endedInBreak = liveShift('shift', at('08:00'), [work(at('12:00')), pause(at('12:30'))]);
const running = liveShift(
  'running',
  at('14:00'),
  [work(at('15:00')), pause(at('15:30')), work(null)],
  at('17:00'),
);
const runningSincePlain = liveShift('running', at('14:00'), [work(null)], at('17:00'));
const runningOnBreak = liveShift('running', at('13:00'), [work(at('14:00')), pause(null)], at('17:00'));
/** An approved correction with its facts named `<id>#0`, `<id>#1` and on. */
const applied = (
  applicationId: string,
  facts: readonly TimeCorrectionFact[],
  sources: TimeCorrectionApplicationProjection['sources'] = [],
): TimeCorrectionApplicationProjection => ({
  applicationId,
  requestId: applicationId,
  appliedAt: '2025-11-04T00:00:00.000Z',
  appliedBy: 'office',
  sourceFingerprint: 'version',
  sources,
  snapshot: {
    schemaVersion: 1,
    facts: facts.map((fact, index) => ({ ...fact, factId: `${applicationId}#${index}` })),
  },
});
/** A day that already lost its end: the state a deletion of the final break left behind. */
const leftOpen: RecordedTime = {
  ...endedInBreak,
  applications: [applied('earlier', [], [{ kind: 'canonical_segment', id: 'shift-1', version: 'version' }])],
};

type Correction = Parameters<typeof candidateFor>[1];
const remove = (source: string): Correction => ({ kind: 'delete', source });
const edit = (source: string, ...proposed: NonNullable<Correction['proposed']>): Correction => ({
  kind: 'edit',
  source,
  proposed,
});

/** The timeline check of a split request filed before the submission kept its start and end. */
function storedVerdict(time: RecordedTime, source: string, proposed: TimeCorrectionFact[]) {
  const candidate = storedSplit(time, source, proposed);
  if (!candidate) throw new Error('The split is stored.');
  return refusalOf(time, candidate);
}

function verdict(time: RecordedTime, ...corrections: readonly Correction[]) {
  const filed = corrections.map((correction) => {
    const candidate = candidateFor(time, correction);
    if (!candidate) throw new Error('The submission refuses this correction before the timeline check.');
    return candidate;
  });
  return refusalOf(time, ...filed);
}

describe('A shift that had ended keeps an end', () => {
  const lost: Record<string, () => ReturnType<typeof verdict>> = {
    'the first work before a break is deleted': () => verdict(endedInWork, remove('shift-0')),
    'the break between two works is deleted': () => verdict(endedInWork, remove('shift-1')),
    'the last work that runs past midnight is deleted': () =>
      verdict(
        liveShift('night', at('20:00'), [work(at('22:00')), pause(at('22:30')), work(at('06:00', 1))]),
        remove('night-2'),
      ),
    'a final break over midnight is deleted': () =>
      verdict(liveShift('night', at('20:00'), [work(at('23:30')), pause(at('00:30', 1))]), remove('night-1')),
    'the clock-out of older time is deleted': () =>
      verdict(olderShift('older', at('08:00'), [work(at('12:00'))]), remove('older/1')),
    'the clock-out goes and a later shift of the day would continue the break': () =>
      verdict(
        together(
          olderShift('older', at('08:00'), [work(at('12:00')), pause(at('12:30'))]),
          olderShift('later', at('14:00'), [work(at('16:00'))]),
        ),
        remove('older/3'),
      ),
    'the clock-out goes and time added in the same batch would continue the break': () =>
      verdict(olderShift('older', at('08:00'), [work(at('12:00')), pause(at('12:30'))]), remove('older/3'), {
        kind: 'add',
        source: null,
        proposed: [boundary('clock_in', at('14:00')), boundary('clock_out', at('16:00'))],
      }),
    'a split of the final break takes the end of the work before it': () =>
      storedVerdict(
        liveShift('shift', at('08:00'), [
          work(at('12:00')),
          pause(at('12:30')),
          work(at('15:00')),
          pause(at('15:30')),
        ]),
        'shift-3',
        [
          boundary('clock_in', at('15:00')),
          boundary('clock_out', at('15:15')),
          boundary('clock_in', at('15:15')),
          boundary('clock_out', at('15:30')),
        ].map((fact) => ({ ...fact, activityKind: 'break' as const })),
      ),
    'the last work moves to a colleague': () =>
      verdict(endedInWork, {
        kind: 'reassign',
        source: 'shift-2',
        proposed: [boundary('clock_out', at('16:00'), colleague)],
      }),
    'a split leaves the second piece open': () =>
      storedVerdict(
        liveShift('shift', at('08:00'), [work(at('12:00'))]),
        'shift-0',
        [
          boundary('clock_in', at('08:00')),
          boundary('clock_out', at('10:00')),
          boundary('clock_in', at('10:00')),
          boundary('break_start', at('12:00')),
        ].map((fact) => ({ ...fact, activityKind: 'work' as const })),
      ),
    'a split of a running activity over midnight leaves the first day open': () =>
      storedVerdict(
        liveShift('night', at('20:00'), [work(null)], at('02:00', 1)),
        'night-0',
        [
          boundary('clock_in', at('20:00')),
          boundary('break_start', at('22:00')),
          boundary('break_end', at('23:00')),
          boundary('clock_in', at('00:00', 1)),
        ].map((fact) => ({ ...fact, activityKind: 'work' as const })),
      ),
    'a batch swaps its end with the start of another shift of the same correction': () =>
      verdict(
        {
          ...together(),
          applications: [
            applied('starts', [
              boundary('clock_in', at('08:00')),
              boundary('break_start', at('10:00')),
              boundary('break_end', at('10:30')),
              boundary('clock_in', at('14:00')),
            ]),
            applied('end', [boundary('clock_out', at('12:00'))]),
          ],
        },
        edit('starts#3', boundary('clock_in', at('13:00'))),
        edit('end#0', boundary('clock_out', at('13:30'))),
      ),
    'a batch deletes an earlier shift of the same correction and moves its end': () =>
      verdict(
        {
          ...together(),
          applications: [
            applied('starts', [
              boundary('clock_in', at('06:00')),
              boundary('clock_out', at('07:00')),
              boundary('clock_in', at('08:00')),
              boundary('break_start', at('10:00')),
              boundary('break_end', at('10:30')),
              boundary('clock_in', at('14:00')),
            ]),
            applied('end', [boundary('clock_out', at('12:00'))]),
          ],
        },
        remove('starts#0'),
        edit('end#0', boundary('clock_out', at('15:00'))),
      ),
    'a split moves it to another day and leaves it open there': () =>
      storedVerdict(
        liveShift('shift', at('08:00', 1), [work(at('12:00', 1))]),
        'shift-0',
        [
          boundary('clock_in', at('08:00')),
          boundary('clock_out', at('10:00')),
          boundary('clock_in', at('10:00')),
          boundary('break_start', at('12:00')),
        ].map((fact) => ({ ...fact, activityKind: 'work' as const })),
      ),
    'a break end of an ended shift closes the break of a running one': () =>
      verdict(
        together(
          olderShift('older', at('08:00'), [work(at('11:30')), pause(at('11:45')), work(at('12:00'))]),
          runningOnBreak,
        ),
        edit('older/2', boundary('break_end', at('14:30'))),
      ),
    'a split leaves two shifts open where one ran': () =>
      storedVerdict(
        runningSincePlain,
        'running-0',
        [
          boundary('clock_in', at('14:00')),
          boundary('break_start', at('15:00')),
          boundary('break_end', at('15:30')),
          boundary('clock_in', at('16:00')),
        ].map((fact) => ({ ...fact, activityKind: 'work' as const })),
      ),
  };
  for (const [what, refusal] of Object.entries(lost)) {
    test(`is refused when ${what}`, () => {
      expect(refusal()).toBe('correction_timeline_conflict');
    });
  }
});

// werk-flow/werkflow-planning#1178: the clock runs on, whatever a correction says.
describe('An activity that still runs is left running', () => {
  const stopped: Record<string, () => ReturnType<typeof verdict>> = {
    'the last part of a running shift is deleted': () => verdict(running, remove('running-2')),
    'the running shift goes in the same batch': () =>
      verdict(together(endedInBreak, runningSincePlain), remove('shift-1'), remove('running-0')),
    'the running part after a break goes and leaves the day before open': () =>
      verdict(
        liveShift('night', at('20:00'), [work(at('22:00')), pause(at('22:30')), work(null)], at('02:00', 1)),
        remove('night-2'),
      ),
    'a running shift moves to a colleague': () =>
      verdict(runningSincePlain, {
        kind: 'reassign',
        source: 'running-0',
        proposed: [boundary('clock_in', at('14:00'), colleague)],
      }),
    'it gets an end': () =>
      storedVerdict(
        runningSincePlain,
        'running-0',
        [
          boundary('clock_in', at('14:00')),
          boundary('clock_out', at('15:00')),
          boundary('clock_in', at('15:00')),
          boundary('clock_out', at('16:00')),
        ].map((fact) => ({ ...fact, activityKind: 'work' as const })),
      ),
    'a running break is deleted': () => verdict(runningOnBreak, remove('running-1')),
    'a split of a running activity over midnight leaves only the first day, and open': () =>
      storedVerdict(
        liveShift('night', at('20:00'), [work(null)], at('02:00', 1)),
        'night-0',
        [
          boundary('clock_in', at('20:05')),
          boundary('break_start', at('22:00')),
          boundary('break_end', at('23:00')),
          boundary('break_start', at('23:30')),
        ].map((fact) => ({ ...fact, activityKind: 'work' as const })),
      ),
    'a split of a running activity over midnight starts its second piece the evening before': () =>
      storedVerdict(
        liveShift('night', at('20:00'), [work(null)], at('02:00', 1)),
        'night-0',
        [
          boundary('clock_in', at('20:05')),
          boundary('clock_out', at('22:00')),
          boundary('clock_in', at('22:30')),
          boundary('break_start', at('23:30')),
        ].map((fact) => ({ ...fact, activityKind: 'work' as const })),
      ),
  };
  for (const [what, refusal] of Object.entries(stopped)) {
    test(`is refused when ${what}`, () => {
      expect(refusal()).toBe('correction_ends_running_time');
    });
  }

  test('when a stored split leaves its second piece running', () => {
    expect(
      storedVerdict(
        runningSincePlain,
        'running-0',
        [
          boundary('clock_in', at('14:00')),
          boundary('clock_out', at('15:00')),
          boundary('clock_in', at('15:15')),
        ].map((fact) => ({ ...fact, activityKind: 'work' as const })),
      ),
    ).toBeNull();
  });
});

test('a new split that leaves its last piece open is refused before the timeline check', () => {
  const pieces = (end: 'break_start' | 'clock_out') =>
    [
      boundary('clock_in', at('08:00')),
      boundary('clock_out', at('10:00')),
      boundary('clock_in', at('10:00')),
      boundary(end, at('12:00')),
    ].map((fact) => ({ ...fact, activityKind: 'work' as const }));
  const file = (end: 'break_start' | 'clock_out') =>
    candidateFor(liveShift('shift', at('08:00'), [work(at('12:00'))]), {
      kind: 'split',
      source: 'shift-0',
      proposed: pieces(end),
    });
  expect(file('clock_out')).not.toBeNull();
  expect(file('break_start')).toBeNull();
});

describe('Any other correction stays accepted', () => {
  const kept: Record<string, () => ReturnType<typeof verdict>> = {
    'a whole shift is deleted': () =>
      verdict(liveShift('shift', at('08:00'), [work(at('12:00'))]), remove('shift-0')),
    'the last work is deleted': () => verdict(endedInWork, remove('shift-2')),
    'the final break is deleted': () => verdict(endedInBreak, remove('shift-1')),
    // The evening keeps its recorded end at 00:00, so the work after it goes alone.
    'the work after a break that ended at midnight is deleted': () =>
      verdict(
        liveShift('night', at('20:00'), [work(at('23:30')), pause(at('00:00', 1)), work(at('02:00', 1))]),
        remove('night-2'),
      ),
    'what stays of a shift is deleted after its last part': () => {
      const shorter = candidateFor(endedInWork, remove('shift-2'));
      if (!shorter) throw new Error('The last part can go.');
      return verdict(
        approved(endedInWork, shorter),
        remove(appliedFact(shorter.application.applicationId, 0)),
      );
    },
    'the end moves': () => verdict(endedInWork, edit('shift-2', boundary('clock_out', at('15:00')))),
    'the start of a running shift moves': () =>
      verdict(runningSincePlain, edit('running-0', boundary('clock_in', at('13:00')))),
    'a batch lets the running shift, which gets its own end, take over an ended one': () =>
      verdict(
        together(
          olderShift('older', at('08:00'), [work(at('10:00')), pause(at('10:30')), work(at('12:00'))]),
          runningSincePlain,
        ),
        remove('older/0'),
        remove('older/3'),
        edit('running-0', boundary('clock_in', at('08:00'))),
      ),
    'an ended shift changes beside a running one': () =>
      verdict(together(endedInBreak, runningSincePlain), edit('shift-0', boundary('clock_in', at('07:00')))),
    'a start alone is added after an ended shift': () =>
      verdict(endedInWork, {
        kind: 'missed_clock',
        source: null,
        proposed: [boundary('clock_in', at('18:00'))],
      }),
  };
  for (const [what, refusal] of Object.entries(kept)) {
    test(`when ${what}`, () => {
      expect(refusal()).toBeNull();
    });
  }

  test('when it repairs a day that had already lost its end', () => {
    const end: Correction = {
      kind: 'missed_clock',
      source: null,
      proposed: [boundary('clock_out', at('12:00'))],
    };
    expect(verdict(leftOpen, end)).toBeNull();
    expect(verdict(leftOpen, edit('shift-0', boundary('clock_in', at('09:00'))))).toBeNull();
    expect(verdict(leftOpen, remove('shift-0'))).toBeNull();
  });
});

test('A clock-in that resumed at a break end does not move alone: the work after the break would lose its end', () => {
  const refusal = verdict(
    {
      ...olderShift('older', at('08:00'), [work(at('12:00')), pause(at('12:30')), work(at('16:00'))]),
      entries: [
        ...olderShift('older', at('08:00'), [work(at('12:00')), pause(at('12:30')), work(at('16:00'))])
          .entries,
        ...olderShift('resumed', at('12:30'), [work(at('16:00'))]).entries.slice(0, 1),
      ],
    },
    edit('resumed/0', boundary('clock_in', at('12:35'))),
  );
  expect(refusal).toBe('correction_timeline_conflict');
});

describe('Added time that takes up work at its own break end', () => {
  const of = (id: string) => [{ kind: 'correction_application' as const, id, version: 'version' }];
  const start = [
    boundary('clock_in', at('08:00')),
    boundary('break_start', at('10:00')),
    boundary('break_end', at('10:30')),
  ];
  const block = [...start, boundary('clock_in', at('10:30')), boundary('clock_out', at('14:00'))];
  const once: RecordedTime = { ...together(), applications: [applied('block', block)] };
  const twice: RecordedTime = {
    ...once,
    applications: [...once.applications, applied('again', block, of('block'))],
  };

  test.each([
    ['added', once, 'block'],
    ['added and corrected', twice, 'again'],
  ])('is one shift when %s: it keeps its end, and is deleted only whole', (_name, time, source) => {
    const replacedBy = (facts: TimeCorrectionFact[]) =>
      refusalOf(time, { before: block, application: applied('later', facts, of(source)) });
    expect(replacedBy(start)).toBe('correction_timeline_conflict');
    expect(replacedBy([...start, boundary('clock_out', at('14:00'))])).toBeNull();
    expect(replacedBy([])).toBeNull();
  });
});

test('a fact id the client chose as the midnight split would does not hide the entry', () => {
  const night = liveShift('night', at('20:00'), [work(null)], at('02:00', 1));
  const split = (...proposed: readonly TimeCorrectionFact[]) => {
    const candidate = storedSplit(
      night,
      'night-0',
      proposed.map((fact) => ({ ...fact, activityKind: 'work' as const })),
    );
    if (!candidate) throw new Error('The split is stored.');
    const facts = candidate.application.snapshot.facts.map((fact) => ({
      ...fact,
      factId: `${fact.factId}@${fact.timestamp}:${fact.entryType}`,
    }));
    return [0, 1, 2, 3].map((forged) =>
      refusalOf(night, {
        ...candidate,
        application: {
          ...candidate.application,
          snapshot: {
            schemaVersion: 1,
            facts: candidate.application.snapshot.facts.map((fact, index) =>
              index === forged ? (facts[index] ?? fact) : fact,
            ),
          },
        },
      }),
    );
  };
  expect(
    split(
      boundary('clock_in', at('20:05')),
      boundary('clock_out', at('22:00')),
      boundary('clock_in', at('22:30')),
      boundary('break_start', at('23:30')),
    ),
  ).toEqual(Array(4).fill('correction_ends_running_time'));
  expect(
    split(
      boundary('clock_in', at('20:00')),
      boundary('break_start', at('22:00')),
      boundary('break_end', at('23:00')),
      boundary('clock_in', at('00:00', 1)),
    ),
  ).toEqual(Array(4).fill('correction_timeline_conflict'));
});

describe('A calendar change of approved time that holds an ended and an open shift', () => {
  const source = { kind: 'correction_application' as const, id: 'block', version: 'version' };
  const both = [
    boundary('clock_in', at('08:00')),
    boundary('break_start', at('10:00')),
    boundary('break_end', at('10:30')),
    boundary('clock_in', at('14:00')),
    boundary('break_start', at('15:00')),
    boundary('break_end', at('15:30')),
  ];
  const recorded = (...block: readonly TimeCorrectionFact[]): RecordedTime => ({
    ...together(),
    applications: [applied('block', block), applied('end', [boundary('clock_out', at('12:00'))])],
  });
  /** The block with each of its times set anew, as the calendar proposes it. */
  const moved = (time: RecordedTime, instants: readonly number[]) => {
    const facts = time.applications[0]?.snapshot.facts ?? [];
    const proposal = proposeCalendarCorrection({
      contexts: [{ source, snapshot: { schemaVersion: 1, facts } }],
      boundaries: facts.map((fact, index) => ({
        source,
        entryType: fact.entryType,
        originalTimestamp: fact.timestamp,
        timestamp: new Date(instants[index] ?? 0).toISOString(),
        employeeRecordId: fact.employeeRecordId,
      })),
    });
    if (!proposal.success) throw new Error(proposal.error);
    return {
      before: proposal.before.facts,
      application: {
        ...applied('calendar', [], [source]),
        snapshot: {
          schemaVersion: 1 as const,
          facts: splitCorrectionFactsAtMidnight(proposal.snapshot.facts),
        },
      },
    };
  };
  /** The check of both shifts moved; a leading minus is a time of the day before. */
  const changedTo = (...times: readonly string[]) => {
    const instants = times.map((time) => (time.startsWith('-') ? at(time.slice(1), -1) : at(time)));
    return refusalOf(recorded(...both), moved(recorded(...both), instants));
  };

  test('is refused when the open shift moves ahead of the only clock-out', () => {
    expect(changedTo('08:00', '10:00', '10:30', '11:00', '11:15', '11:30')).toBe(
      'correction_timeline_conflict',
    );
    expect(changedTo('07:55', '10:00', '10:30', '11:00', '11:15', '11:30')).toBe(
      'correction_timeline_conflict',
    );
  });

  test('is refused when an entry takes the minute another one had', () => {
    expect(changedTo('05:00', '06:00', '06:30', '08:00', '09:00', '09:30')).toBe(
      'correction_timeline_conflict',
    );
    expect(changedTo('05:00', '06:00', '06:30', '08:01', '09:00', '09:30')).toBe(
      'correction_timeline_conflict',
    );
  });

  test('is refused when the ended shift moves to the day before', () => {
    expect(changedTo('-18:00', '-19:00', '-19:30', '11:00', '11:15', '11:30')).toBe(
      'correction_timeline_conflict',
    );
    // Over midnight, where the split adds an end and a start of its own.
    expect(changedTo('-23:00', '01:00', '01:30', '11:00', '11:15', '11:30')).toBe(
      'correction_timeline_conflict',
    );
  });

  test('is refused when the ended shift moves over midnight behind one that already does', () => {
    const night = [
      boundary('clock_in', at('20:00', -1)),
      boundary('clock_out', at('00:00')),
      boundary('clock_in', at('00:00')),
      boundary('clock_out', at('04:00')),
    ];
    const time: RecordedTime = {
      ...together(),
      // The end is an older clock-out, which may move to another day.
      entries: olderShift('end', at('08:00'), [work(at('12:00'))]).entries.slice(1),
      applications: [applied('block', [...night, ...both])],
    };
    const end = candidateFor(time, edit('end/1', boundary('clock_out', at('12:00', 1))));
    if (!end) throw new Error('The end moves.');
    const block = moved(time, [
      ...night.map(({ timestamp }) => Date.parse(timestamp)),
      at('23:00'),
      ...['01:00', '01:30', '11:00', '11:15', '11:30'].map((time) => at(time, 1)),
    ]);
    expect(refusalOf(time, block, end)).toBe('correction_timeline_conflict');
  });

  test('is refused when the ended shift crosses the midnight another one ended at', () => {
    const time = recorded(boundary('clock_in', at('20:00', -1)), boundary('clock_out', at('00:00')), ...both);
    const block = moved(time, [
      ...['18:00', '19:00', '23:00'].map((wallTime) => at(wallTime, -1)),
      ...['01:00', '01:30', '11:00', '11:15', '11:30'].map((wallTime) => at(wallTime)),
    ]);
    expect(refusalOf(time, block)).toBe('correction_timeline_conflict');
  });

  test('is refused when an edit keeps the facts an earlier midnight split added', () => {
    const night = splitCorrectionFactsAtMidnight([
      boundary('clock_in', at('20:00', -1)),
      boundary('clock_out', at('04:00')),
    ]);
    const stored = { schemaVersion: 1 as const, facts: [...night, ...both] };
    const time: RecordedTime = {
      ...together(),
      applications: [
        { ...applied('block', []), snapshot: stored },
        applied('end', [boundary('clock_out', at('12:00'))]),
      ],
    };
    const edited = stored.facts.with(night.length, boundary('clock_in', at('07:55')));
    const start = {
      before: stored.facts,
      application: {
        ...applied('start', [], [source]),
        snapshot: { schemaVersion: 1 as const, facts: edited },
      },
    };
    const end = candidateFor(time, edit('end#0', boundary('clock_out', at('15:45'))));
    if (!end) throw new Error('The end moves.');
    expect(refusalOf(time, start)).toBeNull();
    expect(refusalOf(time, start, end)).toBe('correction_timeline_conflict');
  });

  test('is refused when equal times change the order in which the entries count', () => {
    const time = recorded(
      boundary('clock_in', at('06:00')),
      boundary('break_start', at('06:30')),
      boundary('clock_out', at('07:00')),
      ...both,
    );
    time.applications.push(applied('resume', [boundary('break_end', at('06:45'))]));
    const block = moved(
      time,
      ['05:00', '06:05', '06:05', '06:05', '07:00', '07:30', '08:00', '09:00', '09:30'].map((wallTime) =>
        at(wallTime),
      ),
    );
    expect(refusalOf(time, block)).toBe('correction_timeline_conflict');
  });

  test('stays accepted when both shifts keep their state', () => {
    expect(changedTo('08:00', '10:00', '10:30', '14:05', '15:00', '15:30')).toBeNull();
    expect(changedTo('07:55', '10:05', '10:35', '14:05', '15:05', '15:35')).toBeNull();
  });
});
