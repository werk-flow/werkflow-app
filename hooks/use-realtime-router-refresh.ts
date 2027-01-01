'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import {
  useRealtimeSubscribe,
  type RealtimeChangeEvent,
  type RealtimeTable,
} from '@/components/realtime/realtime-provider';
import {
  REALTIME_DEBOUNCE_MS,
  REALTIME_MAX_DEFER_MS,
  shouldScheduleRealtimeRefresh,
} from '@/lib/realtime/events';
import { createTrailingScheduler, type TrailingScheduler } from '@/lib/realtime/scheduler';
import { useAnyDialogOpen } from '@/components/ui/open-dialog-context';
import { liveUpdatesHeld, useLiveUpdateHoldChanges } from '@/lib/ui/interaction-hold';
import { countRealtimeRefresh, useHeldReadFlag, markRouteRefresh } from '@/lib/ui/route-refresh-signal';
import { ownWrites } from '@/lib/realtime/own-writes';
import { leaveTickPage, missedOwnTick, refreshTickPage, tickPage } from '@/lib/realtime/tick-pages';
import { useRealtimeTables } from '@/hooks/use-realtime-tables';

type UseRealtimeRouterRefreshOptions = {
  tables: readonly RealtimeTable[];
  enabled?: boolean;
  /**
   * Skips irrelevant non-synthetic events. Synthetic catch-up events bypass
   * the filter by design — after a gap, the refresh must run.
   */
  eventFilter?: (event: RealtimeChangeEvent) => boolean;
};

/** The tables a tick on a checklist writes: the step, and the open holding of its project's lead. */
const TICK_TABLES: ReadonlySet<RealtimeTable> = new Set<RealtimeTable>([
  'job_instruction_items',
  'work_leads',
]);

/**
 * A tick renders no page, so a page it was not made on learns of it when it is shown again: Back
 * shows the page as it was left, then refreshes it once if this tab saved a tick since. The page
 * the tick was made on already shows it. A page left before that refresh is done owes it still.
 */
function useTicksSinceLeft(follows: boolean, isRefreshing: boolean, refresh: () => void): void {
  const { bfcacheId } = useRouter();
  /** The saved ticks when the running refresh started. */
  const ticksInRefreshRef = useRef<number | null>(null);
  useEffect(() => {
    if (!follows) return;
    const page = tickPage(bfcacheId);
    let shown = true;
    const refreshOnce = () => {
      page.ticksOwed = ownWrites.savedTicks();
      refresh();
    };
    // The page's first hook refreshes for all of them.
    if (page.live === 0) {
      if (missedOwnTick(page)) refreshOnce();
      void ownWrites.runningTicksSaved().then((saved) => {
        if (saved && shown) refreshOnce();
      });
    }
    page.live += 1;
    return () => {
      shown = false;
      ticksInRefreshRef.current = null;
      leaveTickPage(page);
    };
  }, [follows, bfcacheId, refresh]);
  useEffect(() => {
    const ticks = ticksInRefreshRef.current;
    ticksInRefreshRef.current = isRefreshing ? ownWrites.savedTicks() : null;
    if (follows && !isRefreshing && ticks !== null) refreshTickPage(tickPage(bfcacheId), ticks);
  }, [follows, bfcacheId, isRefreshing]);
}

/**
 * The route-refresh member of the live-view family: server-rendered surfaces
 * reload the route when one of their tables changes. Debounce is the shared
 * REALTIME_DEBOUNCE_MS — there is deliberately no per-surface knob. While any
 * Dialog/AlertDialog/Sheet is open, a route render is pending, or the user
 * drags or types (lib/ui/interaction-hold.ts), refreshes wait so they cannot
 * interrupt that work. One catch-up runs when enabled and idle.
 * For narrower client refetches use `useLiveView` (hooks/use-live-view.ts).
 */
