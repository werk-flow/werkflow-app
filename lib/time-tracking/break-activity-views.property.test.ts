import { afterAll, afterEach, beforeAll, describe, expect, setSystemTime, test } from 'bun:test';
import fc from 'fast-check';
import type { ClockTimelineSegment, BreakPolicyValues } from '@werkflow/domain/clock-state';
import { addLocalDays, formatBerlinLocalDate, getLocalWeekday } from '@werkflow/domain/berlin';
import { berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';
import {
  activityMinutesArbitrary,
  breakActivity,
  breakActivityFactsArbitrary,
  closedBreakActivityFactsArbitrary,
} from '@/lib/testing/break-activity-arbitraries';
import { automaticBreakRuleArbitrary } from '@/lib/testing/break-rule-arbitraries';
import {
  approvedEntriesOf,
  readerMinutes,
  type CountedMinutes,
} from '@/lib/testing/fixtures/shift-ended-in-break';
import { MINUTE_MS, correctionFact } from '@/lib/testing/time-correction-arbitraries';
import { buildLegacyIntervals } from '@/lib/time-accounts/legacy-intervals';
import { summarizePendingCorrections } from '@/lib/time-corrections/provisional-summary';
import type { TimeCorrectionFact, TimeCorrectionSnapshot } from '@/lib/time-corrections/types';
import {
  calculateCalendarWorkBlocks,
  getCalendarBlockDisplaySegments,
  shownActivityKind,
} from './calendar-blocks';
import { clockDayTotals } from './clock-day-totals';
import { memberLiveDay, memberStatusOf } from './member-day';
import { getDefaultTimeTrackingSettings, type OrganizationTimeTrackingSettings } from './settings';
import { buildWeeklyTimeData } from './weekly';

// docs/features/time-tracking.md, "Time accounts": the calendar's blocks, the clock's day bar and
// „Vorgemerkte Zeit“ count the work and break the Zeitkonto counts, also where the fact that starts
// or continues time carries the activity "break" (docs/technical/testing.md, "Property tests").

/** The days drawn have ended by then. */
const AFTERWARDS = new Date('2026-01-15T12:00:00.000Z');
beforeAll(() => setSystemTime(AFTERWARDS));
afterAll(() => setSystemTime());
afterEach(() => setSystemTime(AFTERWARDS));

type Facts = readonly TimeCorrectionFact[];

const settingsOf = (rule: BreakPolicyValues): OrganizationTimeTrackingSettings => ({
  ...rule,
  organizationId: 'org',
  breakPolicyHistory: [],
  standbyRules: [],
});

const dayOf = (facts: Facts): string => formatBerlinLocalDate(facts[0]?.timestamp ?? '');

/** The day's segments in the calendar, under a break rule or as they were recorded. */
function calendarMinutes(facts: Facts, rule?: BreakPolicyValues): CountedMinutes {
  const segments = calculateCalendarWorkBlocks(approvedEntriesOf(facts)).flatMap((block) =>
    getCalendarBlockDisplaySegments(block, AFTERWARDS, rule && settingsOf(rule)),
  );
  return sumOf(
    segments.map(({ type, start, end }) => ({
      type,
      minutes: end === null ? Number.NaN : (Date.parse(end) - Date.parse(start)) / MINUTE_MS,
    })),
  );
}

/** The clock's day bar. */
const dayBar = (facts: Facts): ClockTimelineSegment[] =>
  clockDayTotals(approvedEntriesOf(facts), true).timelineSegments;

const sumOf = (segments: readonly ClockTimelineSegment[]): CountedMinutes => {
  const minutes = (type: ClockTimelineSegment['type']) =>
    segments.filter((segment) => segment.type === type).reduce((sum, segment) => sum + segment.minutes, 0);
  return { work: minutes('work'), rest: minutes('break') };
};

/** The minutes „Vorgemerkte Zeit“ counts for a pending correction that proposes these facts. */
function provisionalWork(facts: Facts): number {
  const snapshot = (...list: TimeCorrectionFact[]): TimeCorrectionSnapshot => ({
    schemaVersion: 1,
    facts: list,
  });
  return summarizePendingCorrections(
    [
      {
        kind: 'reclassify',
        revision: {
          revision: 1,
          reason: 'Pause',
          beforeSnapshot: snapshot(),
          proposedSnapshot: snapshot(...facts),
          createdBy: 'person',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      },
    ],
    'person',
  ).proposedMinutes;
}

const at = (minutes: number): number => berlinMidnightMs('2025-06-10') + minutes * MINUTE_MS;
type Row = [entryType: TimeCorrectionFact['entryType'], hour: number, onBreak?: 'onBreak'];
const factsOf = (rows: readonly Row[]): TimeCorrectionFact[] =>
  rows.map(([entryType, hour, onBreak], index) =>
    correctionFact(`fact-${index}`, entryType, at(hour * 60), onBreak ? breakActivity : {}),
  );

describe('Time changed to a break', () => {
  test.each<[name: string, rows: Row[], counted: CountedMinutes]>([
    [
      '08:00 to 10:00 as Pause',
      [
        ['clock_in', 8, 'onBreak'],
        ['clock_out', 10],
      ],
      { work: 0, rest: 120 },
    ],
    [
      'a day that starts at 00:00 in a break',
      [
        ['clock_in', 0, 'onBreak'],
        ['break_end', 1],
        ['clock_out', 5],
      ],
      { work: 240, rest: 60 },
    ],
    [
      'the work after a break, up to the next start',
      [
        ['clock_in', 8],
        ['break_start', 9],
        ['break_end', 10, 'onBreak'],
        ['clock_in', 12],
        ['clock_out', 14],
      ],
      { work: 180, rest: 180 },
    ],
    [
      'two breaks in a row at the end of a day',
      [
        ['clock_in', 8],
        ['clock_out', 9],
        ['clock_in', 9, 'onBreak'],
        ['clock_in', 10, 'onBreak'],
        ['clock_out', 11],
      ],
      { work: 60, rest: 120 },
    ],
  ])('is a break in the calendar, the day bar and „Vorgemerkte Zeit“: %s', (_name, rows, counted) => {
    const facts = factsOf(rows);
    expect({
      timeAccount: readerMinutes(facts).timeAccount,
      calendar: calendarMinutes(facts),
      dayBar: sumOf(dayBar(facts)),
      provisionalWork: provisionalWork(facts),
    }).toEqual({
      timeAccount: counted,
      calendar: counted,
      dayBar: counted,
      provisionalWork: counted.work,
    });
  });

  test('counts in the calendar and the day bar as in the Zeitkonto, on any day', () => {
    fc.assert(
      fc.property(closedBreakActivityFactsArbitrary, (facts) => {
        const { timeAccount } = readerMinutes(facts);
        expect(calendarMinutes(facts)).toEqual(timeAccount);
        expect(sumOf(dayBar(facts))).toEqual(timeAccount);
      }),
    );
  });

  test('keeps every entry of the day in its blocks, and a pending one marks its block', () => {
    fc.assert(
      fc.property(closedBreakActivityFactsArbitrary, fc.nat(), (facts, pick) => {
        const entries = approvedEntriesOf(facts);
        const pendingId = entries[pick % entries.length]?.id;
        const blocks = calculateCalendarWorkBlocks(
          entries.map((entry) => (entry.id === pendingId ? { ...entry, status: 'pending' } : entry)),
        );
        const holding = (id: string | undefined) =>
          blocks.filter(({ sourceEntries }) => sourceEntries.some((entry) => entry.id === id));
        for (const { id } of entries) expect(holding(id)).not.toEqual([]);
        expect(blocks.filter(({ isPending }) => isPending)).toEqual(holding(pendingId));
      }),
    );
  });

  test('names a block by its first work, and a break only a block without work, under both break rules', () => {
    fc.assert(
      fc.property(closedBreakActivityFactsArbitrary, automaticBreakRuleArbitrary, (facts, rule) => {
        for (const block of calculateCalendarWorkBlocks(approvedEntriesOf(facts))) {
          const kinds = buildLegacyIntervals(block.sourceEntries, 'person-record').map(
            ({ activityKind }) => activityKind,
          );
          const firstWork = kinds.find((kind) => kind !== 'break');
          const named = (settings?: OrganizationTimeTrackingSettings) =>
            shownActivityKind(block, getCalendarBlockDisplaySegments(block, AFTERWARDS, settings));
          expect(named()).toBe(firstWork ?? 'break');
          // Under the automatic rule a recorded break is presence, so plain work unless the rule's break covers it.
          expect(firstWork ? [firstWork] : ['work', 'break']).toContain(named(settingsOf(rule)));
        }
      }),
    );
  });

  test('is a break in the office’s status and in its block’s name while it runs, and the day counts as the week once it ends', () => {
    fc.assert(
      fc.property(
        breakActivityFactsArbitrary.filter((facts) => facts.at(-1)?.entryType !== 'clock_out'),
        activityMinutesArbitrary,
        (facts, minutes) => {
          const last = facts.at(-1);
          const now = Date.parse(last?.timestamp ?? '') + minutes * MINUTE_MS;
          setSystemTime(new Date(now));
          const settings = settingsOf({
            breakMode: 'manual',
            autoBreakThresholdMinutes: 360,
            autoBreakDurationMinutes: 30,
            secondStep: null,
          });
          const status = memberStatusOf(approvedEntriesOf(facts), settings, dayOf(facts));
          const { breakdown } = memberLiveDay(status, undefined, now);
          const ended = readerMinutes([...facts, correctionFact('end', 'clock_out', now)]).timeAccount;
          expect(status.isOnBreak).toBe(last?.activityKind === 'break');
          const running = calculateCalendarWorkBlocks(approvedEntriesOf(facts)).at(-1);
          const name =
            running && shownActivityKind(running, getCalendarBlockDisplaySegments(running, new Date(now)));
          expect(name === 'break').toBe(last?.activityKind === 'break');
          expect({ work: breakdown.workMinutes, rest: breakdown.breakMinutes }).toEqual(ended);
        },
      ),
    );
  });

  test('leaves the office’s status clocked out once it has ended, also at a break start without work', () => {
    setSystemTime(new Date(at(11 * 60)));
    const facts = factsOf([
      ['clock_in', 8, 'onBreak'],
      ['clock_out', 9],
      ['break_start', 10],
    ]);
    const settings = getDefaultTimeTrackingSettings('org');
    expect(memberStatusOf(approvedEntriesOf(facts), settings, dayOf(facts)).status).toBe('clocked_out');
  });

  test('is presence under the automatic break, and the calendar shows the break the week deducts', () => {
    fc.assert(
      fc.property(closedBreakActivityFactsArbitrary, automaticBreakRuleArbitrary, (facts, rule) => {
        const date = dayOf(facts);
        const monday = addLocalDays(date, -getLocalWeekday(date));
        const week = buildWeeklyTimeData(
          approvedEntriesOf(facts),
          new Date(berlinMidnightMs(monday)),
          settingsOf(rule),
        );
        const { timeAccount } = readerMinutes(facts);
        const shown = calendarMinutes(facts, rule);
        expect(shown.rest).toBeCloseTo(week.find((point) => point.date === date)?.breakMinutes ?? NaN, 6);
        expect(shown.work + shown.rest).toBeCloseTo(timeAccount.work + timeAccount.rest, 6);
      }),
    );
  });
});
