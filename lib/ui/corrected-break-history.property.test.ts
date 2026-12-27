import { expect, test } from 'bun:test';
import fc from 'fast-check';
import {
  buildTimeCorrectionProposedFacts,
  initialCorrectionTimes,
} from '@/components/zeiterfassung/time-correction-dialog-facts';
import { correctedShift, correctedShiftArbitrary } from '@/lib/testing/fixtures/corrected-break-shifts';
import {
  appliedFact,
  appliedFacts,
  approved,
  boundary,
  candidateFor,
  effectiveEntries,
  liveShift,
  refusalOf,
  type RecordedTime,
} from '@/lib/testing/fixtures/recorded-days';
import { MINUTE_MS } from '@/lib/testing/time-correction-arbitraries';
import { entryCorrectionTarget } from '@/lib/time-corrections/entry-source';
import { atMidnight } from '@/lib/time-corrections/shift-end';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { formatBerlinLocalDate, formatBerlinLocalDateTime } from '@werkflow/domain/berlin';

// docs/features/time-tracking.md, "Corrections": beside a break that a correction made work, the history
// offers each start and end it shows. Every change here is the one that its dialog sends.

/** What the dialog sends for a new wall time of a shown start or end, and the time once it is approved. */
function moved(time: RecordedTime, entry: TimeEntry, startAt: string) {
  const target = entryCorrectionTarget(entry);
  if (!target) throw new Error('The history offers no correction.');
  const application = time.applications.find(({ applicationId }) => applicationId === target.id);
  const place = application
    ? appliedFacts(time, application).findIndex(({ factId }) => factId === target.factId)
    : '';
  const proposed = buildTimeCorrectionProposedFacts({
    kind: 'edit',
    entry,
    baseEmployeeRecordId: 'person-record',
    jobId: entry.jobId ?? 'none',
    activityKind: entry.activityKind ?? 'work',
    ...initialCorrectionTimes(entry.timestamp),
    startAt,
  }).map((fact) => ({ ...fact, userId: 'person', isManual: false }));
  const candidate = candidateFor(time, {
    kind: 'edit',
    source: application ? appliedFact(target.id, place) : target.id,
    ...(target.originalTimestamp ? { originalTimestamp: target.originalTimestamp } : {}),
    proposed,
  });
  const isAccepted = candidate !== null && refusalOf(time, candidate) === null;
  return {
    to: Date.parse(proposed[0]?.timestamp ?? ''),
    boundaries: isAccepted ? boundariesOf(approved(time, candidate)) : null,
  };
}

/** Each instant at which the history shows a start or an end. */
const boundariesOf = (time: RecordedTime): number[] => [
  ...new Set(effectiveEntries(time).map(({ timestamp }) => Date.parse(timestamp))),
];

test('a new time of a start or end beside such a break moves that one, up to the next on each side', () => {
  fc.assert(
    fc.property(
      correctedShiftArbitrary,
      fc.nat(),
      fc.integer({ min: -90, max: 90 }),
      (shift, place, minutes) => {
        const { time } = correctedShift(shift);
        const beside = effectiveEntries(time).filter((entry) => entry.recorded && !atMidnight(entry));
        const entry = beside[place % beside.length];
        // An older clock-in and break start in one minute are two entries, each corrected on its own.
        fc.pre(entry !== undefined && shift.capture !== 'older');
        const from = Date.parse(entry.timestamp);
        const { to, boundaries } = moved(
          time,
          entry,
          formatBerlinLocalDateTime(new Date(from + minutes * MINUTE_MS)),
        );
        const before = boundariesOf(time);
        const previous = before.findLast((instant) => instant < from) ?? 0;
        const next = before.find((instant) => instant > from) ?? time.now;
        const isOnItsDay = formatBerlinLocalDate(new Date(to)) === formatBerlinLocalDate(new Date(from));
        if (previous < to && to < next && isOnItsDay) expect(boundaries).not.toBeNull();
        const after = new Set(before.map((instant) => (instant === from ? to : instant)));
        if (boundaries) expect(boundaries).toEqual([...after]);
      },
    ),
  );
});

/** A shift that began with a break of an hour, which is work now, then two hours of work. */
function openedByBreak(start: string, later: { isRunning?: boolean } = {}) {
  const from = Date.parse(start);
  const [until, end] = [from + 60 * MINUTE_MS, from + 180 * MINUTE_MS];
  const recorded = liveShift(
    'shift',
    from,
    [
      { kind: 'break', until },
      { kind: 'work', until: later.isRunning ? null : end },
    ],
    end,
  );
  const proposed = [boundary('break_start', from, { activityKind: 'work' })];
  const candidate = candidateFor(recorded, { kind: 'reclassify', source: 'shift-0', proposed });
  if (!candidate) throw new Error('The first correction was refused.');
  return approved(recorded, candidate);
}

// Berlin is two hours ahead of UTC on these days.
test.each([
  ['later', '2026-09-08T06:00:00Z', '2026-09-08T08:15', ['08:15', '09:00', '11:00']],
  ['earlier', '2026-09-08T06:00:00Z', '2026-09-08T07:45', ['07:45', '09:00', '11:00']],
  ['to midnight', '2026-09-08T00:30:00Z', '2026-09-08T00:00', ['00:00', '03:30', '05:30']],
  ['from midnight', '2026-09-07T22:00:00Z', '2026-09-08T00:15', ['00:15', '01:00', '03:00']],
])('the start of a shift that began with such a break moves %s', (_name, start, startAt, expected) => {
  for (const isRunning of [false, true]) {
    const time = openedByBreak(start, { isRunning });
    const [entry] = effectiveEntries(time);
    if (!entry) throw new Error('The history shows no start.');
    const { boundaries } = moved(time, entry, startAt);
    expect(boundaries?.map((at) => formatBerlinLocalDateTime(new Date(at)).slice(11))).toEqual(
      isRunning ? expected.slice(0, 2) : expected,
    );
  }
});
