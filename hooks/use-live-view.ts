'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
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
import { logError } from '@/lib/logging';
import { createLiveReads, type LiveReadRequest, type LiveReads } from '@/lib/realtime/live-reads';
import { createReadCauses, type ReadCauses } from '@/lib/realtime/read-cause';
import type { SaveEchoes } from '@/lib/realtime/save-echoes';
import { isOlderThanOwnTick } from '@/lib/realtime/tick-pages';
import { createTrailingScheduler } from '@/lib/realtime/scheduler';
import { useAnyDialogOpen } from '@/components/ui/open-dialog-context';
import { liveUpdatesHeld, useLiveUpdateHoldChanges } from '@/lib/ui/interaction-hold';
import { useHeldReadFlag, useLiveReadMarker, type LiveReadMarker } from '@/lib/ui/route-refresh-signal';
import { useRealtimeTables } from '@/hooks/use-realtime-tables';

/**
 * The live-view primitive (client freshness contract,
 * docs/technical/realtime-and-caching.md). One hook owns the whole refetch
 * discipline that every live surface previously hand-rolled:
 *
 * - Subscription consumption for a table list through the central provider
 *   (which also delivers the coalesced focus/visibility catch-up as
 *   synthetic events — no surface registers its own listeners).
 * - One shared debounce at REALTIME_DEBOUNCE_MS across all tables of the
 *   surface, so a cross-table burst lands as a single read.
 * - Ordered reads (lib/realtime/live-reads.ts): a read for the inputs of the
 *   read in flight waits for it and runs once after it, so the server never
 *   drops work it started and every save costs the same reads. A read for
 *   other inputs (`readKey`), or a `replace`, aborts the one in flight. A
 *   reader returns its result and writes nothing: `onCommit` applies what it
 *   learned beyond its data only when the result commits. Data, `isStale` and
 *   `error` follow the newest committed read; an older result never
 *   overwrites a newer one.
 * - Keep-last-known: a failed read keeps the previous data and marks the
 *   surface stale instead of clearing it.
 * - Dialog suspension: while any overlay is open (or `suspend` is true),
 *   events queue instead of refetching; exactly one catch-up read fires when
 *   the suspension ends. A drag or typing holds them the same way
 *   (lib/ui/interaction-hold.ts), without a render.
 *
 * Events are invalidation signals: `read` is the authority, payload content
 * is only ever inspected inside `eventFilter` to skip irrelevant events.
 * Private deletion notifications carry only `id` and `organization_id`;
 * a filter must treat a missing column as relevant.
 */

export type LiveViewResult<T> = ({ ok: true; data: T } | { ok: false; error?: string }) & {
  /**
   * What the read learned beyond its data (a ref, a cache, a failure time), applied when the result
   * commits. A reader writes nothing itself: a dropped or aborted read still completes.
   */
  onCommit?: () => void;
};

