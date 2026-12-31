import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DayViewList, type HiddenDayLayers } from '@/components/kalender/day-view/day-view-list';
import { TimeBlock } from '@/components/kalender/day-view/time-block';
import { breakActivity, travelActivity } from '@/lib/testing/break-activity-arbitraries';
import { approvedEntriesOf } from '@/lib/testing/fixtures/shift-ended-in-break';
import { MINUTE_MS, correctionFact } from '@/lib/testing/time-correction-arbitraries';
import type { TimeCorrectionFact } from '@/lib/time-corrections/types';
import {
  calculateCalendarWorkBlocks,
  getCalendarBlockDisplaySegments,
} from '@/lib/time-tracking/calendar-blocks';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';

// docs/features/calendar-and-resource-planning.md, "Actual time": a finished block that is only a break
// says so with the length of its break, never with a work figure of zero. A block that also holds work is
// named by that work, also when it starts with a break.

const DAY = Date.parse('2025-06-10T00:00:00+02:00');
/** Two hours are 200 px wide, just enough for the times beside the break's length. */
const WIDE_HOUR = 100;
const NARROW_HOUR = 99;

afterEach(() => setSystemTime());

type Row = [entryType: TimeCorrectionFact['entryType'], hour: number, activity?: 'travel'];

/** One block of a day, whose first fact carries work or a break, as the day view and the phone's list draw it. */
function drawn(
  rows: readonly Row[],
  startsInBreak: boolean,
  hourWidth: number,
  {
    isPending = false,
    endState,
    breakMode = 'manual',
    blockIndex = 0,
    nowHour = 24,
    hiddenLayers = {},
  }: {
    endState?: Partial<TimeEntry>;
    isPending?: boolean;
    breakMode?: 'manual' | 'automatic';
    blockIndex?: number;
    nowHour?: number;
    hiddenLayers?: HiddenDayLayers;
  } = {},
) {
  const now = new Date(DAY + nowHour * 60 * MINUTE_MS);
  setSystemTime(now);
  const facts = rows.map(([entryType, hour, activity], index) =>
    correctionFact(
      `fact-${index}`,
      entryType,
      DAY + hour * 60 * MINUTE_MS,
      startsInBreak && index === 0 ? breakActivity : activity ? travelActivity : {},
    ),
  );
  const recorded = calculateCalendarWorkBlocks(approvedEntriesOf(facts))[blockIndex];
  if (!recorded) throw new Error('no block');
  const block = {
    ...recorded,
    isPending,
    sourceEntries: recorded.sourceEntries.map((entry) =>
      entry === recorded.endEntry ? { ...entry, ...endState } : entry,
    ),
  };
  const minuteOf = (timestamp: string | null) =>
    ((timestamp ? Date.parse(timestamp) : now.getTime()) - DAY) / MINUTE_MS;
  const organizationSettings = { ...getDefaultTimeTrackingSettings('org'), breakMode };
  const drawnBlock = {
    block,
    segments: getCalendarBlockDisplaySegments(block, now, organizationSettings).map(
      ({ id, type, start, end }) => ({
        id,
        type,
        startMinutes: minuteOf(start),
        endMinutes: minuteOf(end),
        elapsedMs: (minuteOf(end) - minuteOf(start)) * MINUTE_MS,
      }),
    ),
    startMinutes: minuteOf(block.start),
    endMinutes: minuteOf(block.end),
  };
  const phoneList = renderToStaticMarkup(
    createElement(DayViewList, {
      dateIso: '2025-06-10',
      headerLabel: null,
      rows: [
        {
          model: { key: 'jana', userId: 'person', name: 'Jana Beispiel', row: null, blocks: [] },
          boardDay: undefined,
          role: undefined,
          items: [{ kind: 'block', key: block.id, ...drawnBlock }],
          untimed: [],
          laneCount: 1,
          lanes: [],
        },
      ],
      nowTick: DAY,
      actions: {
        isManager: false,
        onOpenCard: () => {},
        onAddEntry: () => {},
        onPark: () => {},
        closedPeriods: [],
        approvalHolder: null,
      },
      organizationSettings,
      changeRequestMap: {},
      onSessionClick: () => {},
      onResetFilters: () => {},
      hiddenLayers,
    }),
  );
  const markup = renderToStaticMarkup(
    createElement(TimeBlock, {
      ...drawnBlock,
      hourWidth,
      laneTop: '0',
      laneHeight: '40px',
      changeRequestMap: {},
      showName: 'Jana Beispiel',
      canManage: false,
      onOpen: () => {},
      onPointerDownMove: () => {},
      onPointerDownEdge: () => {},
    }),
  );
  return {
    spoken: markup.match(/aria-label="([^"]*)"/)?.[1],
    tooltip: markup.match(/title="([^"]*)"/)?.[1],
    hasCup: markup.includes('lucide-coffee'),
    texts: [...markup.matchAll(/>([^<>]+)</g)].map(([, text]) => text),
    ...(endState ? { phoneStatus: phoneList.match(/>([^<>]+ ausstehend)</)?.[1] } : {}),
    ...(hiddenLayers.block ? { phoneEmpty: phoneList } : {}),
    phoneName: phoneList.match(/font-medium">([^<]+)</)?.[1],
  };
}

