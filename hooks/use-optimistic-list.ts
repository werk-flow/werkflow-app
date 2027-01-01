'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { expireOptimisticOverlay, type OptimisticOverlayEntry } from '@/lib/ui/optimistic-overlay';
import { markUnconfirmedLayer } from '@/lib/ui/unconfirmed';

/**
 * Optimistic overlay for a list whose authority is server data (props from a
 * route refresh or a `useLiveView` read). The overlay holds inserts, updates,
 * and removes keyed by id; `items` is the merged view the surface renders.
 *
 * Contract:
 * - `placement` says where an insert lands, so the shell row takes the index
 *   the confirmed row will have and no row moves on confirm
 *   (realtime-and-caching.md, "Feedback and stability"). Every list declares
 *   one; a list declared `no-inserts` offers no `insert`.
 * - `insert` shows the draft immediately at its placed index, flagged
 *   optimistic so the row renders dimmed; `commit(tempId, real)` swaps in the
 *   server row in place.
 * - `update` and `remove` snapshot the pre-image. An `update` reaches a
 *   committed insert too, but never a pending one, which only its own save
 *   changes; a revert then restores the committed row.
 * - `revert(ids, revertMessage, show)` is the failure path: it puts the rows
 *   back (an insert leaves, an update or remove restores its pre-image) and
 *   hands `show` the German sentence that says what went wrong, from the
 *   server's error code. `show` is the surface where the action happened: the
 *   error banner, or the dialog or section that reopens. The type allows no
 *   revert without both (realtime-and-caching.md, "Feedback and stability").
 * - `discard(id)` drops an entry without a message, after the server answered:
 *   a commit that hands over to another view, or an entry the list no longer
 *   shows. Never for a failure.
 * - Self-expiry: an overlay entry drops the moment the server list contains
 *   its id (insert or update) or no longer contains it (remove). A route
 *   refresh or Realtime refetch landing first therefore reconciles by itself,
 *   which is what made the calendar's drag-and-drop override map safe.
 * - `settle(id)` after the server confirmed a mutation whose row the echo
 *   cannot predict completely (a server-set `updatedAt`, an insert that is
 *   never committed under its real id): the entry then leaves with the next
 *   authoritative list, so the caller starts that read and needs no manual
 *   rollback after it.
 * - Callers that own a `useLiveView` call `view.invalidate()` before applying
 *   an entry, per the live-view contract.
 * - Unconfirmed marker (lib/ui/unconfirmed.ts): an entry stays `isOptimistic`
 *   until the authoritative list carries it, a committed insert included, and
 *   the surface passes that flag as `unconfirmed` to the row primitive. While
 *   any entry is held, `<html data-unconfirmed-layer>` is set, so a removal,
 *   which leaves no row to mark, keeps the settle step waiting too.
 */

export interface OptimisticListItem<Item> {
  item: Item;
  /** True while the row exists only in the overlay (not yet confirmed). */
  isOptimistic: boolean;
  /** The temporary id an insert was made under, until `commit` swaps it. */
  tempId: string | null;
}

/**
 * Self-expiry against the authoritative list, adopted during render with the
 * previous list tracked in state: an effect would cost a second commit and can
 * starve under hydration scheduling (realtime-and-caching.md, Checklist).
 */
function useOverlayExpiry<Item>(
  setOverlay: Dispatch<SetStateAction<ReadonlyMap<string, OptimisticOverlayEntry<Item>>>>,
  serverItems: readonly Item[],
  getId: (item: Item) => string,
): void {
  const [expiredAgainst, setExpiredAgainst] = useState(serverItems);
  if (serverItems === expiredAgainst) return;
  setExpiredAgainst(serverItems);
  // An updater, so an overlay change queued in the same batch is expired too, never overwritten.
  setOverlay((current) => expireOptimisticOverlay(current, serverItems, getId));
}

type OverlayMap<Item> = ReadonlyMap<string, OptimisticOverlayEntry<Item>>;

/**
 * Where an insert lands. The strategy is the list's record of how its shell row
 * finds the confirmed row's index; `lib/conventions/create-placement.test.ts`
 * requires a position test for each declared strategy, or a baseline entry.
 */
export type ListPlacement<Item> =
  /** The list never inserts, so it offers no `insert`. */
  | { readonly strategy: 'no-inserts' }
  /**
   * Every row sorts by `compare` over values the draft carries as the server row will: a name, a typed date.
   * Among rows `compare` calls equal, a row created here follows the others in creation order, from its
   * draft to its confirmed id, and the others sort by id. The reader breaks such ties by a value the server
   * makes, so the shown order never follows the order a list arrives in.
   */
  | { readonly strategy: 'client-key'; readonly compare: (a: Item, b: Item) => number }
  /**
   * Every row sorts by `compare` over a server timestamp. The draft carries the
   * client's clock, so it sorts as the newest row, as the confirmed row will.
   */
  | { readonly strategy: 'server-time'; readonly compare: (a: Item, b: Item) => number }
  /** The server orders by creation: a new row closes the list (`last`) or leads it (`first`). */
  | { readonly strategy: 'creation-order'; readonly newest: 'first' | 'last' }
  /** The surface sorts the merged rows itself, by a column the user picks; its position test covers that sort. */
  | { readonly strategy: 'surface-sort' };

