import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TimeBlock } from '@/components/kalender/day-view/time-block';
import { breakActivity } from '@/lib/testing/break-activity-arbitraries';
import { approvedEntriesOf } from '@/lib/testing/fixtures/shift-ended-in-break';
import { MINUTE_MS, correctionFact } from '@/lib/testing/time-correction-arbitraries';
import type { TimeCorrectionFact } from '@/lib/time-corrections/types';
import {
  calculateCalendarWorkBlocks,
  getCalendarBlockDisplaySegments,
} from '@/lib/time-tracking/calendar-blocks';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';

// docs/features/calendar-and-resource-planning.md, "Actual time": a finished block that is only a break
// says so with the length of its break, never with a work figure of zero. A block that also holds work is
// named by that work, also when it starts with a break.

const DAY = Date.parse('2025-06-10T00:00:00+02:00');
/** Two hours are 200 px wide, just enough for the times beside the break's length. */
const WIDE_HOUR = 100;
const NARROW_HOUR = 99;

type Row = [entryType: TimeCorrectionFact['entryType'], hour: number];

/** The block of a morning, its first fact carrying work or a break, as the day view draws it. */
function drawn(
  rows: readonly Row[],
  startsInBreak: boolean,
  hourWidth: number,
  {
    isPending = false,
    breakMode = 'manual',
  }: { isPending?: boolean; breakMode?: 'manual' | 'automatic' } = {},
) {
  const facts = rows.map(([entryType, hour], index) =>
    correctionFact(
      `fact-${index}`,
      entryType,
      DAY + hour * 60 * MINUTE_MS,
      startsInBreak && index === 0 ? breakActivity : {},
    ),
  );
  const [block] = calculateCalendarWorkBlocks(approvedEntriesOf(facts));
  if (!block) throw new Error('no block');
  const minuteOf = (timestamp: string | null) => (Date.parse(timestamp ?? '') - DAY) / MINUTE_MS;
  const markup = renderToStaticMarkup(
    createElement(TimeBlock, {
      block: { ...block, isPending },
      segments: getCalendarBlockDisplaySegments(block, new Date(DAY), {
        ...getDefaultTimeTrackingSettings('org'),
        breakMode,
      }).map(({ id, type, start, end }) => ({
        id,
        type,
        startMinutes: minuteOf(start),
        endMinutes: minuteOf(end),
      })),
      startMinutes: minuteOf(block.start),
      endMinutes: minuteOf(block.end),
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

  test('that is only a break names the break and its length, wide, narrow and spoken', () => {
    const spoken = 'Jana Beispiel, 08:00 bis 10:00, Pause 2 Std.';
    expect(drawn(onlyBreak, true, WIDE_HOUR)).toEqual({
      spoken,
      tooltip: spoken,
      hasCup: false,
      texts: ['08:00–10:00', 'Pause 2 Std.'],
    });
    expect(drawn(onlyBreak, true, NARROW_HOUR)).toEqual({
      spoken,
      tooltip: spoken,
      hasCup: false,
      texts: ['Pause', '2 Std.'],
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
    });
    // The rule deducts nothing from two hours: a changed break alone is presence, so plain work.
    expect(drawn(onlyBreak, true, 40, automatic).texts).toEqual(['Arbeit', '2 Std.']);
  });

  test('with work keeps its work figure, its words and its cup', () => {
    const spoken = 'Jana Beispiel, Arbeitszeit 08:00 bis 12:00, Arbeit, 3 Std., Pause 1 Std.';
    expect(drawn(workWithBreak, false, WIDE_HOUR)).toEqual({
      spoken,
      tooltip: spoken,
      hasCup: true,
      texts: ['08:00–12:00', '3 Std.'],
    });
    expect(drawn(workWithBreak, false, 20).texts).toEqual(['Arbeit', '3 Std.']);
  });
});