describe('A recorded block in the day view', () => {
  const onlyBreak: Row[] = [
    ['clock_in', 8],
    ['clock_out', 10],
  ];
  const workWithBreak: Row[] = [
    ['clock_in', 8],
    ['break_start', 9],
    ['break_end', 10],
    ['clock_out', 12],
  ];

  for (const [endState, expected] of [
    [{ status: 'pending_delete' }, 'Löschung ausstehend'],
    [{ pendingCorrectionRequestId: 'req', pendingCorrectionKind: 'delete' }, 'Löschung ausstehend'],
    [{ pendingCorrectionRequestId: 'req', pendingCorrectionKind: 'edit' }, 'Korrektur ausstehend'],
    [{ status: 'pending' }, 'Freigabe ausstehend'],
  ] as const) {
    const source = 'status' in endState ? endState.status : endState.pendingCorrectionKind;
    test(`an approved start with a ${source} end reads „${expected}“ on both surfaces`, () => {
      const { spoken, phoneStatus } = drawn(onlyBreak, true, WIDE_HOUR, { endState, isPending: true });
      expect(phoneStatus).toBe(expected);
      expect(spoken).toBe(`Jana Beispiel, 08:00 bis 10:00, Pause 2 Std., ${expected}`);
    });
  }

  // Working hours are hidden by default, so the list names them without calling the day free or filtered.
  test('hidden on the phone leaves a note, no free day and no filter reset', () => {
    const { phoneEmpty } = drawn(onlyBreak, false, WIDE_HOUR, { hiddenLayers: { block: true } });
    expect(phoneEmpty).toContain('Arbeitszeiten ausgeblendet');
    expect(phoneEmpty).not.toMatch(/Der Tag ist frei|Filter zurücksetzen/);
  });

  test('the calendar excludes a pair waiting for deletion before grouping', () => {
    setSystemTime(new Date(DAY + 24 * 60 * MINUTE_MS));
    const facts = onlyBreak.map(([type, hour], i) =>
      correctionFact('edge-' + i, type, DAY + hour * 60 * MINUTE_MS, {}),
    );
    const entries = approvedEntriesOf(facts);
    expect(calculateCalendarWorkBlocks(entries)).toHaveLength(1);
    expect(
      calculateCalendarWorkBlocks(entries.map((entry) => ({ ...entry, status: 'pending_delete' }))),
    ).toEqual([]);
  });

  test('that is only a break names the break and its length, wide, narrow and spoken', () => {
    const spoken = 'Jana Beispiel, 08:00 bis 10:00, Pause 2 Std.';
    expect(drawn(onlyBreak, true, WIDE_HOUR)).toEqual({
      spoken,
      tooltip: spoken,
      hasCup: false,
      texts: ['08:00–10:00', 'Pause 2 Std.'],
      phoneName: 'Pause',
    });
    expect(drawn(onlyBreak, true, NARROW_HOUR)).toEqual({
      spoken,
      tooltip: spoken,
      hasCup: false,
      texts: ['Pause', '2 Std.'],
      phoneName: 'Pause',
    });
    expect(drawn(onlyBreak, true, WIDE_HOUR, { isPending: true }).spoken).toBe(
      `${spoken}, Freigabe ausstehend`,
    );
  });

  test('that starts with a break and holds work is named by the work, under both break rules', () => {
    const morning: Row[] = [
      ['clock_in', 8],
      ['break_start', 9],
      ['break_end', 9.25],
      ['clock_out', 10],
    ];
    expect(drawn(morning, true, NARROW_HOUR).spoken).toBe(
      'Jana Beispiel, Arbeitszeit 08:00 bis 10:00, Arbeit, 45 Min., Pause 1 Std. 15 Min.',
    );
    expect(drawn(morning, true, 40).texts).toEqual(['Arbeit', '45 Min.']);
    const automatic = { breakMode: 'automatic' } as const;
    expect(drawn(morning, true, 40, automatic)).toMatchObject({
      spoken: 'Jana Beispiel, Arbeitszeit 08:00 bis 10:00, Arbeit, 2 Std.',
      texts: ['Arbeit', '2 Std.'],
      phoneName: 'Arbeit',
    });
    // The rule deducts nothing from two hours: a changed break alone is presence, so plain work.
    expect(drawn(onlyBreak, true, 40, automatic).texts).toEqual(['Arbeit', '2 Std.']);
  });

  test('of travel that the automatic break covers whole keeps its name', () => {
    // 30 minutes from six hours: 15 of them fall on the travel between the two blocks of work.
    const day: Row[] = [
      ['clock_in', 8],
      ['clock_in', 13 + 35 / 60, 'travel'],
      ['clock_in', 13 + 50 / 60],
      ['clock_out', 16.5],
    ];
    expect(drawn(day, false, 40, { breakMode: 'automatic', blockIndex: 1 })).toMatchObject({
      spoken: 'Jana Beispiel, Arbeitszeit 13:35 bis 13:50, Fahrt, 0 Min., Pause 15 Min.',
      texts: ['Fahrt', '0 Min.'],
      phoneName: 'Fahrt',
    });
  });

  test('of running work that is in a break now keeps its start, its work and its break', () => {
    const running: Row[] = [
      ['clock_in', 8],
      ['break_start', 9],
    ];
    expect(drawn(running, false, WIDE_HOUR, { nowHour: 9.5 })).toMatchObject({
      spoken: 'Jana Beispiel, Arbeitszeit 08:00 bis jetzt, Pause, 1 Std., Pause 30 Min.',
      texts: ['08:00–jetzt', '1 Std.'],
      phoneName: 'Pause',
    });
  });

  test('with work keeps its work figure, its words and its cup', () => {
    const spoken = 'Jana Beispiel, Arbeitszeit 08:00 bis 12:00, Arbeit, 3 Std., Pause 1 Std.';
    expect(drawn(workWithBreak, false, WIDE_HOUR)).toEqual({
      spoken,
      tooltip: spoken,
      hasCup: true,
      texts: ['08:00–12:00', '3 Std.'],
      phoneName: 'Arbeit',
    });
    expect(drawn(workWithBreak, false, 20).texts).toEqual(['Arbeit', '3 Std.']);
  });
});
