'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { entryTop, type TimelineViewport, timelineRange } from '@/lib/ui/ki-timeline-range';

// The chat's virtual timeline (brief non-negotiable 6, werk-flow/werkflow-planning#537). The page
// body is the scroll region; only the entries in and near its view render (lib/ui/ki-timeline-range.ts).
// After each commit, and whenever the list or the body changes size, it measures the rendered
// entries and then places the view: at the latest entry while the person follows it (on open, and
// until they scroll away), otherwise with the entry at the top of the view where it stood. Older
// entries paging in above, and entries above taking their real height, so never move what the
// person reads. Safari has no scroll anchoring of its own.

/** Pixels from the end that still count as being at the latest entry. */
const AT_END = 8;

/** What the measuring reads of the latest render, and what it keeps between commits. */
type Tracking = {
  keys: readonly string[];
  heights: ReadonlyMap<string, number>;
  start: number;
  threadId: string | null;
  /** The view follows the latest entry until the reader scrolls away. */
  follow: boolean;
  /** The actual position after the last placement or recognized scroll, even while following. */
  lastTop: number | null;
  /** The end at the previous sync, or null until this thread opens. */
  lastEnd: number | null;
  /** The entry at the top of the view and its distance from the top of the body. */
  anchor: { key: string; offset: number } | null;
  /** Reads the history before the oldest entry; taken once it ran, until the next render brings one. */
  onNearTop: (() => void) | null;
  /** Entries another entry took in, such as a turn's work inside its answer: the host and the place in it. */
  nested: ReadonlyMap<string, NestedPlace>;
};

/** Where an entry stands inside the entry that took it in: its host's key and its index among the host's entries. */
export type NestedPlace = { host: string; index: number };

/** The element that holds a host's nested entries, one child per entry (`nested`). */
export const NESTED_ENTRIES = 'nested-entries';

const pageBodyOf = (list: Element): HTMLElement | null => list.closest<HTMLElement>('[data-page-body]');

/**
 * The first rendered entry inside the view, and where it stands. After a jump past the rendered
 * entries none is inside it: the view then stays where the person put it until its entries render.
 */
function anchorOf(list: HTMLElement, body: HTMLElement, state: Tracking): Tracking['anchor'] {
  const view = body.getBoundingClientRect();
  for (const [index, element] of [...list.children].entries()) {
    const box = element.getBoundingClientRect();
    const key = state.keys[state.start + index];
    if (key !== undefined && box.bottom > view.top && box.top < view.bottom)
      return { key, offset: box.top - view.top };
  }
  return null;
}

function sameViewport(left: TimelineViewport | null, right: TimelineViewport): boolean {
  return (
    left !== null &&
    left.scrollTop === right.scrollTop &&
    left.height === right.height &&
    left.listTop === right.listTop &&
    left.gap === right.gap
  );
}

/**
 * The entry of the list that holds `key`, and the way down to it: the index inside each host that took it in,
 * as a turn's work inside its answer, and a read inside the turn's card of checks.
 */
function anchorPath(state: Tracking, key: string): { index: number; steps: number[] } | null {
  const steps: number[] = [];
  let at = key;
  for (let place = state.nested.get(at); state.keys.indexOf(at) < 0 && place; place = state.nested.get(at)) {
    steps.unshift(place.index);
    at = place.host;
  }
  const index = state.keys.indexOf(at);
  return index < 0 ? null : { index, steps };
}

/**
 * Where the anchor's entry stands from the top of the view: as rendered, else where the list's heights put
 * it. An anchor another entry took in, as a read once older history brought its answer or another read of
 * its turn, stands where it is inside its hosts (or where the innermost rendered host is), so what the person
 * reads stays put.
 */
function anchorTop(
  list: HTMLElement,
  state: Tracking,
  place: { bodyTop: number; listTop: number; gap: number },
): number | null {
  const path = state.anchor ? anchorPath(state, state.anchor.key) : null;
  if (!path) return null;
  let shown = list.children.item(path.index - state.start);
  for (const step of path.steps) {
    const inner = shown?.querySelector(`:scope > [data-slot="${NESTED_ENTRIES}"]`)?.children.item(step);
    if (!inner) break;
    shown = inner;
  }
  if (shown) return shown.getBoundingClientRect().top - place.bodyTop;
  return place.listTop + entryTop(state.keys, state.heights, place.gap, path.index);
}