export type UseLiveViewOptions<T> = {
  /** Tables whose events invalidate this view. */
  tables: readonly RealtimeTable[];
  /**
   * The authoritative reader: a `readInBackground` call of a kind registered in
   * lib/data/background-reads.ts, given the request's `signal`. Never a Server
   * Action: the view reads on mount, on every event and beside a save, and a
   * Server Action read would queue ahead of the user's next save.
   */
  read: (request: {
    invalidatedAt: number;
    signal: AbortSignal;
    /**
     * True when only Realtime events asked for this read. A reader that commits
     * by itself holds such a result while the user drags or types
     * (`liveUpdatesHeld`); the view reads once after the hold.
     */
    onlyEvents: boolean;
    /** Accepted row changes still awaiting a successful read. Absent or null requires a full read. */
    eventTables?: readonly RealtimeTable[] | null;
  }) => Promise<LiveViewResult<T>>;
  /**
   * Server-rendered data for the initial paint. When present, the mount read
   * is skipped (the route render just produced this data); `visitId` names the exception.
   */
  initialData?: T | undefined;
  /**
   * `useRouter().bfcacheId`, for a view that follows a checklist step (`job_instruction_items`): it
   * reads at mount when this tab saved a tick after the page's data was rendered.
   */
  visitId?: string;
  /** When false, the view neither subscribes nor reads. Default true. */
  enabled?: boolean;
  /**
   * Skips irrelevant non-synthetic events. Synthetic catch-up events bypass
   * the filter by design — after a gap, the read must run.
   */
  eventFilter?: (event: RealtimeChangeEvent) => boolean;
  /** For optimistic overlays that stay above event reads until the save's refresh covers its echo. */
  saveEchoes?: SaveEchoes;
  /**
   * Surface-specific suspension in addition to the shared dialog suspension
   * (for example an inline editor that is not a Dialog). While true, events
   * queue; one catch-up read fires when it turns false.
   */
  suspend?: boolean;
  /**
   * The read's inputs that change within one scope without a reset, such as a
   * search. A read for another `readKey` aborts the read in flight; a read
   * for the same inputs waits for it and follows once. The view publishes the
   * key with `read` in the same commit, so `read` takes the inputs from its
   * own render, never from a ref a later effect updates. Omit it when the
   * scope (`resetKey`, the component key) fixes every input.
   */
  readKey?: string;
  /**
   * Identity of the viewed scope (organization id, entity id). A change
   * discards in-flight reads and current data, then reads fresh. Prefer
   * keying the component by entity id; use this where remounting is not an
   * option (app-shell providers).
   */
  resetKey?: string | null;
};

export type LiveViewState<T> = {
  /** Last committed data; undefined until the first successful read. */
  data: T | undefined;
  /** True while no data exists yet and the view is enabled. */
  isLoading: boolean;
  /** True while a read is in flight (initial or refresh). */
  isRefreshing: boolean;
  /**
   * True when the last completed read failed: `data` is last-known. Surfaces
   * mark dependent content visibly stale and disable actions that rely on it.
   */
  isStale: boolean;
  /** Error message from the last failed read, when the reader provided one. */
  error: string | null;
  /**
   * Reads now, bypassing debounce and suspension; resolves once a read that
   * started after the call has settled, or when the view discards the request
   * first (disable, `invalidate`, a reset, unmount): then no read follows the
   * call. A read still in flight is not aborted, but its result is dropped: it
   * may predate the caller's save.
   */
  refresh: () => Promise<void>;
  /**
   * Aborts the read in flight, also for the same inputs, and reads now. For a
   * person's explicit retry: a read that may be stuck never holds it up.
   */
  replace: () => Promise<void>;
  /**
   * Discards stale reads. Views tracking save echoes keep outstanding event reads.
   * Call before applying an optimistic local mutation so a stale response
   * cannot overwrite it.
   */
  invalidate: () => void;
  /**
   * Applies an optimistic local echo (D4: a user's own action reflects
   * instantly). Call `invalidate()` first so an in-flight read cannot
   * overwrite the echo; the next event-driven read reconciles with the
   * server. Not for ordinary refetch flows — `read` stays the authority.
   */
  setData: (updater: (previous: T | undefined) => T | undefined) => void;
};

/**
 * The shared debounce with a bounded maximum deferral: a burst lands as one
 * read, a sustained stream reads at least once a second. The marker shows the
 * queued read until it runs or a suspension or reset cancels it.
 */
function createMarkedScheduler(run: () => void, marker: LiveReadMarker, echoes: SaveEchoes | undefined) {
  const batch: Array<RealtimeChangeEvent | undefined> = [];
  const scheduler = createTrailingScheduler({
    delayMs: REALTIME_DEBOUNCE_MS,
    maxWaitMs: REALTIME_MAX_DEFER_MS,
    run: () => {
      marker.queued(false);
      // A save can answer between the hold deadline and the end of the debounce.
      if (echoes && batch.splice(0).every((event) => event && echoes.covers(event))) return;
      run();
    },
  });
  return {
    schedule: (event?: RealtimeChangeEvent) => {
      if (echoes) batch.push(event);
      marker.queued(true);
      scheduler.schedule();
    },
    cancel: () => {
      batch.length = 0;
      marker.queued(false);
      return scheduler.cancel();
    },
  };
}

