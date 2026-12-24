import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { advanceShownClock, NOTHING_SHOWN, type ShownClock } from '@werkflow/domain/shown-clock-rule';
import { outboxWithClock } from '@werkflow/domain/time-outbox';
import type { createFieldSyncClient } from '@/api/field-sync-client';
import { readOwnClock } from '@/clock/own-clock';
import { NO_WIPE_SIGNAL, type ClockTap, type createOutbox } from '@/outbox/outbox';
import type { OutboxStore } from '@/outbox/outbox-store';
import type { createUnsentTime } from '@/outbox/unsent-time';
import type { createPhoneClock } from '@/session/phone-clock';
import type { AppSession } from '@/session/session';

export type ClockState = {
  /** What the clock shows, by the rule both apps share. */
  readonly shown: ShownClock;
  /** An action may start: the shown clock is one the phone can go on from. */
  readonly ready: boolean;
  /** Nobody could say what the clock is, and nothing the phone holds stands in for it. */
  readonly failed: boolean;
  /** A tap the phone's store did not take. It keeps its time until it is saved. */
  readonly unsaved: ClockTap | null;
  /**
   * Whether this phone's own clock is wrong. With signal the server refuses each of its taps, so none is
   * offered until an answer finds the clock right. Without signal the phone cannot learn that it was set
   * right, so taps go on.
   */
  readonly wrongClock: 'refused' | 'unproven' | null;
};

/**
 * How long a start with bad signal holds the clock's buttons back. Then a tap goes on from the clock the
 * phone kept, as without signal: a server that knows better stops it, and the person hears why.
 */
const PATIENCE_MS = 3000;

/** The clock the server answered, and when its read started: by the phone's clock and by `performance.now()`. */
type Confirmed = { state: LiveClockState; readAt: Date; from: number };

type Facts = {
  /** Null before the server's first answer. */
  server: Confirmed | null;
  /** What came of the last read; null while none ended. */
  answer: 'ok' | 'failed' | 'offline' | null;
  /** When the last read that failed with signal started, by `performance.now()`. */
  failedFrom: number;
  /** Whether the start still waits for the server's first answer. */
  patient: boolean;
};
const START: Facts = { server: null, answer: null, failedFrom: -1, patient: true };

/** A session the phone's outbox can neither go on with nor end: it is unusually long, or from before the activities. */
export const needsReview = ({ recoveryReason, legacyOpen }: LiveClockState): boolean =>
  recoveryReason !== null || legacyOpen;

/**
 * The clock of the signed-in person (decision 0010, "what the clock shows while the connection
 * changes"). It reads the server's clock after each confirmed check and once sent time is recorded, and
 * keeps the last one on the phone for a start without signal. A tap goes into the outbox, never past it.
 */