/** Row id -> the order in which this list created it; a commit hands the rank from the draft to the confirmed id. */
type CreationRanks = ReadonlyMap<string, number>;

/** A placement that lets the list insert. */
export type InsertPlacement<Item> = Exclude<ListPlacement<Item>, { strategy: 'no-inserts' }>;

const NO_INSERTS = { strategy: 'no-inserts' } satisfies ListPlacement<never>;

/** The server list with the overlay applied, inserts placed as the list's placement declares. */
function mergeOverlayItems<Item>(
  serverItems: readonly Item[],
  overlay: OverlayMap<Item>,
  getId: (item: Item) => string,
  placement: ListPlacement<Item>,
  createdHere: CreationRanks,
): OptimisticListItem<Item>[] {
  const merged: OptimisticListItem<Item>[] = [];
  for (const item of serverItems) {
    const id = getId(item);
    const entry = overlay.get(id);
    if (entry?.kind === 'remove') continue;
    // An insert updated after its commit shows its change over the server row until a list carries it.
    if (entry?.kind === 'update' || (entry?.kind === 'insert' && entry.previous !== undefined)) {
      merged.push({ item: entry.item, isOptimistic: true, tempId: null });
      continue;
    }
    merged.push({ item, isOptimistic: false, tempId: null });
  }
  const serverIds = new Set(serverItems.map(getId));
  const inserted: OptimisticListItem<Item>[] = [];
  for (const [id, entry] of overlay) {
    if (entry.kind !== 'insert' || serverIds.has(id)) continue;
    inserted.push({ item: entry.item, isOptimistic: true, tempId: entry.tempId });
  }
  if (placement.strategy === 'creation-order' && placement.newest === 'first')
    return [...inserted.reverse(), ...merged];
  merged.push(...inserted);
  if (placement.strategy === 'client-key' || placement.strategy === 'server-time') {
    const { compare } = placement;
    const rank = (row: OptimisticListItem<Item>): number => createdHere.get(getId(row.item)) ?? -1;
    const id = (row: OptimisticListItem<Item>): string => getId(row.item);
    merged.sort(
      (a, b) => compare(a.item, b.item) || rank(a) - rank(b) || (id(a) < id(b) ? -1 : id(a) > id(b) ? 1 : 0),
    );
  }
  return merged;
}

/** An update keeps the first pre-image, so a rollback restores the server row or the committed insert. */
function overlayWithUpdate<Item>(
  current: OverlayMap<Item>,
  id: string,
  next: Item,
  serverItems: readonly Item[],
  getId: (item: Item) => string,
): OverlayMap<Item> {
  const existing = current.get(id);
  if (existing?.kind === 'insert') {
    if (id === existing.tempId) return current;
    return new Map(current).set(id, {
      ...existing,
      item: next,
      previous: existing.previous ?? existing.item,
    });
  }
  const previous =
    existing?.kind === 'update' || existing?.kind === 'remove'
      ? existing.previous
      : serverItems.find((item) => getId(item) === id);
  if (previous === undefined) return current;
  return new Map(current).set(id, { kind: 'update', item: next, previous });
}

/** A removed insert simply leaves; any other row keeps its pre-image for a rollback. */
function overlayWithRemove<Item>(
  current: OverlayMap<Item>,
  id: string,
  serverItems: readonly Item[],
  getId: (item: Item) => string,
): OverlayMap<Item> {
  const existing = current.get(id);
  if (existing?.kind === 'insert') {
    const next = new Map(current);
    next.delete(id);
    return next;
  }
  const previous =
    existing?.kind === 'update' ? existing.previous : serverItems.find((item) => getId(item) === id);
  if (previous === undefined) return current;
  return new Map(current).set(id, { kind: 'remove', previous });
}

/** The overlay without the entry under `id`; the same map when it holds none. */
function overlayWithout<Item>(current: OverlayMap<Item>, id: string): OverlayMap<Item> {
  if (!current.has(id)) return current;
  const next = new Map(current);
  next.delete(id);
  return next;
}

/** The overlay with the change under `id` rolled back: a committed insert gets its row back, any other entry leaves. */
function overlayReverted<Item>(current: OverlayMap<Item>, id: string): OverlayMap<Item> {
  const entry = current.get(id);
  if (entry?.kind !== 'insert' || entry.previous === undefined) return overlayWithout(current, id);
  return new Map(current).set(id, { kind: 'insert', item: entry.previous, tempId: entry.tempId });
}

/**
 * The insert under `tempId` re-keyed to the confirmed row's id at the same
 * place in the overlay, so a later pending insert does not overtake it.
 */
function overlayWithCommitted<Item>(
  current: OverlayMap<Item>,
  tempId: string,
  confirmed: Item,
  confirmedId: string,
  serverCarries: boolean,
): OverlayMap<Item> {
  const next = new Map<string, OptimisticOverlayEntry<Item>>();
  for (const [id, entry] of current) {
    if (id !== tempId) next.set(id, entry);
    // Keep the confirmed row visible until the server list carries it.
    else if (!serverCarries)
      next.set(confirmedId, {
        kind: 'insert',
        item: confirmed,
        tempId: confirmedId === tempId ? null : tempId,
      });
  }
  return next;
}

