import { FIELD_SYNC_TODAY_PATH, type FieldSyncToday } from '@werkflow/contracts/today';
import type { createFieldSyncClient } from '@/api/field-sync-client';
import type { NoAnswer } from '@/session/auth';
import type { AppSession, Binding } from '@/session/session';
import { daySchema } from '@/store/day-schema';
import type { DayStore, Owner } from '@/store/day-store';
import { StoreRefusedError } from '@/store/device-store';

export type DayState = {
  /** The person's day, from the phone or the server; null without one. */
  readonly day: FieldSyncToday | null;
  /** Whether an answer that may still bring a day is on its way. */
  readonly loading: boolean;
  /** Why the server's last answer brought no day; null when it did. */
  readonly noAnswer: NoAnswer | null;
  /** `unreadable`: the store stays closed until the person starts a new one. `failed`: this day is not on the phone. */
  readonly storage: 'ok' | 'unreadable' | 'failed';
};

const NONE: DayState = { day: null, loading: true, noAnswer: null, storage: 'ok' };

/**
 * The day of the signed-in person: first the one this phone keeps, then the server's. It loads after
 * each check of the person's access (`checkAccess`), so a start, a return and „Erneut versuchen“ all lead here.
 */
export function createDay({
  session,
  request,
  store,
}: {
  session: AppSession;
  request: ReturnType<typeof createFieldSyncClient>['request'];
  store: DayStore;
}) {
  let state = NONE;
  let shownFor: Binding | null = null;
  let seen = session.state();
  /** Counts the loads. Only the latest one changes the state. */
  let latest = 0;
  let ending: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  function set(change: Partial<DayState>): void {
    state = { ...state, ...change };
    if (store.damaged() && session.binding()) state = { ...state, storage: 'unreadable' };
    for (const listener of listeners) listener();
  }
  const refusal = (error: unknown): DayState['storage'] =>
    error instanceof StoreRefusedError && error.reason === 'unreadable' ? 'unreadable' : 'failed';

  /** Stores the shown `day` in place of every other one. Call it only while the session of `binding` lives. */
  async function keep(day: FieldSyncToday, binding: Binding): Promise<void> {
    const storage = await store.save(day).then(() => 'ok' as const, refusal);
    // Also when the next load has begun: it must know what is not on the phone.
    if (session.isLive(binding) && state.day === day) set({ storage });
  }

  const hasEnded = (day: FieldSyncToday): boolean => Date.parse(day.validUntil) <= Date.now();
  /** Takes a day that has ended off the screen, which then waits for the next answer. */
  function dropEnded(): void {
    if (!state.day || !hasEnded(state.day)) return;
    clearTimeout(ending);
    set({ day: null, loading: true, noAnswer: null });
  }

  /** Shows `day` until it ends. The phone must not show it a moment longer, also when the app stays open. */
  function show(day: FieldSyncToday): void {
    clearTimeout(ending);
    if (hasEnded(day)) return set({ day: null });
    ending = setTimeout(
      () => {
        dropEnded();
        void load('ask');
      },
      Date.parse(day.validUntil) - Date.now(),
    );
    set({ day });
  }

  async function ask(binding: Binding, owner: Owner, current: () => boolean): Promise<void> {
    const answer = await request(binding, { path: FIELD_SYNC_TODAY_PATH }, daySchema);
    if (!current() || answer.kind === 'ended') return;
    const day = answer.kind === 'ok' ? answer.value : null;
    // Another person's or organization's day is a fault of the server: neither shown nor kept.
    if (day?.userId !== owner.userId || day.organizationId !== owner.organizationId)
      return set({ loading: false, noAnswer: answer.kind === 'offline' ? 'offline' : 'failed' });
    show(day);
    // By this phone's clock the day has already ended. Its clock is wrong, and the screen must not stay blank.
    if (!state.day) return set({ loading: false, noAnswer: 'failed' });
    set({ loading: false, noAnswer: null });
    await keep(day, binding);
  }

  /** `ask`: also asks the server. Otherwise its last answer, `noAnswer`, was that it cannot be reached. */
  async function load(next: 'ask' | 'keep' | NoAnswer): Promise<void> {
    const binding = session.binding();
    if (!binding) return;
    const load = (latest += 1);
    const current = (): boolean => load === latest && session.isLive(binding);
    const settled = next === 'ask' || next === 'keep' ? {} : { loading: false, noAnswer: next };
    // Before the server named the organization, no stored day can be this session's. One that is there is
    // left over from a session whose end could not delete it.
    if (binding.organizationId === null) {
      set(settled);
      const storage = await store.wipe().then(() => 'ok' as const, refusal);
      if (current()) set({ storage });
      return;
    }
    const owner = { userId: binding.userId, organizationId: binding.organizationId };
    dropEnded();
    if (state.day) {
      show(state.day);
      // What the phone does not hold yet it tries to store again, also without signal.
      if (state.storage !== 'ok') await keep(state.day, binding);
      if (!current()) return;
    } else
      try {
        const stored = await store.read(owner);
        if (!current()) return;
        if (stored) show(stored);
        set({ storage: 'ok' });
      } catch (error) {
        if (!current()) return;
        set({ storage: refusal(error) });
      }
    set(settled);
    if (next === 'ask') await ask(binding, owner, current);
  }

  /** Follows the session: another person or organization starts with nothing, an ended one leaves nothing. */
  function follow(): void {
    const now = session.state();
    // Android's timers stand still while the phone sleeps, so the return to the app looks itself.
    dropEnded();
    if (now === seen) return;
    seen = now;
    const binding = session.binding();
    if (binding !== shownFor) {
      shownFor = binding;
      clearTimeout(ending);
      set(NONE);
    }
    if (now.status !== 'signedIn' || now.check === 'entering') return;
    // The server just answered, so an earlier missing answer no longer counts.
    if (now.check === 'confirmed') set({ loading: true, noAnswer: null });
    if (now.check === 'confirmed') void load('ask');
    else void load(now.check === 'restored' || now.check === 'outdated' ? 'keep' : now.check);
  }
  session.subscribe(follow);
  store.onDamage(() => set({}));

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    state: (): DayState => state,
    /** Asks the server for the day again, and stores it. */
    reload: (): Promise<void> => load('ask'),
    /** Deletes a store nobody can read, at the person's wish, and fills a new one. If that fails, it stays. */
    startNewStore: (): Promise<void> =>
      store.startNew().then(
        () => load('ask'),
        () => undefined,
      ),
  };
}
