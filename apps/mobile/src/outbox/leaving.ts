import type { createClock } from '@/clock/clock';
import type { OutboxStore, UnsentCounts } from '@/outbox/outbox-store';
import type { AppSession } from '@/session/session';
import { StoreRefusedError } from '@/store/device-store';

/** What the question names: how much waits here and in the person's other organizations; `unreadable` when nobody can read the store any more, null when it did not answer. */
export type LeavingQuestion = {
  counts: UnsentCounts | 'unreadable' | null;
  /** Whether a send can still help. The server has refused an event that is stopped. */
  stopped: boolean;
  /** The person has already sent, and this is what stayed. */
  tried: boolean;
};
/** `leave` keeps the events on the phone for their person. No choice deletes them. */
type LeavingChoice = 'send' | 'leave' | 'stay';

/** What the question about a tap that only the open app holds knows: whether the phone may save it now. */
export type UnsavedQuestion = { canSave: boolean };
/** `leave` loses the tap. */
type UnsavedChoice = 'save' | 'leave' | 'stay';

export type LeavingQuestions = {
  /** Asked first, when the phone's store did not take the last tap. */
  askUnsaved: (question: UnsavedQuestion) => Promise<UnsavedChoice>;
  ask: (question: LeavingQuestion) => Promise<LeavingChoice>;
};
/** `person` ends the session, in each of their organizations. `organization` only leaves the one they are in, for `to`. */
type Leaving = ({ scope: 'person' } | { scope: 'organization'; to: string }) &
  LeavingQuestions & { leave: () => void };

/** How long the person's tap waits for the phone's store before the question opens without its answer. */
const STORE_WAIT_MS = 3000;
/** How long „Jetzt senden“ keeps the person waiting. The send goes on behind the next question. */
const SEND_WAIT_MS = 15_000;

/** The result of `work`, or a failure after `limitMs`. */
function inTime<T>(work: Promise<T>, limitMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('It took too long.')), limitMs);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/**
 * Asks before a person leaves unsent time behind (decision 0010, invariant 5; decision 0013, „A shared
 * phone“). It opens before it sends, so a send that hangs never hides „Abbrechen“.
 */
export function createLeaving({
  session,
  store,
  checkAccess,
  send,
  clock,
}: {
  session: AppSession;
  store: OutboxStore;
  checkAccess: () => Promise<void>;
  send: () => Promise<void>;
  clock: Pick<ReturnType<typeof createClock>, 'state' | 'saveAgain'>;
}) {
  let taps = 0;

  /** Nothing goes out before the server has named the organization, so that is asked first. */
  async function sendNow(): Promise<void> {
    if (session.binding()?.organizationId === null) await checkAccess();
    await send();
  }

  /** Offers to save the tap that only the open app holds. Answers whether the person still wants to leave. */
  async function saveTap(
    askUnsaved: LeavingQuestions['askUnsaved'],
    isWanted: () => boolean,
  ): Promise<boolean> {
    while (clock.state().unsaved) {
      if ((await session.opened(isWanted)) === null) return false;
      const now = clock.state();
      if (!now.unsaved) break;
      const choice = await askUnsaved({ canSave: now.wrongClock !== 'refused' });
      if (choice === 'stay' || !isWanted()) return false;
      if (choice === 'leave') return true;
      // With signal the tap is then with the server, and the next question need not name it.
      if (await clock.saveAgain()) await inTime(sendNow(), SEND_WAIT_MS).catch(() => undefined);
      if (!isWanted()) return false;
    }
    return true;
  }

  /**
   * Runs `leave` once nothing waits or the person goes anyway, and answers whether it ran. The person can go
   * back during a send and tap something else: the newest tap wins, also one on the organization they are in.
   */
  return async function leaveAfterAsking(leaving: Leaving): Promise<boolean> {
    const { scope, ask, leave } = leaving;
    taps += 1;
    const tap = taps;
    const signIn = session.binding()?.signIn;
    // The session may end by itself during each wait, and the next one is not this tap's to end, not even the
    // same person's. The server naming the organization, or changing it, ends nothing here.
    const isWanted = (): boolean => tap === taps && session.binding()?.signIn === signIn;
    const isThere = (): boolean =>
      leaving.scope === 'organization' && leaving.to === session.binding()?.organizationId;
    if (!isThere() && !(await saveTap(leaving.askUnsaved, isWanted))) return false;
    let tried = false;
    for (;;) {
      const binding = session.binding();
      if (!binding || !isWanted()) return false;
      const { userId, organizationId } = binding;
      if (isThere()) {
        leave();
        return true;
      }
      const owner = { userId, organizationId: organizationId ?? '' };
      let counts: LeavingQuestion['counts'] = null;
      let stopped = false;
      try {
        const [{ here, elsewhere }, { next }] = await inTime(
          Promise.all([store.count(owner), store.read(owner)]),
          STORE_WAIT_MS,
        );
        // Until the server has named the organization, nobody knows which of the person's time is another's.
        if (organizationId === null) counts = { here: here + elsewhere, elsewhere: 0 };
        else {
          counts = { here, elsewhere: scope === 'person' ? elsewhere : 0 };
          stopped = here > 0 && (!next || next.verdict !== null);
        }
      } catch (error) {
        // Unsent time may lie in a store nobody can read. A change of organization leaves it as it is.
        if (error instanceof StoreRefusedError && error.reason === 'unreadable')
          counts = scope === 'person' ? 'unreadable' : { here: 0, elsewhere: 0 };
      }
      if (!isWanted()) return false;
      if (counts && counts !== 'unreadable' && counts.here + counts.elsewhere === 0) {
        leave();
        return true;
      }
      if (session.visit() === null) {
        // Android never shows a dialog that opens in the background, and it never answers. What waits may be
        // sent by the return, so it is counted again.
        await session.opened(isWanted);
        continue;
      }
      void sendNow();
      const choice = await ask({ counts, stopped, tried });
      if (choice === 'stay' || !isWanted()) return false;
      if (choice === 'leave') {
        leave();
        return true;
      }
      await inTime(sendNow(), SEND_WAIT_MS).catch(() => undefined);
      tried = true;
    }
  };
}
