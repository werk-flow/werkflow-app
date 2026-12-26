import type { LiveClockState } from '@werkflow/domain/clock-state';
import {
  clockDeviceView,
  outboxWithRetry,
  withUnreadable,
  type ClockDeviceView,
} from '@werkflow/domain/time-outbox';
import { inTime, STORE_WAIT_MS } from '@/outbox/in-time';
import type { createOutbox, SeenClock } from '@/outbox/outbox';
import type { OutboxStore } from '@/outbox/outbox-store';
import type { AppSession } from '@/session/session';

export type UnsentTimeState = {
  /** What the signed-in person's clock holds unsent in their organization; null when nothing is. */
  readonly view: ClockDeviceView | null;
  /** The phone's store did not answer, so more may wait than `view` shows. */
  readonly failed: boolean;
  /** When the store last answered for this person (`performance.now()`); null before its first answer. */
  readonly answeredAt: number | null;
  /** Whether time of this person also waits for another of their organizations. */
  readonly elsewhere: boolean;
  /** The clock this phone kept: as the server last confirmed it, with every event recorded since. */
  readonly kept: LiveClockState | null;
  /** When the server last recorded an event into `kept`; null when none was since it was read. */
  readonly recordedAt: Date | null;
};

/**
 * The view while this version cannot read a record: nothing is sent, so what it cannot read stands in
 * front and every event it can read is held. When the first one is held too, the clock's record is the stop.
 */
function heldBack(view: ClockDeviceView | null): ClockDeviceView | null {
  if (!view) return null;
  const stops = view.events.filter(({ status }) => status === 'unreadable');
  const others = view.events.filter(({ status }) => status !== 'unreadable');
  return {
    ...view,
    status: 'stopped',
    state: null,
    events: [...stops, ...others.map((event) => ({ ...event, status: 'held' as const }))],
  };
}

const NOTHING: UnsentTimeState = {
  view: null,
  failed: false,
  answeredAt: null,
  elsewhere: false,
  kept: null,
  recordedAt: null,
};

/**
 * The unsent time the clock shows, and what its person does about a stop (decision 0010, "The time
 * outbox"). The shared rules of `@werkflow/domain/time-outbox` say what stops and what is only a note.
 */
export function createUnsentTime({
  session,
  store,
  outbox: { send, betweenSends },
  confirmed,
}: {
  session: AppSession;
  store: OutboxStore;
  outbox: Pick<ReturnType<typeof createOutbox>, 'send' | 'betweenSends'>;
  /** The clock the server last confirmed; null when the phone does not know it. */
  confirmed: () => SeenClock;
}) {
  let state = NOTHING;
  let shownFor = '';
  let seen = '';
  const listeners = new Set<() => void>();

  function set(next: UnsentTimeState): void {
    state = next;
    for (const listener of listeners) listener();
  }
  function holder() {
    const binding = session.binding();
    if (!binding || binding.organizationId === null) return null;
    return { binding, owner: { userId: binding.userId, organizationId: binding.organizationId } };
  }

  let reading: Promise<void> = Promise.resolve();
  function refresh(): Promise<void> {
    reading = read();
    return reading;
  }
  /** Ends once `state` shows what the phone holds now. */
  async function settled(): Promise<void> {
    for (let last; last !== reading; ) await (last = reading);
  }

  async function read(): Promise<void> {
    const held = holder();
    if (!held) return;
    // The store answers its reads in their order. Each one counts: the clock must see that time was unsent.
    const current = (): boolean => session.isLive(held.binding);
    const show = async (): Promise<void> => {
      const [{ outbox, unreadable, readable }, elsewhere] = await Promise.all([
        store.read(held.owner),
        store.waitsElsewhere(held.owner),
      ]);
      const { base: kept = null, afterAt } = outbox.clock ?? {};
      const stops = unreadable.map(({ operationId: key, capturedAt }) => ({
        key,
        capturedAt,
        setAside: false,
      }));
      const view = withUnreadable(clockDeviceView(outbox, new Date()), stops);
      if (current())
        set({
          view: readable ? view : heldBack(view),
          failed: false,
          answeredAt: performance.now(),
          elsewhere,
          kept,
          recordedAt: afterAt ? new Date(afterAt) : null,
        });
    };
    try {
      // An answer after the limit still counts, and takes the failure back.
      await inTime(show(), STORE_WAIT_MS);
    } catch {
      if (current()) set({ ...state, failed: true });
    }
  }

  /** Another person or organization starts with nothing. A return to the app reads again: seven days may have passed. */
  function follow(): void {
    const binding = session.binding();
    // Not the binding itself: a new name of the person makes another one of the same session.
    const whose = [binding?.generation, binding?.organizationId].join();
    if (whose !== shownFor) {
      shownFor = whose;
      set(NOTHING);
    }
    const now = [whose, session.visit()].join();
    if (now === seen) return;
    seen = now;
    void refresh();
  }
  session.subscribe(follow);
  store.subscribe(() => void refresh());

  /** Changes the person's events, then sends what may go now. Answers whether the phone's store did it. */
  async function settle(work: (held: NonNullable<ReturnType<typeof holder>>) => Promise<void>) {
    const held = holder();
    if (!held) return false;
    try {
      await work(held);
    } catch {
      return false;
    }
    void send();
    return true;
  }

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    state: (): UnsentTimeState => state,
    refresh,
    settled,
    /** „Erneut senden“: the refused first event goes again, unchanged. */
    resend: (): Promise<boolean> => settle(({ owner }) => store.change(owner, outboxWithRetry, true)),
    /** „Löschen“: exactly the events the question showed. One tapped meanwhile stays, and a note's stays a note. */
    remove: (events: ClockDeviceView['events']): Promise<boolean> =>
      settle(({ binding, owner }) =>
        betweenSends(async () => {
          // The wait may outlast the session, and `confirmed` is then another person's clock.
          if (!session.isLive(binding)) throw new Error('The session ended first.');
          const operationIds = events.map(({ operationId }) => operationId);
          await store.remove(owner, operationIds, confirmed());
        }),
      ),
  };
}
