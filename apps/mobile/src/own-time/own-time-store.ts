import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import type { createFieldSyncClient } from '@/api/field-sync-client';
import { sendCorrection, type CorrectionResult } from '@/own-time/correction';
import { correctionPayload, type Correction } from '@/own-time/correction-payload';
import {
  ownTimeRange,
  readOwnTime,
  type CorrectionSource,
  type OwnEntry,
  type OwnTimeView,
} from '@/own-time/own-time';
import type { NoAnswer } from '@/session/auth';
import type { AppSession, Binding } from '@/session/session';

export type OwnTimeState = {
  /** The person's own time as the server last answered it; null before its first answer. */
  readonly time: OwnTimeView | null;
  /** Why the server's last answer brought nothing; null when it did, and while the first one is awaited. */
  readonly noAnswer: NoAnswer | null;
  /** What a correction names that the server took and `time` does not show yet. */
  readonly filed: readonly CorrectionSource[];
};

const NONE: OwnTimeState = { time: null, noAnswer: null, filed: [] };

/**
 * The own time of the signed-in person, for the screens that show it. It is asked for when such a screen
 * opens, and after each confirmed check of the person's access while one is open. It stays in memory
 * alone: decision 0010 names what the phone keeps, and own time is not among it.
 */
export function createOwnTime({
  session,
  client,
}: {
  session: AppSession;
  client: Pick<ReturnType<typeof createFieldSyncClient>, 'request' | 'checkAccess'>;
}) {
  let state = NONE;
  let shownFor: Binding | null = null;
  let seen = session.state();
  /** How many open screens show it. */
  let open = 0;
  /** Counts the loads. Only the latest one changes the state. */
  let latest = 0;
  /** The latest read triggered by a screen, an access check or recorded time. */
  let asked = Promise.resolve();
  const listeners = new Set<() => void>();

  function set(change: Partial<OwnTimeState>): void {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }

  /** Asks nothing while the app is too old: the server would refuse it, and that is no failure of this read. */
  async function load(): Promise<void> {
    const binding = session.binding();
    if (!binding || session.isOutdated()) return;
    const load = (latest += 1);
    const current = () => load === latest && session.isLive(binding) && !session.isOutdated();
    const today = getBusinessTodayIso();
    let answer = await readOwnTime(client.request, binding, ownTimeRange(today));
    // At midnight the phone and server can be on different days. Ask once for the server's window.
    if (answer.kind === 'ok' && answer.value.today !== today && current())
      answer = await readOwnTime(client.request, binding, ownTimeRange(answer.value.today));
    if (!current() || answer.kind === 'ended') return;
    if (answer.kind === 'ok') set({ time: answer.value, noAnswer: null, filed: [] });
    else set({ noAnswer: answer.kind === 'offline' ? 'offline' : 'failed' });
  }

  /** A form belongs to the sign-in and organization in which the person saw the entry. */
  function isCurrent({ owner }: OwnEntry): boolean {
    return session.isLive(owner.binding) && owner.employeeRecordId === state.time?.employeeRecordId;
  }

  /** Asks the office to correct `entry`. The person sees at once that it is checked, before the next read says so. */
  async function correct(
    operationId: string,
    entry: OwnEntry,
    correction: Correction,
  ): Promise<CorrectionResult> {
    const { binding, employeeRecordId } = entry.owner;
    if (!isCurrent(entry) || !employeeRecordId || !entry.correctionSource) return 'ended';
    const payload = correctionPayload(entry, employeeRecordId, correction);
    const result = await sendCorrection(client, binding, operationId, payload);
    const { time } = state;
    if (!time || !isCurrent(entry)) return 'ended';
    // A read started before this answer cannot clear a pending request or revive a rejected source.
    if (result === 'filed' || result === 'changed') latest += 1;
    if (result === 'filed') set({ filed: [...state.filed, entry.correctionSource] });
    if (result === 'changed') set({ time: { ...time, stale: [...time.stale, entry.correctionSource] } });
    return result;
  }

  /** Before the server confirmed the person, its missing answer is this read's too. */
  function start(): void {
    const now = session.state();
    if (open === 0 || now.status !== 'signedIn') return;
    if (now.check === 'confirmed') {
      // The server just answered, so an earlier missing answer no longer counts.
      set({ noAnswer: null });
      asked = load();
    } else if (now.check === 'offline' || now.check === 'failed') set({ noAnswer: now.check });
  }

  /** Follows the session: another person or organization starts with nothing, an ended one leaves nothing. */
  session.subscribe(() => {
    const now = session.state();
    if (now === seen) return;
    seen = now;
    const binding = session.binding();
    if (binding !== shownFor) {
      shownFor = binding;
      set(NONE);
    }
    start();
  });

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    state: (): OwnTimeState => state,
    /** A screen shows own time until it calls the answer. What it showed last stays while the server is asked. */
    show(): () => void {
      open += 1;
      start();
      return () => void (open -= 1);
    },
    /** An open screen may still show the clock before the server recorded the last tap. */
    recorded(): void {
      if (open > 0) asked = load();
    },
    /** Asks the server again. */
    reload: load,
    /** Asks for the person and then for their own time, as a pull does. Ends once both answered. */
    refresh: (): Promise<void> => client.checkAccess().then(() => asked),
    isCurrent,
    correct,
  };
}