export function useRealtimeRouterRefresh({
  tables,
  enabled = true,
  eventFilter,
}: UseRealtimeRouterRefreshOptions): () => void {
  const { refresh, isPending } = useRouterRefresh();
  const subscribe = useRealtimeSubscribe();
  const schedulerRef = useRef<TrailingScheduler | null>(null);
  const queuedEvents = useRef<Array<RealtimeChangeEvent | undefined>>([]);
  // A queued refresh is a busy signal; one parked behind a dialog or a running render is not.
  const [queuedHolder] = useState(() => Symbol('queued route refresh'));

  const anyDialogOpen = useAnyDialogOpen();
  const suspended = anyDialogOpen || isPending || !enabled;
  const suspendedRef = useRef(suspended);
  const pendingWhileSuspendedRef = useHeldReadFlag();
  const enabledRef = useRef(enabled);
  const eventFilterRef = useRef(eventFilter);

  useEffect(() => {
    enabledRef.current = enabled;
    eventFilterRef.current = eventFilter;
  });

  const scheduleRefresh = useCallback(
    (event?: RealtimeChangeEvent) => {
      if (!enabledRef.current || (event && !shouldScheduleRealtimeRefresh(event, eventFilterRef.current))) {
        return;
      }
      // The echo of this tab's own save: the save's response already rendered the route, or the
      // list that saved a tick already shows its row.
      // An echo that beats the response waits for the save and is judged again then.
      if (event && ownWrites.heldForSave(event, () => scheduleRefresh(event))) return;
      if (event && ownWrites.covers(event)) return;

      if (suspendedRef.current || liveUpdatesHeld()) {
        pendingWhileSuspendedRef.current = true;
        return;
      }

      queuedEvents.current.push(event);
      // Shared debounce with a bounded maximum deferral.
      schedulerRef.current ??= createTrailingScheduler({
        delayMs: REALTIME_DEBOUNCE_MS,
        maxWaitMs: REALTIME_MAX_DEFER_MS,
        run: () => {
          markRouteRefresh(queuedHolder, false);
          // The answer may have arrived during the debounce. Never wait for it:
          // Next can start the GET while the action result is still streaming.
          const batch = queuedEvents.current.splice(0);
          if (batch.every((change) => change && ownWrites.covers(change))) return;
          countRealtimeRefresh();
          refresh();
        },
      });
      markRouteRefresh(queuedHolder, true);
      schedulerRef.current.schedule();
    },
    [refresh, queuedHolder, pendingWhileSuspendedRef],
  );

  const holdBoundary = useCallback(
    (held: boolean) => {
      if (held) {
        // Preserve queued work until the current interaction or render settles.
        queuedEvents.current = [];
        if (schedulerRef.current?.cancel()) pendingWhileSuspendedRef.current = true;
        markRouteRefresh(queuedHolder, false);
        return;
      }
      if (suspendedRef.current || liveUpdatesHeld() || !pendingWhileSuspendedRef.current) return;
      pendingWhileSuspendedRef.current = false;
      scheduleRefresh();
    },
    [scheduleRefresh, queuedHolder, pendingWhileSuspendedRef],
  );
  useEffect(() => {
    suspendedRef.current = suspended;
    holdBoundary(suspended);
  }, [suspended, holdBoundary]);
  useLiveUpdateHoldChanges(holdBoundary);

  useEffect(() => {
    return () => {
      // An event held for a running save is released after unmount; it must schedule nothing.
      enabledRef.current = false;
      queuedEvents.current = [];
      schedulerRef.current?.cancel();
      markRouteRefresh(queuedHolder, false);
    };
  }, [queuedHolder]);

  // After the effect that enables the hook again, so a shown page may schedule.
  useTicksSinceLeft(enabled && tables.some((table) => TICK_TABLES.has(table)), isPending, scheduleRefresh);

  // Server-rendered surfaces always show server data.
  useRealtimeTables({ subscribe, tables, enabled, serverData: true, onEvent: scheduleRefresh });
  return scheduleRefresh;
}