export function createClock({
  session,
  request,
  checkAccess,
  store,
  outbox,
  unsent,
  phoneClock,
}: {
  session: AppSession;
  request: ReturnType<typeof createFieldSyncClient>['request'];
  checkAccess: () => Promise<void>;
  store: OutboxStore;
  outbox: Pick<ReturnType<typeof createOutbox>, 'tap' | 'save'>;
  unsent: Pick<ReturnType<typeof createUnsentTime>, 'state' | 'subscribe' | 'settled' | 'refresh'>;
  phoneClock: Pick<ReturnType<typeof createPhoneClock>, 'isWrong' | 'subscribe'>;
}) {
  let state: ClockState = {
    shown: NOTHING_SHOWN.shown,
    ready: false,
    failed: false,
    unsaved: null,
    wrongClock: null,
  };
  let memory = NOTHING_SHOWN;
  let facts = START;
  let scope: string | null = null;
  let seen: unknown;
  /** Whether the last request reached the server. */
  let online = true;
  let unsaved: ClockTap | null = null;
  let acting = false;
  /** Counts the reads. Only the latest one answers. */
  let latest = 0;
  let lastStart = -1;
  let reading: Promise<void> = Promise.resolve();
  let patience: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  /** Another person or organization starts with nothing of the former one's. */
  function adopt(): void {
    const binding = session.binding();
    const next =
      binding?.organizationId == null
        ? null
        : [binding.userId, binding.organizationId, binding.generation].join(':');
    if (next === scope) return;
    scope = next;
    facts = START;
    unsaved = null;
    acting = false;
    latest += 1;
    clearTimeout(patience);
    if (next !== null) patience = setTimeout(() => learn({ patient: false }), PATIENCE_MS);
  }
  function learn(change: Partial<Facts>): void {
    facts = { ...facts, ...change };
    update();
  }

  function wrongClock(): ClockState['wrongClock'] {
    if (!phoneClock.isWrong()) return null;
    return online ? 'refused' : 'unproven';
  }

  /** The clock the server last confirmed. Before its first answer the one this phone kept. */
  const confirmed = (): LiveClockState | null => facts.server?.state ?? unsent.state().kept;

  /** Shows what the phone knows now, and asks the server once more where the shown clock waits for it. */
  function update(): void {
    adopt();
    const { view, answeredAt, failed: storeFailed } = unsent.state();
    const { server, answer, failedFrom, patient } = facts;
    const known = confirmed();
    memory = advanceShownClock(memory, {
      server: known,
      serverFrom: server?.from ?? -1,
      failedFrom,
      device: view,
      deviceFrom: answeredAt ?? -1,
      keptEcho: null,
      checkingDevice: answeredAt === null && !storeFailed,
      online,
      scope,
    });
    const { shown } = memory;
    const onDevice = view?.status === 'pending';
    const failed =
      scope !== null &&
      (shown.readFailed ||
        (!onDevice && !shown.settling && (answer === 'failed' || (answer !== null && !known))));
    const next: ClockState = {
      shown,
      ready:
        shown.state !== null &&
        answeredAt !== null &&
        !shown.actionsWait &&
        !failed &&
        (answer !== null || onDevice || !patient) &&
        !acting &&
        !unsaved &&
        !session.isOutdated() &&
        wrongClock() !== 'refused',
      failed,
      unsaved,
      wrongClock: wrongClock(),
    };
    if (
      next.shown !== state.shown ||
      next.ready !== state.ready ||
      next.failed !== state.failed ||
      next.unsaved !== state.unsaved ||
      next.wrongClock !== state.wrongClock
    ) {
      state = next;
      for (const listener of listeners) listener();
    }
    if (memory.settledAt !== null && online && lastStart < memory.settledAt) void read();
  }

  function read(): Promise<void> {
    reading = ask();
    return reading;
  }
  async function ask(): Promise<void> {
    const binding = session.binding();
    if (!binding || binding.organizationId === null || session.visit() === null) return;
    const owner = { userId: binding.userId, organizationId: binding.organizationId };
    const from = performance.now();
    const readAt = new Date();
    const turn = (latest += 1);
    lastStart = from;
    const answer = await readOwnClock(request, binding);
    if (turn !== latest || !session.isLive(binding) || answer.kind === 'ended') return;
    if (answer.kind === 'offline') return learn({ answer: 'offline' });
    if (answer.kind !== 'ok') return learn({ answer: 'failed', failedFrom: from });
    learn({ answer: 'ok', server: { state: answer.value, readAt, from } });
    // The next start without signal then shows an older clock, or none.
    await store
      .change(owner, (current) =>
        outboxWithClock(current, owner, { state: answer.value, readAt }, NO_WIPE_SIGNAL),
      )
      .catch(() => undefined);
  }

  function follow(): void {
    const now = session.state();
    const changed = now !== seen;
    seen = now;
    update();
    if (!changed || now.status !== 'signedIn') return;
    if (now.check === 'confirmed') void read();
    else if (now.check === 'offline') learn({ answer: 'offline' });
    else if (now.check === 'failed') learn({ answer: 'failed', failedFrom: performance.now() });
  }
  session.subscribe(follow);
  unsent.subscribe(update);
  phoneClock.subscribe(update);

  /** Saves `tap` on the phone, and answers once the clock shows it. */
  async function keep(tap: ClockTap): Promise<boolean> {
    const during = scope;
    acting = true;
    update();
    const saved = (await outbox.save(tap)) === 'on_device';
    if (saved) await unsent.settled();
    if (scope !== during) return saved;
    acting = false;
    unsaved = saved ? null : tap;
    update();
    return saved;
  }

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    state: (): ClockState => state,
    confirmed,
    /** Hears of each request whether it reached the server. */
    reached(server: boolean): void {
      if (server === online) return;
      online = server;
      update();
    },
    /** Asks the server for the clock again, as when it opens. */
    refresh: (): Promise<void> => {
      const now = session.state();
      return now.status === 'signedIn' && now.check === 'confirmed' ? read() : Promise.resolve();
    },
    /** „Erneut versuchen“: asks the phone's store and the server again. */
    async retry(): Promise<void> {
      await Promise.all([unsent.refresh(), checkAccess()]);
      await reading;
    },
    /** One tap: an activity, or null for the end. Answers whether the phone holds it. */
    async act(selection: TimeActivitySelection | null): Promise<boolean> {
      const clock = state.shown.state;
      if (!state.ready || !clock || needsReview(clock)) return false;
      const action = selection === null ? 'end' : clock.isClockedIn ? 'switch' : 'start';
      const known = confirmed();
      const seenClock = known && { state: known, readAt: facts.server?.readAt ?? null };
      const tap = outbox.tap(action, selection, seenClock);
      return tap !== null && keep(tap);
    },
    /** Saves the tap that did not reach the phone's store, with the time it was made. */
    saveAgain: async (): Promise<boolean> =>
      unsaved && !acting && wrongClock() !== 'refused' ? keep(unsaved) : false,
    /**
     * Whether the clock runs while its person is about to leave, and whether the phone can end it. Time
     * that stopped is asked about anyway, and an end would only wait behind it.
     */
    running(): 'can_end' | 'cannot_end' | null {
      const { state: clock, device } = state.shown;
      if (!clock?.isClockedIn || device?.status === 'stopped') return null;
      return needsReview(clock) || session.isOutdated() || wrongClock() === 'refused'
        ? 'cannot_end'
        : 'can_end';
    },
  };
}