/** Measures the rendered entries, places the view and reports both. */
function syncTimeline(
  list: HTMLElement | null,
  state: Tracking,
  setHeights: (heights: ReadonlyMap<string, number>) => void,
  setViewport: (change: (current: TimelineViewport | null) => TimelineViewport | null) => void,
): void {
  const body = list ? pageBodyOf(list) : null;
  if (!list || !body) return;
  let measured: Map<string, number> | null = null;
  for (const [index, element] of [...list.children].entries()) {
    const key = state.keys[state.start + index];
    const height = element.getBoundingClientRect().height;
    if (key === undefined || state.heights.get(key) === height) continue;
    measured ??= new Map(state.heights);
    measured.set(key, height);
  }
  if (measured) {
    state.heights = measured;
    setHeights(measured);
  }
  const gap = Number.parseFloat(getComputedStyle(list).rowGap) || 0;
  const bodyTop = body.getBoundingClientRect().top;
  const scrollTop = body.scrollTop;
  const listTop = list.getBoundingClientRect().top - bodyTop + scrollTop;
  const end = body.scrollHeight - body.clientHeight;
  const wasFollowing = state.follow;
  // When content shrinks past the reader, the browser clamps the view before we can restore the anchor.
  const clamped = state.lastTop !== null && state.lastTop > end && Math.abs(scrollTop - end) < 1;
  // Zoom can round the position by a fraction of a pixel. Compare with the last placement
  // so small scrolls add up, even when a resize or commit runs before the scroll event.
  if (!clamped && state.lastTop !== null && Math.abs(scrollTop - state.lastTop) >= 1) {
    // A jump to the old end still counts after growth, but a scroll into the new text does not.
    state.follow =
      end - scrollTop <= AT_END || (state.lastEnd !== null && Math.abs(state.lastEnd - scrollTop) <= AT_END);
    state.lastTop = scrollTop;
    state.anchor = null;
  }
  if (state.anchor) {
    // An anchor outside the rendered entries, as after older entries came in above it, stands where the list says.
    const top = anchorTop(list, state, { bodyTop, listTop: listTop - scrollTop, gap });
    if (top !== null && Math.abs(top - state.anchor.offset) >= 1) body.scrollTop += top - state.anchor.offset;
  }
  const repositioned = clamped || body.scrollTop !== scrollTop;
  if (repositioned) {
    // Reflow can leave a different entry at the top, or too little content below to keep reading there.
    state.lastTop = body.scrollTop;
    state.follow = end - state.lastTop <= AT_END;
  }
  if (state.follow) {
    state.anchor = null;
    if (!wasFollowing || end !== state.lastEnd) {
      body.scrollTop = body.scrollHeight;
      state.lastTop = body.scrollTop;
    }
  } else if (!state.anchor || repositioned) {
    // Paging in history can place the view in unrendered padding. Keep the key until its entry renders.
    state.anchor = anchorOf(list, body, state) ?? state.anchor;
  }
  state.lastEnd = end;
  const next = { scrollTop: body.scrollTop, height: body.clientHeight, listTop, gap };
  setViewport((current) => (sameViewport(current, next) ? current : next));
  // Decided on the view as just placed: an effect would see the view before this commit's scroll.
  if (state.onNearTop && next.scrollTop - listTop < next.height) {
    const load = state.onNearTop;
    state.onNearTop = null;
    load();
  }
}

/**
 * The entries of `keys` to render and the list's padding for the rest. `onNearTop` runs while the
 * view is within one view's height of the top: older history pages in before the person gets there.
 */
export function useVirtualTimeline({
  keys,
  nested,
  threadId,
  onNearTop,
}: {
  keys: readonly string[];
  nested: ReadonlyMap<string, NestedPlace>;
  threadId: string;
  onNearTop: (() => void) | null;
}) {
  'use memo';
  const listRef = useRef<HTMLOListElement>(null);
  const [heights, setHeights] = useState<ReadonlyMap<string, number>>(() => new Map());
  const [viewport, setViewport] = useState<TimelineViewport | null>(null);
  const range = timelineRange(keys, heights, viewport);
  const tracking = useRef<Tracking>({
    keys,
    heights,
    start: 0,
    threadId: null,
    follow: true,
    lastTop: null,
    lastEnd: null,
    anchor: null,
    onNearTop: null,
    nested,
  });

  useLayoutEffect(() => {
    const state = tracking.current;
    // Another thread opens at its latest entry.
    if (state.threadId !== threadId)
      Object.assign(state, { follow: true, anchor: null, lastTop: null, lastEnd: null });
    Object.assign(state, { keys, heights, start: range.start, threadId, onNearTop, nested });
    syncTimeline(listRef.current, state, setHeights, setViewport);
  }, [keys, nested, heights, range.start, range.before, threadId, onNearTop]);

  useEffect(() => {
    const list = listRef.current;
    const body = list ? pageBodyOf(list) : null;
    if (!list || !body) return;
    const sync = (): void => syncTimeline(list, tracking.current, setHeights, setViewport);
    // A streaming answer, an opened row or a turned phone changes sizes without a render of the list.
    const resize = new ResizeObserver(sync);
    resize.observe(list);
    resize.observe(body);
    body.addEventListener('scroll', sync, { passive: true });
    return () => {
      resize.disconnect();
      body.removeEventListener('scroll', sync);
    };
  }, []);

  return { listRef, ...range };
}
