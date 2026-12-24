import type { createClock } from '@/clock/clock';
import type { OutboxStore, UnsentCounts } from '@/outbox/outbox-store';
import type { ReportStore, UnsentReports } from '@/reports/report-store';
import type { AppSession } from '@/session/session';
import { StoreRefusedError } from '@/store/device-store';

/** What the question names: how much waits here and in the person's other organizations; null when the phone cannot say. */
export type LeavingQuestion = {
  counts: UnsentCounts | null;
  /** The Arbeitsnachweise that wait beside the time, only when there are some. */
  reports?: UnsentReports;
  /** Whether a send of the time can still help. The server has refused an event that is stopped. */
  stopped: boolean;
  /** The server no longer answers this version of the app, so nothing goes out before the update. */
  outdated: boolean;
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
  /** Asked next, when the phone's store did not take the last tap. */
  askUnsaved: (question: UnsavedQuestion) => Promise<UnsavedChoice>;
  ask: (question: LeavingQuestion) => Promise<LeavingChoice>;
};
/** `person` ends the session in each of the person's organizations, `organization` only leaves the one they are in. */
type Leaving = { leave: () => void } & (
  | ({ scope: 'person' } & LeavingQuestions)
  | ({ scope: 'organization' } & Omit<LeavingQuestions, 'askRunning'>)
);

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
 * Asks before a person leaves unsent work behind (decision 0010, invariant 5; decision 0013, „A shared
 * phone“). It opens before it sends, so a send that hangs never hides „Abbrechen“.
 */
export function createLeaving({
  session,
  store,
  reports,
  send,
  clock,
}: {
  session: AppSession;
  store: OutboxStore;
  reports: Pick<ReportStore, 'count'>;
  send: () => Promise<void>;
  clock: Pick<ReturnType<typeof createClock>, 'state' | 'running' | 'act' | 'saveAgain'>;
}) {
  let running: Promise<boolean> | null = null;
  // The session may end by itself while the store or the person answers, and the next person's is not this
  // one to end. The server naming the organization, or changing it, ends nothing here.
  const isStill = (userId: string): boolean => session.binding()?.userId === userId;

  /** Offers to end the running clock. Answers whether the person still wants to leave. */
  async function endClock(askRunning: LeavingQuestions['askRunning'], userId: string): Promise<boolean> {
    let failed = false;
    for (let clocked = clock.running(); clocked; clocked = clock.running()) {
      const choice = await askRunning({ canEnd: clocked === 'can_end', failed });
      if (choice === 'stay' || !isStill(userId)) return false;
      if (choice === 'leave') return true;
      // An end that did not reach the phone's store waits in the clock with its time.
      const saved = await clock.saveAgain();
      failed = clock.running() !== null && !(await clock.act(null)) && !saved;
      // With signal the end is then with the server, and the next question need not name it.
      if (!failed) await inTime(send(), SEND_WAIT_MS).catch(() => undefined);
      if (!isStill(userId)) return false;
    }
    return true;
  }

  /** Offers to save the tap that only the open app holds. Answers whether the person still wants to leave. */
  async function saveTap(askUnsaved: LeavingQuestions['askUnsaved'], userId: string): Promise<boolean> {
    for (let now = clock.state(); now.unsaved; now = clock.state()) {
      const choice = await askUnsaved({ canSave: now.wrongClock !== 'refused' });
      if (choice === 'stay' || !isStill(userId)) return false;
      if (choice === 'leave') return true;
      // With signal the tap is then with the server, and the next question need not name it.
      if (await clock.saveAgain()) await inTime(send(), SEND_WAIT_MS).catch(() => undefined);
      if (!isStill(userId)) return false;
    }
    return true;
  }

  /** Runs `leave` once nothing waits or the person goes anyway, and answers whether it ran. */
  async function run(leaving: Leaving): Promise<boolean> {
    const { scope, ask, leave } = leaving;
    const leaver = session.binding()?.userId;
    if (!leaver) return false;
    if (leaving.scope === 'person' && !(await endClock(leaving.askRunning, leaver))) return false;
    if (!(await saveTap(leaving.askUnsaved, leaver))) return false;
    let tried = false;
    for (;;) {
      const binding = session.binding();
      if (!binding) return false;
      const { userId, organizationId } = binding;
      // Before the server named an organization the person could not tap the clock in this session.
      const owner = { userId, organizationId: organizationId ?? '' };
      let counts: UnsentCounts | null = null;
      let unsent: UnsentReports | null = null;
      let stopped = false;
      try {
        const [{ here, elsewhere }, { next }, waiting] = await inTime(
          Promise.all([store.count(owner), store.read(owner), reports.count(owner, scope === 'person')]),
          STORE_WAIT_MS,
        );
        if (waiting.here + waiting.elsewhere > 0) unsent = waiting;
        counts = { here, elsewhere: scope === 'person' ? elsewhere : 0 };
        stopped = here > 0 && (!next || next.verdict !== null);
      } catch (error) {
        // Nobody can read what such a store holds, so there is nothing to send and nothing to ask.
        if (error instanceof StoreRefusedError) counts = { here: 0, elsewhere: 0 };
      }
      if (!isStill(userId)) return false;
      if (counts && !unsent && counts.here + counts.elsewhere === 0) {
        leave();
        return true;
      }
      void send();
      const choice = await ask({
        counts,
        stopped,
        outdated: session.isOutdated(),
        tried,
        ...(unsent && { reports: unsent }),
      });
      if (choice === 'stay' || !isStill(userId)) return false;
      if (choice === 'leave') {
        leave();
        return true;
      }
      await inTime(send(), SEND_WAIT_MS).catch(() => undefined);
      tried = true;
    }
  }
  /** A second tap while a question runs waits for that one. */
  return (leaving: Leaving): Promise<boolean> => (running ??= run(leaving).finally(() => (running = null)));
}