/** The entry under `id` marked as confirmed by the server; the same map when there is nothing to mark. */
function overlayWithSettled<Item>(current: OverlayMap<Item>, id: string): OverlayMap<Item> {
  const entry = current.get(id);
  if (!entry || entry.settled) return current;
  return new Map(current).set(id, { ...entry, settled: true });
}

/** What `useOptimisticList` returns; a module that receives the list names the members it uses. */
export type OptimisticList<Item> = {
  items: OptimisticListItem<Item>[];
  /** Shows the draft at the index the list's placement gives it. */
  insert: (tempId: string, draft: Item) => void;
  update: (id: string, next: Item) => void;
  remove: (id: string) => void;
  commit: (tempId: string, confirmed: Item) => void;
  revert: (ids: string | readonly string[], revertMessage: string, show: (message: string) => void) => void;
  discard: (id: string) => void;
  settle: (id: string) => void;
  isOptimistic: (id: string) => boolean;
  hasPending: boolean;
};

type OptimisticListOptions<Item, Placement extends ListPlacement<Item>> = {
  items: readonly Item[];
  getId: (item: Item) => string;
  placement: Placement;
};

export function useOptimisticList<Item>(
  options: OptimisticListOptions<Item, { readonly strategy: 'no-inserts' }>,
): Omit<OptimisticList<Item>, 'insert'>;
export function useOptimisticList<Item>(
  options: OptimisticListOptions<Item, InsertPlacement<Item>>,
): OptimisticList<Item>;
export function useOptimisticList<Item>({
  items: serverItems,
  getId,
  placement: declaredPlacement,
}: OptimisticListOptions<Item, ListPlacement<Item>>): OptimisticList<Item> {
  // A caller writes this literal in its render. One shared object keeps `items` the same between renders, so
  // an effect that follows the list does not run after every one.
  const placement = declaredPlacement.strategy === 'no-inserts' ? NO_INSERTS : declaredPlacement;
  const [overlay, setOverlay] = useState<ReadonlyMap<string, OptimisticOverlayEntry<Item>>>(() => new Map());
  const [createdHere, setCreatedHere] = useState<CreationRanks>(() => new Map());
  const getIdRef = useRef(getId);
  // The updaters read the list of the latest commit, so their identity stays
  // stable across server lists and memoized rows keep their callbacks.
  const serverItemsRef = useRef(serverItems);
  useEffect(() => {
    getIdRef.current = getId;
    serverItemsRef.current = serverItems;
  });

  useOverlayExpiry(setOverlay, serverItems, getId);

  const hasPending = overlay.size > 0;
  useEffect(() => {
    if (!hasPending) return;
    const holder = Symbol('optimistic-list');
    markUnconfirmedLayer(holder, true);
    return () => markUnconfirmedLayer(holder, false);
  }, [hasPending]);

  const items = useMemo(
    () => mergeOverlayItems(serverItems, overlay, getId, placement, createdHere),
    [serverItems, overlay, getId, placement, createdHere],
  );

  const insert = useCallback((tempId: string, draft: Item) => {
    setOverlay((current) => new Map(current).set(tempId, { kind: 'insert', item: draft, tempId }));
    setCreatedHere((current) => new Map(current).set(tempId, current.size));
  }, []);

  const update = useCallback((id: string, next: Item) => {
    setOverlay((current) => overlayWithUpdate(current, id, next, serverItemsRef.current, getIdRef.current));
  }, []);

  const remove = useCallback((id: string) => {
    setOverlay((current) => overlayWithRemove(current, id, serverItemsRef.current, getIdRef.current));
  }, []);

  const commit = useCallback((tempId: string, confirmed: Item) => {
    const id = getIdRef.current(confirmed);
    const serverCarries = serverItemsRef.current.some((item) => getIdRef.current(item) === id);
    setOverlay((current) => overlayWithCommitted(current, tempId, confirmed, id, serverCarries));
    setCreatedHere((current) => {
      const rank = current.get(tempId);
      return rank === undefined || id === tempId ? current : new Map(current).set(id, rank);
    });
  }, []);

  const revert = useCallback(
    (ids: string | readonly string[], revertMessage: string, show: (message: string) => void) => {
      const reverted = typeof ids === 'string' ? [ids] : ids;
      setOverlay((current) => reverted.reduce((overlay, id) => overlayReverted(overlay, id), current));
      show(revertMessage);
    },
    [],
  );

  const discard = useCallback((id: string) => {
    setOverlay((current) => overlayWithout(current, id));
  }, []);

  const settle = useCallback((id: string) => {
    setOverlay((current) => overlayWithSettled(current, id));
  }, []);

  const isOptimistic = useCallback((id: string) => overlay.has(id), [overlay]);

  return {
    items,
    insert,
    update,
    remove,
    commit,
    revert,
    discard,
    settle,
    isOptimistic,
    hasPending,
  };
}