type ReadStateSetters<T> = {
  setData: Dispatch<SetStateAction<T | undefined>>;
  setIsRefreshing: Dispatch<SetStateAction<boolean>>;
  setIsStale: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setHasSettled: Dispatch<SetStateAction<boolean>>;
};

type DataSetters<T> = Omit<ReadStateSetters<T>, 'setIsRefreshing'>;

/** The view's reads: each committed result sets data or keeps it marked stale. */
function createViewReads<T>(
  refs: {
    readRef: RefObject<UseLiveViewOptions<T>['read']>;
    readKeyRef: RefObject<string>;
    invalidatedAtRef: RefObject<number>;
    hasDataRef: RefObject<boolean>;
    suspendedRef: RefObject<boolean>;
    pendingWhileSuspendedRef: RefObject<boolean>;
  },
  liveRead: LiveReadMarker,
  setters: ReadStateSetters<T>,
  causes: ReadCauses,
): LiveReads {
  const { readRef, readKeyRef, invalidatedAtRef, hasDataRef, suspendedRef, pendingWhileSuspendedRef } = refs;
  const { setData, setIsRefreshing, setIsStale, setError, setHasSettled } = setters;
  return createLiveReads<LiveViewResult<T>>({
    read: (signal, onlyEvents) => {
      // A join catch-up's fetch says so (lib/realtime/read-cause.ts); the read itself is unchanged.
      const eventTables = causes.started(signal, onlyEvents);
      return readRef.current({ invalidatedAt: invalidatedAtRef.current, signal, onlyEvents, eventTables });
    },
    readKey: () => readKeyRef.current,
    reading: (on) => {
      liveRead.reading(on);
      setIsRefreshing(on);
    },
    commit: (result) => {
      result.onCommit?.();
      if (result.ok) {
        causes.committed();
        hasDataRef.current = true;
        setData(result.data);
        setIsStale(false);
        setError(null);
      } else {
        // Keep-last-known: existing data stays visible, marked stale.
        setIsStale(hasDataRef.current);
        setError(result.error ?? null);
      }
      setHasSettled(true);
    },
    fail: (readError) => {
      logError('live_view.read_failed', readError);
      setIsStale(hasDataRef.current);
      // A thrown read carries no structured reason; clear any previous one so
      // surfaces fall back to their own generic message instead of rendering
      // an outdated error.
      setError(null);
      setHasSettled(true);
    },
    // A result only events asked for waits while the user drags or types: one catch-up read follows.
    holdEventResult: () => {
      if (!liveUpdatesHeld()) return false;
      pendingWhileSuspendedRef.current = true;
      return true;
    },
    // An event's follow-up during a suspension becomes the one catch-up read after it.
    holdFollowUp: () => {
      if (!suspendedRef.current && !liveUpdatesHeld()) return false;
      pendingWhileSuspendedRef.current = true;
      return true;
    },
  });
}

/**
 * What the reset effect does on this run. `initialData` only suppresses the
 * very first read; a resetKey change always reads fresh.
 */
function nextResetStep(
  lastResetKeyRef: RefObject<string | null | undefined>,
  resetKey: string | null,
  hasInitialData: boolean,
): 'reset' | 'skip' | 'read' {
  const isFirstRun = lastResetKeyRef.current === undefined;
  const resetChanged = !isFirstRun && lastResetKeyRef.current !== resetKey;
  lastResetKeyRef.current = resetKey;
  if (resetChanged) return 'reset';
  return isFirstRun && hasInitialData ? 'skip' : 'read';
}

