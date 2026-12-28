import { getLocalDayEnd } from '@werkflow/domain/berlin';
import { FIELD_SYNC_TODAY_PATH, type FieldSyncToday } from '@werkflow/contracts/today';
import type { createFieldSyncClient } from '@/api/field-sync-client';
import type { NoAnswer } from '@/session/auth';
import type { AppSession, Binding } from '@/session/session';
import { daySchema } from '@/store/day-schema';
import type { DayStore, KeptDay, Owner } from '@/store/day-store';
import { StoreRefusedError } from '@/store/device-store';

export type DayState = {
  /** The person's day, from the phone or the server; null without one. */
  readonly day: FieldSyncToday | null;
  /** When the server last confirmed `day`, by the phone's clock; null when nobody knows. */
  readonly confirmedAt: string | null;
  /** Whether an answer that may still bring a day is on its way. */
  readonly loading: boolean;
  /** Why the server's last answer brought no day; null when it did. */
  readonly noAnswer: NoAnswer | null;
  /** `unreadable`: the store stays closed until the person starts a new one. `failed`: this day is not on the phone. */
  readonly storage: 'ok' | 'unreadable' | 'failed';
};

const NONE: DayState = { day: null, confirmedAt: null, loading: true, noAnswer: null, storage: 'ok' };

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
  // A membership recheck can return the very same assignment that the job endpoint just refused.
  let refusals:
    | {
        until: number;
        jobs: Map<string, string>;
        recheck: string[];
        pending: Map<string, Promise<void>>;
      }
    | undefined;
  function currentRefusals() {
    // The clock may have received a refusal before there was a day with an expiry timer.
    const now = Date.now();
    if (!refusals || now >= refusals.until)
      refusals = {
        until: getLocalDayEnd(new Date(now)).getTime() + 1,
        jobs: new Map(),
        recheck: [],
        pending: new Map(),
      };
    return refusals;
  }
  /** Also stays true while the stored refusals are damaged: nothing may show a stored pack or replace them. */
  let restoring = false;
  function visible(day: FieldSyncToday): FieldSyncToday {
    const refused = currentRefusals().jobs;
    const assignments = day.assignments.filter(({ jobId }) => !refused.has(jobId));
    return assignments.length === day.assignments.length ? day : { ...day, assignments };
  }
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

  function redact(jobId: string, owner: Owner, binding: Binding): Promise<void> {
    const { jobs, until, pending } = currentRefusals();
    const day = state.day && visible(state.day);
    const snapshot = day && !restoring ? { day, confirmedAt: state.confirmedAt } : { until };
    const writing: Promise<void> = store.refuseJob(owner, jobId, snapshot, [...jobs.keys()]).then(
      () => {
        if (pending.get(jobId) !== writing) return;
        pending.delete(jobId);
        if (day && day === state.day && !pending.size && state.storage === 'failed') set({ storage: 'ok' });
      },
      (error: unknown) => {
        if (session.isLive(binding) && pending.get(jobId) === writing) set({ storage: refusal(error) });
      },
    );
    pending.set(jobId, writing);
    // An open pack can lose access even when the job has no assignment today.
    set({ day });
    return writing;
  }

  /** Stores the shown day in place of every other one. Call it only while the session of `binding` lives. */
  async function keep(kept: KeptDay, binding: Binding): Promise<void> {
    if (restoring) return;
    const storage = await store
      .save(kept, [...currentRefusals().jobs.keys()])
      .then(() => 'ok' as const, refusal);
    // Also when the next load has begun: it must know what is not on the phone.
    if (session.isLive(binding) && state.day === kept.day && !currentRefusals().pending.size)
      set({ storage });
  }

  const hasEnded = (day: FieldSyncToday): boolean => Date.parse(day.validUntil) <= Date.now();
  /** Takes a day that has ended off the screen, which then waits for the next answer. */
  function dropEnded(): void {
    if (!state.day || !hasEnded(state.day)) return;
    clearTimeout(ending);
    set({ day: null, confirmedAt: null, loading: true, noAnswer: null });
  }

  /** Shows `day` until it ends. The phone must not show it a moment longer, also when the app stays open. */
  function show({ day, confirmedAt }: KeptDay): void {
    clearTimeout(ending);
    if (hasEnded(day)) return set({ day: null, confirmedAt: null });
    ending = setTimeout(
      () => {
        dropEnded();
        void load('ask');
      },
      Date.parse(day.validUntil) - Date.now(),
    );
    set({ day: visible(day), confirmedAt });
  }

  async function ask(binding: Binding, owner: Owner, current: () => boolean): Promise<void> {
    const answer = await request(binding, { path: FIELD_SYNC_TODAY_PATH }, daySchema);
    if (!current() || answer.kind === 'ended') return;
    const day = answer.kind === 'ok' ? answer.value : null;
    // Another person's or organization's day is a fault of the server: neither shown nor kept.
    if (day?.userId !== owner.userId || day.organizationId !== owner.organizationId)
      return set({ loading: false, noAnswer: answer.kind === 'offline' ? 'offline' : 'failed' });
    // A changed day can trigger a fresh pack request, but cannot undo the job endpoint's refusal.
    const currentDay = currentRefusals();
    currentDay.recheck = day.assignments
      .filter(({ jobId }) => currentDay.jobs.has(jobId))
      .map(({ jobId }) => jobId);
    const kept = { day, confirmedAt: new Date().toISOString() };
    show(kept);
    // By this phone's clock the day has already ended. Its clock is wrong, and the screen must not stay blank.
    if (!state.day) return set({ loading: false, noAnswer: 'failed' });
    set({ loading: false, noAnswer: null });
    await keep({ ...kept, day: state.day }, binding);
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
    // The membership check can finish before SQLite reports that the redaction failed.
    for (const [id, writing] of currentRefusals().pending) {
      await writing;
      if (!current()) return;
      if (currentRefusals().pending.get(id) === writing) await redact(id, owner, binding);
      if (!current()) return;
    }
    if (restoring) {
      // A fresh day cannot replace a restored session's unread refusals. A locked store may reopen.
      try {
        const refused = currentRefusals().jobs;
        const ids = await store.refusals(owner);
        if (!current()) return;
        for (const id of ids) if (!refused.has(id)) refused.set(id, '');
        restoring = false;
      } catch (error) {
        if (!current()) return;
        const storage = refusal(error);
        if (storage !== 'unreadable') return set({ storage, loading: false, noAnswer: 'failed' });
      }
      // An open visit can already belong to the running clock, even without a stored day.
      set({});
    }
    dropEnded();
    const { day, confirmedAt } = state;
    if (day) {
      show({ day, confirmedAt });
      // What the phone does not hold yet it tries to store again, also without signal: without the jobs
      // that refusals read only now take away.
      if (state.day && state.storage !== 'ok' && !currentRefusals().pending.size)
        await keep({ day: state.day, confirmedAt }, binding);
      if (!current()) return;
    } else
      try {
        const stored = await store.read(owner);
        if (!current()) return;
        if (stored) show(stored);
        if (!currentRefusals().pending.size) set({ storage: 'ok' });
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
      // A membership refresh can replace the binding without changing the owner.
      if (binding?.signIn !== shownFor?.signIn || binding?.organizationId !== shownFor?.organizationId) {
        restoring = now.status === 'signedIn' && now.check === 'restored';
        refusals = undefined;
      }
      shownFor = binding;
      if (refusals) refusals.recheck = [];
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
    /** Whether the phone does not know which jobs were refused before the restart. */
    restoring: (): boolean => restoring,
    jobsToRecheck: (): readonly string[] => currentRefusals().recheck,
    refusedFor: (jobId: string) => currentRefusals().jobs.get(jobId),
    /** `version`: the day the refused request was made under. A newer day checks the job again. */
    async refuseJob(jobId: string, version?: string): Promise<void> {
      const binding = session.binding();
      if (!binding?.organizationId) return;
      dropEnded();
      currentRefusals().jobs.set(jobId, version ?? state.day?.version ?? '');
      const owner = { userId: binding.userId, organizationId: binding.organizationId };
      await redact(jobId, owner, binding);
    },
    allowJob(jobId: string): void {
      const { jobs, pending } = currentRefusals();
      pending.delete(jobId);
      if (!jobs.delete(jobId)) return;
      const binding = session.binding();
      const { day, confirmedAt } = state;
      // The next day may not arrive before a restart, which would hide the job again.
      if (day && binding) void keep({ day, confirmedAt }, binding);
      void load('ask');
    },
    /** Ends once no answer is awaited any more. None comes to a session that is over, or to an app that is too old. */
    answered: (): Promise<void> => {
      const binding = session.binding();
      return new Promise((resolve) => {
        const end = (): void => {
          if (state.loading && binding && session.isLive(binding) && !session.isOutdated()) return;
          listeners.delete(end);
          resolve();
        };
        listeners.add(end);
        end();
      });
    },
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
