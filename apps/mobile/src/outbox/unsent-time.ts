import type { LiveClockState } from '@werkflow/domain/clock-state';
import {
  clockDeviceView,
  outboxWithRetry,
  withUnreadable,
  type ClockDeviceView,
} from '@werkflow/domain/time-outbox';
import type { OutboxStore } from '@/outbox/outbox-store';
import type { AppSession, Binding } from '@/session/session';

export type UnsentTimeState = {
  /** What the signed-in person's clock holds unsent in their organization; null when nothing is. */
  readonly view: ClockDeviceView | null;
  /** The phone's store did not answer, so more may wait than `view` shows. */
  readonly failed: boolean;
};

const NOTHING: UnsentTimeState = { view: null, failed: false };

/**
 * The unsent time the clock shows, and what its person does about a stop (decision 0010, "The time
 * outbox"). The shared rules of `@werkflow/domain/time-outbox` say what stops and what is only a note.
 */
export function createUnsentTime({
  session,
  store,
  send,
  confirmed,
}: {
  session: AppSession;
  store: OutboxStore;
  send: () => Promise<void>;
  /** The clock the server last confirmed; null when the phone does not know it. */
  confirmed: () => LiveClockState | null;
}) {
  let state = NOTHING;
  let shownFor: Binding | null = null;
  let seen = '';
  /** Counts the reads. Only the latest one changes the state. */
  let latest = 0;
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

  async function refresh(): Promise<void> {
    const held = holder();
    if (!held) return;
    const read = (latest += 1);
    const current = (): boolean => read === latest && session.isLive(held.binding);
    try {
      const { outbox, unreadable } = await store.read(held.owner);
      const stops = unreadable.map(({ operationId: key, capturedAt }) => ({
        key,
        capturedAt,
        setAside: false,
      }));
      if (current()) set({ view: withUnreadable(clockDeviceView(outbox, new Date()), stops), failed: false });
    } catch {
      if (current()) set({ ...state, failed: true });
    }
  }

  /** Another person or organization starts with nothing. A return to the app reads again: seven days may have passed. */
  function follow(): void {
    const binding = session.binding();
    if (binding !== shownFor) {
      shownFor = binding;
      latest += 1;
      set(NOTHING);
    }
    const now = [binding?.generation, binding?.organizationId, session.visit()].join();
    if (now === seen) return;
    seen = now;
    void refresh();
  }
  session.subscribe(follow);
  store.subscribe(() => void refresh());

  /** Changes the person's events, then sends what may go now. Answers whether the phone's store did it. */
  async function settle(work: (owner: NonNullable<ReturnType<typeof holder>>['owner']) => Promise<void>) {
    const held = holder();
    if (!held) return false;
    try {
      await work(held.owner);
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
    /** „Erneut senden“: the refused first event goes again, unchanged. */
    resend: (): Promise<boolean> => settle((owner) => store.change(owner, outboxWithRetry)),
    /** „Löschen“: exactly the events the question showed. One tapped meanwhile stays. */
    remove: (events: ClockDeviceView['events']): Promise<boolean> =>
      settle((owner) =>
        store.remove(
          owner,
          events.map(({ operationId }) => operationId),
          confirmed(),
        ),
      ),
  };
}