/** A scope change drops the data and its status; the next read starts from loading. */
function discardViewData<T>(hasDataRef: RefObject<boolean>, setters: DataSetters<T>): void {
  hasDataRef.current = false;
  setters.setData(undefined);
  setters.setIsStale(false);
  setters.setError(null);
  setters.setHasSettled(false);
}

/** The optimistic local echo: new data, settled and fresh. */
function applyLocalEcho<T>(
  updater: (previous: T | undefined) => T | undefined,
  hasDataRef: RefObject<boolean>,
  setters: DataSetters<T>,
): void {
  setters.setData((previous) => {
    const next = updater(previous);
    hasDataRef.current = next !== undefined;
    return next;
  });
  setters.setIsStale(false);
  setters.setError(null);
  setters.setHasSettled(true);
}

/** Callbacks that never change identity read the latest reader, inputs, filter and enabled flag. */
function useLatestOptions<T>(
  refs: {
    readRef: RefObject<UseLiveViewOptions<T>['read']>;
    readKeyRef: RefObject<string>;
    eventFilterRef: RefObject<UseLiveViewOptions<T>['eventFilter']>;
    enabledRef: RefObject<boolean>;
  },
  options: {
    read: UseLiveViewOptions<T>['read'];
    readKey: string;
    eventFilter: UseLiveViewOptions<T>['eventFilter'];
    enabled: boolean;
  },
): void {
  const { readRef, readKeyRef, eventFilterRef, enabledRef } = refs;
  const { read, readKey, eventFilter, enabled } = options;
  // In the commit itself, and together: a read for the previous inputs that settles before passive
  // effects run must already see the new key, and a read started then must run the reader for it.
  useLayoutEffect(() => {
    readRef.current = read;
    readKeyRef.current = readKey;
  });
  useEffect(() => {
    eventFilterRef.current = eventFilter;
    enabledRef.current = enabled;
  });
}

type SchedulingRefs = {
  enabledRef: RefObject<boolean>;
  invalidatedAtRef: RefObject<number>;
  suspendedRef: RefObject<boolean>;
  pendingWhileSuspendedRef: RefObject<boolean>;
  schedulerRef: RefObject<ReturnType<typeof createMarkedScheduler> | null>;
  eventFilterRef: RefObject<((event: RealtimeChangeEvent) => boolean) | undefined>;
};

type SchedulingInputs = {
  runRead: (kind: LiveReadRequest) => Promise<void>;
  causes: ReadCauses;
  liveRead: LiveReadMarker;
  clearTimer: () => void;
  suspended: boolean;
};

type SubscriptionInputs = {
  subscribe: ReturnType<typeof useRealtimeSubscribe>;
  tables: readonly RealtimeTable[];
  enabled: boolean;
  serverData: boolean;
  saveEchoes: SaveEchoes | undefined;
  resetKey: string | null;
};

/**
 * Events schedule one debounced read through the shared scheduler. While
 * suspended they queue; leaving the suspension fires exactly one catch-up read.
 */
