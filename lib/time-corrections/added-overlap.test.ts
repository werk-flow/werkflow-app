import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import { correctionFact, recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import type { TimeEntry, TimeEntryType } from '@/lib/time-tracking/types';
import { addsWorkOnStampedTime } from './added-overlap';
import type { TimeCorrectionApplicationProjection } from './types';

// Which entries are one block, and which corrections count in it (docs/features/time-tracking.md,
// "Calendar edits"). added-overlap-scenarios.property.test.ts draws such days at random.

/** A Berlin time of 16 July 2026; `24:15` lies on the next day. */
const instant = (time: string) => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return Date.parse('2026-07-15T22:00:00.000Z') + (hours * 60 + minutes) * 60_000;
};
const WINDOW = { fromMs: instant('00:00'), toMs: instant('24:00') - 1 };

type Times = Partial<Record<TimeEntryType, string>>;
const TYPES = ['clock_in', 'break_start', 'break_end', 'clock_out'] as const;
const marksOf = (times: Times) =>
  TYPES.flatMap((entryType) => {
    const time = times[entryType];
    return time ? [{ entryType, at: instant(time) }] : [];
  });
const block = (name: string, times: Times): TimeEntry[] =>
  marksOf(times).map(({ entryType, at }) => recordedEntry(`${name}-${entryType}`, entryType, at));

/** An approved correction that puts the entries at the given times; without entries it adds the times. */
const correction = (
  entries: readonly TimeEntry[],
  times: Times,
  id = 'correction',
): TimeCorrectionApplicationProjection => ({
  applicationId: id,
  requestId: id,
  appliedAt: '2026-07-18T10:00:00Z',
  appliedBy: 'reviewer',
  sourceFingerprint: '',
  sources: entries.map(({ id }) => ({ kind: 'legacy_entry', id, version: 'v1' })),
  snapshot: {
    schemaVersion: 1,
    facts: marksOf(times).map(({ entryType, at }) => correctionFact(`${id}-${entryType}`, entryType, at)),
  },
});

const addsWork = (
  now: number,
  others: readonly TimeEntry[],
  before: readonly TimeEntry[],
  after: readonly TimeEntry[],
  applications: TimeCorrectionApplicationProjection[] = [],
) =>
  addsWorkOnStampedTime({
    userId: 'person',
    organizationId: 'org',
    window: WINDOW,
    before: [...others, ...before],
    after: [...others, ...after],
    stamped: [],
    applications,
    now,
  });

describe('One recorded block beside another', () => {
  afterEach(() => {
    setSystemTime();
  });

  test("a block inside another block's corrected break stays a block of its own", () => {
    const now = instant('48:00');
    setSystemTime(now);
    // Recorded in the afternoon, corrected as a whole to the morning.
    const other = block('other', {
      clock_in: '14:00',
      break_start: '16:00',
      break_end: '17:00',
      clock_out: '18:00',
    });
    const corrected = correction(other, {
      clock_in: '08:00',
      break_start: '10:00',
      break_end: '11:00',
      clock_out: '12:00',
    });
    const inside = (from: string) => block('edited', { clock_in: from, clock_out: '10:45' });
    expect(addsWork(now, other, inside('10:15'), inside('09:30'), [corrected])).toBe(true);
    expect(addsWork(now, other, inside('10:15'), inside('10:00'), [corrected])).toBe(false);
  });

  test("today's work that stopped after a break still runs when a later block follows it", () => {
    const now = instant('17:00');
    setSystemTime(now);
    const others = [
      ...block('running', { clock_in: '05:00', break_start: '10:00', break_end: '10:30' }),
      ...block('later', { clock_in: '11:00', clock_out: '14:00' }),
    ];
    const edited = (from: string, to: string) => block('edited', { clock_in: from, clock_out: to });
    expect(addsWork(now, others, edited('03:00', '04:00'), edited('15:00', '16:00'))).toBe(true);
    expect(addsWork(now, others, edited('03:00', '04:00'), edited('10:00', '10:30'))).toBe(false);
  });

  test('a block keeps its times when an older correction put the end of the one before into it', () => {
    const now = instant('72:00');
    setSystemTime(now);
    const earlier = block('earlier', { clock_in: '08:00', clock_out: '11:00' });
    const corrected = correction(earlier.slice(1), { clock_out: '14:00' });
    const later = { clock_in: '12:00', clock_out: '16:00' };
    const withBreak = block('edited', { ...later, break_start: '13:00', break_end: '13:30' });
    // The earlier work covers the break of the later block, which therefore cannot become work.
    expect(addsWork(now, earlier, withBreak, block('edited', later), [corrected])).toBe(true);
  });

  test('a deleted entry that lies inside another block never joins it to the edited one', () => {
    const now = instant('72:00');
    setSystemTime(now);
    const other = block('other', { clock_in: '09:00', clock_out: '11:00' });
    const stray = block('stray', { clock_out: '10:00' });
    const edited = (from: string, to: string) => block('edited', { clock_in: from, clock_out: to });
    const deleted = correction(stray, {});
    const others = [...other, ...stray];
    expect(addsWork(now, others, edited('13:00', '14:00'), edited('09:30', '10:30'), [deleted])).toBe(true);
  });

  test('a block keeps its break when added work lies in it, where moved work was recorded', () => {
    const now = instant('72:00');
    setSystemTime(now);
    const other = block('other', {
      clock_in: '08:00',
      break_start: '09:00',
      break_end: '11:00',
      clock_out: '12:00',
    });
    const moved = block('moved', { clock_in: '10:30', clock_out: '10:45' });
    const corrections = [
      correction(moved, { clock_in: '14:00', clock_out: '15:00' }, 'moved'),
      correction([], { clock_in: '09:30', clock_out: '10:00' }, 'added'),
    ];
    const edited = (from: string, to: string) => block('edited', { clock_in: from, clock_out: to });
    const others = [...other, ...moved];
    expect(addsWork(now, others, edited('17:00', '18:00'), edited('11:15', '11:45'), corrections)).toBe(true);
    expect(addsWork(now, others, edited('17:00', '18:00'), edited('10:15', '10:45'), corrections)).toBe(
      false,
    );
  });

  test('a correction that reaches two recorded blocks counts once', () => {
    const now = instant('72:00');
    setSystemTime(now);
    // The end was recorded after midnight and corrected to midnight, so the day holds only its start.
    const recorded = block('edited', {
      clock_in: '15:00',
      break_start: '15:30',
      break_end: '16:00',
      clock_out: '24:15',
    });
    const [start, end] = [recorded[0], recorded.at(-1)];
    if (!start || !end) throw new Error('the block has a start and an end');
    const corrected = correction([start, end], { clock_in: '15:00', clock_out: '24:00' });
    // Without its break the block covers more, and no other work is there.
    expect(addsWork(now, [], recorded, [start, end], [corrected])).toBe(false);
  });
});
