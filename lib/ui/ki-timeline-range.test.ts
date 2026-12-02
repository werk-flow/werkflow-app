import { describe, expect, test } from 'bun:test';

import { entryTop, timelineRange } from './ki-timeline-range';

const keys = Array.from({ length: 200 }, (_, index) => `entry-${index}`);
const heights = new Map(keys.map((key) => [key, 100]));
const at = (scrollTop: number) => ({ scrollTop, height: 500, listTop: 0, gap: 20 });

describe('the chat timeline renders only the entries in and near the view (brief non-negotiable 6)', () => {
  test('a long timeline renders the view and one view’s height on each side, padded to its full height', () => {
    // Entries stand 120 px apart; the view covers 6,000 to 6,500 px, so 5,500 to 7,000 px render.
    const range = timelineRange(keys, heights, at(6_000));
    expect(range).toEqual({ start: 45, end: 59, before: 45 * 120, after: (199 - 58) * 120 });
    // The rendered entries, the gaps between them and the padding add up to the whole list.
    const rendered = (range.end - range.start) * 100 + (range.end - range.start - 1) * 20;
    expect(range.before + rendered + range.after).toBe(200 * 100 + 199 * 20);
  });

  test('a timeline ten times longer renders as many entries for the same view', () => {
    const long = Array.from({ length: 2_000 }, (_, index) => `entry-${index}`);
    const longHeights = new Map(long.map((key) => [key, 100]));
    const short = timelineRange(keys, heights, at(23_500));
    const longRange = timelineRange(long, longHeights, at(239_500));
    expect(longRange.end - longRange.start).toBe(short.end - short.start);
  });

  test('before the page body is measured, the latest entries render with no space above them', () => {
    const range = timelineRange(keys, new Map(), null);
    expect(range.start).toBeGreaterThan(0);
    expect(range.end - range.start).toBeLessThan(20);
    expect(range.end).toBe(200);
    // The server's page shows them at once; the client adds the space once it scrolled to them.
    expect(range.before).toBe(0);
    expect(range.after).toBe(0);
  });

  test('a view past the end still renders the last entry, and an empty timeline renders nothing', () => {
    expect(timelineRange(keys, heights, at(90_000))).toMatchObject({ start: 199, end: 200, after: 0 });
    expect(timelineRange([], heights, at(0))).toEqual({ start: 0, end: 0, before: 0, after: 0 });
  });

  test('an entry not measured yet counts with the estimate', () => {
    const estimate = entryTop(keys, new Map(), 0, 1);
    expect(estimate).toBeGreaterThan(0);
    const partly = new Map([['entry-0', 300]]);
    expect(entryTop(keys, partly, 20, 2)).toBe(300 + 20 + estimate + 20);
  });
});