function useEventReads(
  refs: SchedulingRefs,
  inputs: SchedulingInputs,
  subscription: SubscriptionInputs,
): void {
  const {
    enabledRef,
    invalidatedAtRef,
    suspendedRef,
    pendingWhileSuspendedRef,
    schedulerRef,
    eventFilterRef,
  } = refs;
  const { runRead, causes, liveRead, clearTimer, suspended } = inputs;
  const { subscribe, tables, enabled, serverData, saveEchoes, resetKey } = subscription;
  // A held event can outlive its subscription. Never schedule it in a later scope.
  const scope = useRef(0);
  useEffect(() => {
    return () => {
      scope.current += 1;
      schedulerRef.current?.cancel();
      schedulerRef.current = null;
    };
  }, [enabled, resetKey, saveEchoes, schedulerRef]);

  const scheduleRead = useCallback(
    (event?: RealtimeChangeEvent) => {
      if (!enabledRef.current) return;
      if (event) invalidatedAtRef.current = performance.now();
      if (suspendedRef.current || liveUpdatesHeld()) {
        pendingWhileSuspendedRef.current = true;
        return;
      }
      schedulerRef.current ??= createMarkedScheduler(() => void runRead('event'), liveRead, saveEchoes);
      schedulerRef.current.schedule(event);
    },
    [
      runRead,
      pendingWhileSuspendedRef,
      liveRead,
      enabledRef,
      invalidatedAtRef,
      suspendedRef,
      schedulerRef,
      saveEchoes,
    ],
  );

  // Suspension boundary: entering drops a pending timer into the queue flag;
  // leaving fires exactly one catch-up read, once no drag or typing holds it.
  const holdBoundary = useCallback(
    (held: boolean) => {
      if (held) {
        if (schedulerRef.current?.cancel()) pendingWhileSuspendedRef.current = true;
        return;
      }
      if (suspendedRef.current || liveUpdatesHeld() || !pendingWhileSuspendedRef.current) return;
      pendingWhileSuspendedRef.current = false;
      causes.held();
      scheduleRead();
    },
    [scheduleRead, causes, pendingWhileSuspendedRef, suspendedRef, schedulerRef],
  );
  useEffect(() => {
    suspendedRef.current = suspended;
    holdBoundary(suspended);
  }, [suspended, clearTimer, holdBoundary, suspendedRef]);
  useLiveUpdateHoldChanges(holdBoundary);

  useRealtimeTables({
    subscribe,
    tables,
    enabled,
    serverData,
    onEvent: (event: RealtimeChangeEvent) => {
      if (!shouldScheduleRealtimeRefresh(event, eventFilterRef.current)) return;
      const arrival = scope.current;
      const judge = () => {
        if (arrival !== scope.current || saveEchoes?.covers(event)) return;
        causes.scheduled(event);
        scheduleRead(event);
      };
      if (!saveEchoes?.heldForSave(event, judge)) judge();
    },
  });
}

/**
 * Leaving a scope (disable, reset, unmount) discards its reads; `refresh` and
 * `replace` read now, bypassing the debounce and the suspension.
 */
function useScopeTeardown(
  pendingWhileSuspendedRef: RefObject<boolean>,
  actions: { discard: () => void; runRead: (kind: LiveReadRequest) => Promise<void> },
  scope: { enabled: boolean; resetKey: string | null },
): (kind: 'refresh' | 'replace') => Promise<void> {
  const { discard, runRead } = actions;
  const { enabled, resetKey } = scope;

  useEffect(() => discard, [discard, enabled, resetKey]);

  return useCallback(
    async (kind: 'refresh' | 'replace') => {
      pendingWhileSuspendedRef.current = false;
      await runRead(kind);
    },
    [runRead, pendingWhileSuspendedRef],
  );
}

/** The returned view keeps its identity until a value in it changes. */
function useViewState<T>(
  state: Pick<LiveViewState<T>, 'data' | 'isStale' | 'error'> & {
    enabled: boolean;
    hasSettled: boolean;
    isRefreshing: boolean;
  },
  actions: Pick<LiveViewState<T>, 'refresh' | 'replace' | 'invalidate'> & {
    setDataExternally: LiveViewState<T>['setData'];
  },
): LiveViewState<T> {
  const { data, enabled, hasSettled, isRefreshing, isStale, error } = state;
  const { refresh, replace, invalidate, setDataExternally } = actions;
  return useMemo<LiveViewState<T>>(
    () => ({
      data,
      isLoading: enabled && !hasSettled,
      isRefreshing: enabled && isRefreshing,
      isStale,
      error,
      refresh,
      replace,
      invalidate,
      setData: setDataExternally,
    }),
    [
      data,
      enabled,
      hasSettled,
      isRefreshing,
      isStale,
      error,
      refresh,
      replace,
      invalidate,
      setDataExternally,
    ],
  );
}

