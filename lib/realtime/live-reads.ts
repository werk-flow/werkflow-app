/**
 * Read coordination of one live view (hooks/use-live-view.ts). At most one
 * read runs whose result may still commit, so results commit in request order
 * and an older result never overwrites a newer one.
 *
 * - A request for the inputs of the read in flight does not abort it: the
 *   server finishes the work it started, and exactly one follow-up read runs
 *   when it settles. Requests made meanwhile join that follow-up.
 * - An event request lets the read in flight commit: its data is newer than
 *   the shown data, and a stream of events cannot starve the view.
 * - A refresh request drops the result of the read in flight: that read may
 *   have started before the save the refresh follows, and must not show the
 *   state before it.
 * - A request for other inputs (`readKey`) aborts the read in flight and reads
 *   at once; the aborted result never commits, and the new read answers the
 *   requests the aborted read and its follow-up would have answered.
 * - A replace request does the same for the same inputs: a person's explicit
 *   retry never waits behind a read that may be stuck.
 * - A read only returns its result; whatever it learned beyond its data
 *   applies in `commit`, so a dropped or aborted read changes nothing.
 * - A follow-up only events asked for waits while the view is suspended
 *   (`holdFollowUp`): an open dialog gets its one catch-up read on close.
 * - A result only events asked for does not commit while the user drags or
 *   types (`holdEventResult`), even when its read started before: the view
 *   reads once after the hold, so nothing moves under the pointer or cursor.
 */

/**
 * Why a read is requested: a Realtime event, a caller that needs data newer
 * than now, or a person's retry that replaces the read in flight.
 */
export type LiveReadRequest = 'event' | 'refresh' | 'replace';

export type LiveReadsOptions<Result> = {
  /** Returns the result and writes nothing: `commit` applies it, and only when it may still commit. */
  /** `onlyEvents` is true when no save or retry waits for this read: its result may be held (`holdEventResult`). */
  read: (signal: AbortSignal, onlyEvents: boolean) => Promise<Result>;
  /** The inputs a read requested now reads for, such as a search. */
  readKey: () => string;
  /** True from the first read until no read runs or waits. */
  reading: (on: boolean) => void;
  commit: (result: Result) => void;
  fail: (error: unknown) => void;
  /** True when the view is suspended and keeps an event-only follow-up for its catch-up. */
  holdFollowUp: () => boolean;
  /** True when the view holds an event-only result instead of committing it, and reads once later. */
  holdEventResult: () => boolean;
};

export type LiveReads = {
  /**
   * Resolves when a read that started after this request has settled or been discarded. An event
   * request also resolves when a suspended view holds its follow-up (`holdFollowUp`): the hook
   * owns that deferred catch-up, and no caller awaits an event. Refresh and replace requests are
   * never held.
   */
  request: (kind: LiveReadRequest) => Promise<void>;
  /** An optimistic overlay keeps a current event read. A refresh still supersedes it on save. */
  invalidate: () => void;
  /** Aborts the read in flight and drops its follow-up; neither commits. */
  discard: () => void;
};

type InFlightRead = {
  controller: AbortController;
  readKey: string;
  dropResult: boolean;
  /** Only Realtime events asked for this read: no save or retry waits for its result. */
  eventOnly: boolean;
  /** Resolves the requests this read answers when it settles. */
  waiters: (() => void)[];
  followUp: PromiseWithResolvers<void> | null;
};

export function createLiveReads<Result>(options: LiveReadsOptions<Result>): LiveReads {
  let inFlight: InFlightRead | null = null;
  // An event can share a read or a follow-up with a refresh. It stays owed until the batch settles.
  let eventPending = false;

  const mayCommit = (read: InFlightRead): boolean =>
    inFlight === read && !read.dropResult && read.readKey === options.readKey();

  const answer = (waiters: (() => void)[]): void => {
    for (const resolve of waiters) resolve();
  };

  const run = async (read: InFlightRead): Promise<void> => {
    try {
      const result = await options.read(read.controller.signal, read.eventOnly);
      if (mayCommit(read) && !(read.eventOnly && options.holdEventResult())) options.commit(result);
    } catch (error) {
      if (mayCommit(read)) options.fail(error);
    }
    // An aborted read handed its waiters to the read that replaced it; a discarded one answered them.
    if (inFlight !== read) return;
    inFlight = null;
    if (!read.followUp || (!read.dropResult && options.holdFollowUp())) {
      answer(read.waiters);
      read.followUp?.resolve();
      eventPending = false;
      options.reading(false);
      return;
    }
    // A dropped result answered nobody: its requesters wait for the follow-up.
    if (read.dropResult) {
      start([...read.waiters, read.followUp.resolve], false);
      return;
    }
    // Only events join a follow-up whose read keeps its result: a refresh drops that result.
    start([read.followUp.resolve], true);
    answer(read.waiters);
  };

  /** Runs a read now for the requests it answers. */
  const start = (waiters: (() => void)[], eventOnly: boolean): void => {
    const read: InFlightRead = {
      controller: new AbortController(),
      readKey: options.readKey(),
      dropResult: false,
      eventOnly,
      waiters,
      followUp: null,
    };
    inFlight = read;
    options.reading(true);
    void run(read);
  };

  const discard = (keepEvents: boolean): void => {
    const current = inFlight;
    // The overlay protects pending rows. A queued refresh or a newer event needs a fresh result.
    if (keepEvents && current?.eventOnly && !current.followUp) return;
    inFlight = null;
    current?.controller.abort();
    if (current) answer(current.waiters);
    current?.followUp?.resolve();
    if (keepEvents && eventPending && !options.holdFollowUp()) return start([], true);
    eventPending = false;
    options.reading(false);
  };

  return {
    request: (kind) => {
      if (kind === 'event') eventPending = true;
      const current = inFlight;
      if (current && kind !== 'replace' && current.readKey === options.readKey()) {
        if (kind === 'refresh') current.dropResult = true;
        current.followUp ??= Promise.withResolvers<void>();
        return current.followUp.promise;
      }
      // Other inputs, or a replace: the read in flight answers nothing any more, so the new read
      // answers its requesters and those of its follow-up.
      const { promise, resolve } = Promise.withResolvers<void>();
      const waiters = [resolve];
      if (current) {
        current.controller.abort();
        waiters.push(...current.waiters);
        if (current.followUp) waiters.push(current.followUp.resolve);
      }
      start(waiters, kind === 'event' && (!current || (current.eventOnly && !current.dropResult)));
      return promise;
    },
    invalidate: () => discard(true),
    discard: () => discard(false),
  };
}
