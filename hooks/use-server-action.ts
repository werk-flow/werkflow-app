'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useOptionalBanner } from '@/components/ui/banner';
import { ownWrites } from '@/lib/realtime/own-writes';
import { DEFAULT_WAIT_LINE, startWaitLine } from '@/lib/ui/wait-ladder';

type TaskWithWaitLine = (endWaitLine: () => void) => Promise<void>;

/**
 * Shared pending gate for a surface with several server-action flows: `run`
 * executes any async task and `isPending` is true while at least one runs.
 * Tasks are deliberately NOT mutually exclusive — independent flows (a
 * detail fetch while another action settles) must all run, exactly like the
 * separate `useTransition`s this replaces; double-submit protection comes
 * from the buttons the flag disables.
 */
export function usePendingTask(options: { waitLine?: string } = {}): {
  run: (task: () => Promise<void>) => Promise<void>;
  /** End just this task's wait line before showing its result while navigation is pending. */
  runWithWaitLine: (task: TaskWithWaitLine) => Promise<void>;
  isPending: boolean;
} {
  const { run: runWithWaitLine, isPending } = useActionRunner(
    async (endWaitLine, task: TaskWithWaitLine) => task(endWaitLine),
    options,
  );
  const run = useCallback((task: () => Promise<void>) => runWithWaitLine(() => task()), [runWithWaitLine]);
  return { run, runWithWaitLine, isPending };
}

/** What a leave answers its run with, so the run can tell it from an action's answer. */
const PAGE_LEFT = Symbol('page left');
/** The runs that left a page and wait for a page to be shown again. */
let endLeaves: Array<() => void> = [];

/**
 * The last step of a task that leaves the page (`loadDocument`, a
 * `router.push` to another route): the owner hook stays pending while the page
 * leaves, so the control cannot be used twice. Next keeps a left page mounted
 * but hidden (`cacheComponents`) and Back shows it with its state; the run
 * ends then, so its control works again. A press that creates a record takes
 * a new attempt key before it leaves, or the next press opens that record
 * again. End a task with `return untilPageLeaves()`: `run` then never answers
 * its caller. After an `await` the task goes on once the page is shown again.
 */
export function untilPageLeaves(): Promise<never> {
  return new Promise<never>((resolve) => {
    // `never` keeps callers from reading an answer; only the owner hook sees this one.
    endLeaves.push(() => void Reflect.apply(resolve, undefined, [PAGE_LEFT]));
  });
}

/** A page is shown again: whatever left a page before has left it. */
function pageShownAgain(): void {
  const ended = endLeaves;
  endLeaves = [];
  for (const end of ended) end();
}

/**
 * Pending-state helper for server actions (docs/technical/realtime-and-caching.md#add-a-mutation).
 * `isPending` binds to the awaited server call and nothing else — never to a
 * router transition: a router-entangled `useTransition` keeps controls
 * disabled after unrelated Realtime refreshes. ESLint bans async
 * `startTransition` callbacks in product code so this is the one submit path.
 *
 * Concurrent calls all run and each settles independently (`isPending` while
 * any is in flight): programmatic invocations — an effect-driven fetch, a
 * queued follow-up — must never be silently dropped. Double-submit
 * protection is the disabled state the flag drives, matching the
 * `useTransition` semantics this replaces. Errors propagate to the caller
 * after the pending count settles.
 * The hook never suppresses overlapping calls: suppression silently drops
 * programmatic flows.
 */
export type ServerActionPhase = 'idle' | 'pending' | 'settling';

type ActionOptions<Result> = {
  settle?: (result: Result) => Promise<unknown>;
  /** What is happening, in German, for a run past five seconds. */
  waitLine?: string;
};

/**
 * `settle` (optional) names the read that makes the surface authoritative
 * again after the action resolves: a `useLiveView` refresh, or a promise that
 * resolves when refreshed server props arrive. `run` still returns as soon
 * as the action does, so a dialog closes immediately; `isSettling` stays true
 * until the settle read finishes, and the landing surface shows that window
 * with an inline indicator instead of a skeleton.
 * A settle failure never rejects `run`; the live view owns that error.
 *
 * The wait ladder (lib/ui/wait-ladder.ts): a run still going after five
 * seconds shows `waitLine` as a progress banner, unless a progress banner
 * already says what is happening; the answer removes it at once.
 */
export function useServerAction<Args extends readonly unknown[], Result>(
  action: (...args: Args) => Promise<Result>,
  options: ActionOptions<Result> = {},
) {
  return useActionRunner<Args, Result>((_, ...args) => action(...args), options);
}

function useActionRunner<Args extends readonly unknown[], Result>(
  action: (endWaitLine: () => void, ...args: Args) => Promise<Result>,
  options: ActionOptions<Result>,
): {
  run: (...args: Args) => Promise<Result>;
  isPending: boolean;
  isSettling: boolean;
  phase: ServerActionPhase;
} {
  const [pendingCount, setPendingCount] = useState(0);
  const [settlingCount, setSettlingCount] = useState(0);
  const mountedRef = useRef(true);
  const wasShownRef = useRef(false);
  const actionRef = useRef(action);
  const settleRef = useRef(options.settle);
  const waitLineRef = useRef(options.waitLine ?? DEFAULT_WAIT_LINE);
  // A ref, so `run` keeps one identity for the hook's whole life.
  const bannerRef = useRef(useOptionalBanner());
  const waitLinesRef = useRef(new Set<() => void>());

  useEffect(() => {
    actionRef.current = action;
    settleRef.current = options.settle;
    waitLineRef.current = options.waitLine ?? DEFAULT_WAIT_LINE;
  });

  useEffect(() => {
    mountedRef.current = true;
    // An effect that runs a second time belongs to a page that was hidden and is shown again.
    if (wasShownRef.current) pageShownAgain();
    wasShownRef.current = true;
    // The Set is created once and never replaced; the cleanup ends its lines.
    const waitLines = waitLinesRef.current;
    return () => {
      mountedRef.current = false;
      for (const end of waitLines) end();
      waitLines.clear();
    };
  }, []);

  const run = useCallback(async (...args: Args): Promise<Result> => {
    setPendingCount((count) => count + 1);
    const endWaitLine = startWaitLine(
      () =>
        bannerRef.current?.showBannerHandle({
          variant: 'progress',
          message: waitLineRef.current,
          yieldsToProgress: true,
        }).dispose ?? (() => undefined),
    );
    waitLinesRef.current.add(endWaitLine);
    let result: Result;
    try {
      result = await ownWrites.track(actionRef.current(endWaitLine, ...args));
    } finally {
      waitLinesRef.current.delete(endWaitLine);
      endWaitLine();
      // Also while the page is hidden: it keeps its state, and Back would show the run as pending.
      setPendingCount((count) => count - 1);
    }
    if (Object.is(result, PAGE_LEFT)) return new Promise<never>(() => undefined);
    const settle = settleRef.current;
    if (settle && mountedRef.current) {
      setSettlingCount((count) => count + 1);
      void settle(result)
        // eslint-disable-next-line no-restricted-syntax -- the settle read reports its own failure; here only the indicator has to end
        .catch(() => undefined)
        .finally(() => {
          setSettlingCount((count) => count - 1);
        });
    }
    return result;
  }, []);

  const isPending = pendingCount > 0;
  const isSettling = settlingCount > 0;
  return {
    run,
    isPending,
    isSettling,
    phase: isPending ? 'pending' : isSettling ? 'settling' : 'idle',
  };
}
