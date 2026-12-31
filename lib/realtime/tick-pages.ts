import { ownWrites } from './own-writes';

/**
 * What each page of this tab has seen of the ticks it saved. A tick on a checklist renders no page,
 * so the data of a page left before it is older. React keeps up to three pages mounted and drops
 * the state of older ones, so the record is kept here, under Next's id of the visit (`bfcacheId`):
 * Back restores the id, a new visit gets a new one, and a full load starts with no tick at all.
 */
type TickPage = {
  /** The live hooks on the page now. */
  live: number;
  /** The saved ticks in the page's data, which the visit rendered once; a later refresh is not counted. */
  ticksInData: number;
  /** The saved ticks when the page was last left; for a new visit, when the page before it was. */
  ticksWhenLeft: number;
};

const pages = new Map<string, TickPage>();
let ticksAtLastLeave = 0;

/** The record of a page that is shown and follows a tick. */
export function tickPage(visitId: string): TickPage {
  // A tick still running when the last page was left may be missing from the new page's render.
  const page = pages.get(visitId) ?? {
    live: 0,
    ticksInData: ticksAtLastLeave,
    ticksWhenLeft: ticksAtLastLeave,
  };
  pages.set(visitId, page);
  return page;
}

/** One live hook leaves with the page. */
export function leaveTickPage(page: TickPage): void {
  page.live -= 1;
  page.ticksWhenLeft = ownWrites.savedTicks();
  ticksAtLastLeave = page.ticksWhenLeft;
}

/** True when this tab saved a tick while the page was away; the page a tick was made on saw it. */
export function missedOwnTick(page: TickPage): boolean {
  return ownWrites.savedTicks() > page.ticksWhenLeft;
}

/** True when this tab saved a tick after the page's data was rendered, on the page or away from it. */
export function isOlderThanOwnTick(visitId: string): boolean {
  return ownWrites.savedTicks() > (pages.get(visitId)?.ticksInData ?? ticksAtLastLeave);
}
