import type { createClock } from '@/clock/clock';
import { inTime, STORE_WAIT_MS } from '@/outbox/in-time';
import type { ClockTap } from '@/outbox/outbox';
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

/** What the running clock's question knows: whether the phone can end it, and whether an end has just failed. */
export type RunningQuestion = { canEnd: boolean; failed: boolean };
/** `leave` lets the clock run on. The app never ends it by itself. */
type RunningChoice = 'end' | 'leave' | 'stay';

/** What the question about a tap that only the open app holds knows: whether the phone may save it now. */
export type UnsavedQuestion = { canSave: boolean };
/** `leave` loses the tap. */
type UnsavedChoice = 'save' | 'leave' | 'stay';

export type LeavingQuestions = {
  /** Asked first, when the session ends while the clock still runs. */
  askRunning: (question: RunningQuestion) => Promise<RunningChoice>;
  /** Asked before the last one, when the phone's store did not take the last tap. */
  askUnsaved: (question: UnsavedQuestion) => Promise<UnsavedChoice>;
  ask: (question: LeavingQuestion) => Promise<LeavingChoice>;
};
/** `person` ends the session in each of the person's organizations, `organization` only leaves the one they are in, for `to`. */
type Leaving = { leave: () => void } & (
  | ({ scope: 'person' } & LeavingQuestions)
  | ({ scope: 'organization'; to: string } & Omit<LeavingQuestions, 'askRunning'>)
);

/** How long „Jetzt senden“ keeps the person waiting. The send goes on behind the next question. */
const SEND_WAIT_MS = 15_000;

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
  clock: Pick<ReturnType<typeof createClock>, 'state' | 'running' | 'act' | 'saveAgain' | 'giveUp'>;
}) {
  let taps = 0;

  /** Nothing goes out before the server has named the organization, so that is asked first. */
  async function sendNow(): Promise<void> {
    if (session.binding()?.organizationId === null) await checkAccess();
    await send();
  }

  /** Offers to end the running clock. Answers whether the person still wants to leave. */
  async function endClock(
    askRunning: LeavingQuestions['askRunning'],
    isWanted: () => boolean,
  ): Promise<boolean> {
    let failed = false;
    while (clock.running()) {
      if ((await session.opened(isWanted)) === null) return false;
      const clocked = clock.running();
      if (!clocked) break;
      const choice = await askRunning({ canEnd: clocked === 'can_end', failed });
      if (choice === 'stay' || !isWanted()) return false;
      if (choice === 'leave') return true;
      // An end that did not reach the phone's store waits in the clock with its time.
      const saved = await clock.saveAgain();
      failed = clock.running() !== null && !(await clock.act(null)) && !saved;
      // With signal the end is then with the server, and the next question need not name it.
      if (!failed) await inTime(sendNow(), SEND_WAIT_MS).catch(() => undefined);
      if (!isWanted()) return false;
    }
    return true;
  }

  /**
   * Runs `leave` once nothing waits or the person goes anyway, and answers whether it ran. The person can go
   * back during a send and tap something else: the newest tap wins, also one on the organization they are in.
   * That covers taps that still ask. A change they have confirmed is with the server and may still land.
   */
  return async function leaveAfterAsking(leaving: Leaving): Promise<boolean> {
    const { scope, ask, askUnsaved } = leaving;
    taps += 1;
    const tap = taps;
    // A new wish to leave takes back what the person gave up for an earlier one the server has not confirmed.
    clock.giveUp(null, null);
    const signIn = session.binding()?.signIn;
    // The session may end by itself during each wait, and the next one is not this tap's to end, not even the
    // same person's. The server naming the organization, or changing it, ends nothing here.
    const isWanted = (): boolean => tap === taps && session.binding()?.signIn === signIn;
    const isThere = (): boolean =>
      leaving.scope === 'organization' && leaving.to === session.binding()?.organizationId;
    let givenUp: ClockTap | null = null;
    /** Whether only the open app holds a tap that this person has not given up. They can make one during each wait. */
    const holdsTap = (): boolean => {
      const { unsaved } = clock.state();
      return unsaved !== null && unsaved !== givenUp;
    };
    /** Offers to save that tap. Answers whether the person still wants to leave. */
    async function saveTap(): Promise<boolean> {
      while (holdsTap()) {
        if ((await session.opened(isWanted)) === null) return false;
        const { unsaved, wrongClock } = clock.state();
        if (!holdsTap()) break;
        const choice = await askUnsaved({ canSave: wrongClock !== 'refused' });
        if (!isWanted()) return false;
        if (choice === 'stay') return false;
        if (choice === 'leave') givenUp = unsaved;
        // With signal the tap is then with the server, and the next question need not name it.
        else if (await clock.saveAgain()) await inTime(sendNow(), SEND_WAIT_MS).catch(() => undefined);
      }
      return true;
    }
    function leave(): true {
      clock.giveUp(givenUp, leaving.scope === 'organization' ? leaving.to : null);
      leaving.leave();
      return true;
    }
    if (leaving.scope === 'person' && !(await endClock(leaving.askRunning, isWanted))) return false;
    let tried = false;
    for (;;) {
      if (!isThere() && !(await saveTap())) return false;
      const binding = session.binding();
      if (!binding || !isWanted()) return false;
      const { userId, organizationId } = binding;
      if (isThere()) return leave();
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
      if (holdsTap()) continue;
      if (counts && counts !== 'unreadable' && counts.here + counts.elsewhere === 0) return leave();
      if (session.visit() === null) {
        // Android never shows a dialog that opens in the background, and it never answers. What waits may be
        // sent by the return, so it is counted again. One gap stays: Android knows a moment before JavaScript
        // that the person has left. A dialog that opens in that moment is lost, and its button stays busy until
        // the screen is left. Signing out from another screen still works.
        await session.opened(isWanted);
        continue;
      }
      void sendNow();
      const choice = await ask({ counts, stopped, tried });
      if (choice === 'stay' || !isWanted()) return false;
      if (choice === 'leave') {
        if (holdsTap()) continue;
        return leave();
      }
      await inTime(sendNow(), SEND_WAIT_MS).catch(() => undefined);
      tried = true;
    }
  };
}
