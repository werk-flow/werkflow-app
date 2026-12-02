// Which entries of the WerkFlow KI timeline render (brief non-negotiable 6,
// werk-flow/werkflow-planning#537): the ones in the view and one view's height
// on each side. Padding before and after stands in for the rest, at each
// entry's measured height or the estimate. components/ki/use-virtual-timeline.ts
// measures and scrolls; this module only counts.

/** Height of an entry not measured yet, in CSS pixels. */
export const ESTIMATED_ENTRY_HEIGHT = 120;
/** Entries the server and the first frame render, the latest ones, until the page body is measured. */
export const FIRST_ENTRIES = 8;

/** Where the page body stands: its scroll position, its height, the list's place in it and the gap between entries. */
export type TimelineViewport = { scrollTop: number; height: number; listTop: number; gap: number };

/** The entries to render, `start` up to `end` exclusive, and the padding for the rest. */
export type TimelineRange = { start: number; end: number; before: number; after: number };

const heightOf = (heights: ReadonlyMap<string, number>, key: string | undefined): number =>
  (key === undefined ? undefined : heights.get(key)) ?? ESTIMATED_ENTRY_HEIGHT;

/** Each entry's distance from the top of the list. */
function entryTops(keys: readonly string[], heights: ReadonlyMap<string, number>, gap: number): number[] {
  let offset = 0;
  return keys.map((key) => {
    const top = offset;
    offset += heightOf(heights, key) + gap;
    return top;
  });
}

/** The distance of entry `index` from the top of the list. */
export function entryTop(
  keys: readonly string[],
  heights: ReadonlyMap<string, number>,
  gap: number,
  index: number,
): number {
  return entryTops(keys.slice(0, index + 1), heights, gap)[index] ?? 0;
}

export function timelineRange(
  keys: readonly string[],
  heights: ReadonlyMap<string, number>,
  viewport: TimelineViewport | null,
): TimelineRange {
  const gap = viewport?.gap ?? 0;
  const tops = entryTops(keys, heights, gap);
  const bottom = (index: number): number => (tops[index] ?? 0) + heightOf(heights, keys[index]);
  if (keys.length === 0) return { start: 0, end: 0, before: 0, after: 0 };
  let start = Math.max(0, keys.length - FIRST_ENTRIES);
  let end = keys.length;
  if (viewport) {
    const from = viewport.scrollTop - viewport.listTop - viewport.height;
    const to = viewport.scrollTop - viewport.listTop + 2 * viewport.height;
    const first = tops.findIndex((_, index) => bottom(index) >= from);
    start = first < 0 ? keys.length - 1 : first;
    const past = tops.findIndex((top) => top > to);
    end = Math.max(start + 1, past < 0 ? keys.length : past);
  }
  // Unmeasured, as on the server, the latest entries stand at the top of the body: a page that cannot
  // scroll to them yet must not open on blank space.
  const before = viewport ? (tops[start] ?? 0) : 0;
  return { start, end, before, after: bottom(keys.length - 1) - bottom(end - 1) };
}