export function useLiveView<T>(options: UseLiveViewOptions<T>): LiveViewState<T> {
  const { tables, read, initialData, eventFilter, enabled = true, suspend = false } = options;
  const { readKey = '', resetKey = null, visitId, saveEchoes } = options;

  const subscribe = useRealtimeSubscribe();
  const anyDialogOpen = useAnyDialogOpen();

  const [data, setData] = useState<T | undefined>(initialData);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const suspended = anyDialogOpen || suspend;
  const [isStale, setIsStale] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Settled means at least one read completed (or server data made a read
  // unnecessary): isLoading must not stay true after a failed first read.
  const [hasSettled, setHasSettled] = useState(initialData !== undefined);

  const schedulerRef = useRef<ReturnType<typeof createMarkedScheduler> | null>(null);
  const pendingWhileSuspendedRef = useHeldReadFlag();
  const liveRead = useLiveReadMarker();
  const suspendedRef = useRef(suspended);
  const readRef = useRef(read);
  const readKeyRef = useRef(readKey);
  const eventFilterRef = useRef(eventFilter);
  const hasDataRef = useRef(initialData !== undefined);
  const enabledRef = useRef(enabled);
  const invalidatedAtRef = useRef(0);
  const [causes] = useState(createReadCauses);
  const [reads] = useState(() =>
    createViewReads(
      { readRef, readKeyRef, invalidatedAtRef, hasDataRef, suspendedRef, pendingWhileSuspendedRef },
      liveRead,
      { setData, setIsRefreshing, setIsStale, setError, setHasSettled },
      causes,
    ),
  );

  useLatestOptions(
    { readRef, readKeyRef, eventFilterRef, enabledRef },
    { read, readKey, eventFilter, enabled },
  );

  const clearTimer = useCallback(() => {
    schedulerRef.current?.cancel();
  }, []);

  /** The read in flight, its follow-up and a queued event read are dropped; none commits. */
  const discard = useCallback(() => {
    reads.discard();
    clearTimer();
  }, [reads, clearTimer]);

  // An uncovered event still needs its queued read even if a save refreshes the view.
  const runRead = useCallback(
    async (kind: LiveReadRequest) => {
      if (!enabledRef.current) return;
      await reads.request(kind);
    },
    [reads],
  );

  useEventReads(
    { enabledRef, invalidatedAtRef, suspendedRef, pendingWhileSuspendedRef, schedulerRef, eventFilterRef },
    { runRead, causes, liveRead, clearTimer, suspended },
    { subscribe, tables, enabled, serverData: initialData !== undefined, saveEchoes, resetKey },
  );

  // Initial read, reset handling, and enable transitions.
  const lastResetKeyRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!enabled) return;
    const step = nextResetStep(lastResetKeyRef, resetKey, initialData !== undefined);
    if (step === 'reset') {
      discard();
      pendingWhileSuspendedRef.current = false;
      discardViewData(hasDataRef, { setData, setIsStale, setError, setHasSettled });
    }
    // A tick renders no page, so Back can mount a page from data older than one this tab saved.
    const isOlderThanTick = visitId !== undefined && isOlderThanOwnTick(visitId);
    if (step !== 'skip' || isOlderThanTick) void runRead('refresh');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- initialData and visitId are mount-time data only (freshness contract rule 3)
  }, [enabled, resetKey, discard, runRead]);

  const readNow = useScopeTeardown(pendingWhileSuspendedRef, { discard, runRead }, { enabled, resetKey });
  const refresh = useCallback(() => readNow('refresh'), [readNow]);
  const replace = useCallback(() => readNow('replace'), [readNow]);

  const setDataExternally = useCallback(
    (updater: (previous: T | undefined) => T | undefined) =>
      applyLocalEcho(updater, hasDataRef, { setData, setIsStale, setError, setHasSettled }),
    [],
  );

  return useViewState(
    { data, enabled, hasSettled, isRefreshing, isStale, error },
    // The next save must preserve queued and outstanding event reads until this view leaves.
    { refresh, replace, invalidate: saveEchoes ? reads.invalidate : discard, setDataExternally },
  );
}
