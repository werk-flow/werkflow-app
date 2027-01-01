import { PATIENCE_MS, type createClock } from '@/clock/clock';
import { inTime, SEND_WAIT_MS, STORE_WAIT_MS } from '@/outbox/in-time';
import type { ClockTap } from '@/outbox/outbox';
import type { OutboxStore, UnsentCounts } from '@/outbox/outbox-store';
import type { UnsentCount, UnsentWork } from '@/outbox/unsent-work';
import type { AppSession, Binding } from '@/session/session';
import { StoreRefusedError } from '@/store/device-store';

/** What the question names: how much waits here and in the person's other organizations; `unreadable` when nobody can read the store any more, null when it did not answer. */
export type LeavingQuestion = {
  work?: UnsentCount[];
  counts: UnsentCounts | 'unreadable' | null;
  /** Whether no send can help: the server refused an event, or the phone cannot read what it needs to know first. */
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
export type UnsavedQuestion = { canSave: boolean; organization?: string };
/** `leave` loses the tap. */
type UnsavedChoice = 'save' | 'leave' | 'stay';

export type LeavingQuestions = {
  /** Asked before the session ends while the clock still runs. */
  askRunning: (question: RunningQuestion) => Promise<RunningChoice>;
  /** Asked before the last one, when the phone's store did not take the last tap. */
  askUnsaved: (question: UnsavedQuestion) => Promise<UnsavedChoice>;
  ask: (question: LeavingQuestion, multipleOrganizations: boolean) => Promise<LeavingChoice>;
};
/** `person` ends the session in each of the person's organizations, `organization` only leaves the one they are in, for `to`. */
type Leaving =
  | ({ scope: 'person'; leave: () => void } & LeavingQuestions)
  | ({ scope: 'organization'; to: string; leave: (recheck: () => Promise<boolean>) => void } & Omit<
      LeavingQuestions,
      'askRunning'
    >);

type PendingWork = Awaited<ReturnType<UnsentWork['count']>>;

/** A refresh can change where to settle the same work. A new entry can replace one that was sent. */
const needsFreshConsent = (agreed: PendingWork, now: PendingWork): boolean =>
  now.some(({ kind, here, ids, sendable, lostAccess }) => {
    const before = agreed.find((row) => row.kind === kind);
    if (!before || lostAccess !== before.lostAccess || here - sendable > before.here - before.sendable)
      return true;
    const known = new Set(before.ids);
    return ids.some((id) => !known.has(id));
  });

/**
 * Asks before a person leaves unsent time behind (decision 0010, invariant 5; decision 0013, „A shared
 * phone“). It opens before it sends, so a send that hangs never hides „Abbrechen“.
 */
export function createLeaving({
  session,
  store,
  work,
  checkAccess,
  send,
  clock,
}: {
  session: AppSession;
  store: OutboxStore;
  work: UnsentWork;
  checkAccess: () => Promise<void>;
  send: () => Promise<void>;
  clock: Pick<
    ReturnType<typeof createClock>,
    'state' | 'running' | 'latestSave' | 'retainedTaps' | 'settled' | 'retry' | 'act' | 'saveAgain' | 'giveUp'
  >;
}) {
  let taps = 0;

  /** Nothing goes out before the server has named the organization, so that is asked first. */
  async function sendNow(): Promise<void> {
    if (session.binding()?.organizationId === null) await checkAccess();
    await send();
  }

  /**
   * Runs `leave` once nothing waits or the person goes anyway, and answers whether it ran. The person can go
   * back during a send and tap something else: the newest tap wins, also one on the organization they are in.
   * That covers taps that still ask. The server’s answer checks again before the session moves.
   */
  return async function leaveAfterAsking(leaving: Leaving): Promise<boolean> {
    const { scope, ask, askUnsaved } = leaving;
    taps += 1;
    const tap = taps;
    // A new wish to leave takes back what the person gave up for an earlier one the server has not confirmed.
    clock.giveUp([], null);
    const signIn = session.binding()?.signIn;
    // The session may end by itself during each wait, and the next one is not this tap's to end, not even the
    // same person's. The server naming the organization, or changing it, ends nothing here.
    const isWanted = (): boolean => tap === taps && session.binding()?.signIn === signIn;
    const isThere = (): boolean =>
      leaving.scope === 'organization' && leaving.to === session.binding()?.organizationId;
    const givenUp = new Set<ClockTap>();
    /** The next unanswered tap. Switching organizations leaves only the current one. */
    function nextTap(): ClockTap | undefined {
      const here = session.binding()?.organizationId;
      return clock
        .retainedTaps()
        .find((held) => !givenUp.has(held) && (scope === 'person' || held.owner.organizationId === here));
    }
    /** The answer belongs to this tap even if the organization changes behind the question. */
    async function saveTap(held: ClockTap): Promise<boolean> {
      const { organizationId } = held.owner;
      const organization =
        organizationId !== session.binding()?.organizationId
          ? session.me()?.memberships.find((member) => member.organizationId === organizationId)?.name
          : null;
      const choice = await askUnsaved({
        canSave: clock.state().wrongClock !== 'refused',
        ...(organization ? { organization } : {}),
      });
      if (!isWanted() || choice === 'stay') return false;
      if (choice === 'leave') givenUp.add(held);
      else if (await clock.saveAgain(held)) await inTime(sendNow(), SEND_WAIT_MS).catch(() => undefined);
      return true;
    }
    /** Whose clock the person lets run on. */
    let runsOn: Binding | null = null;
    /** Whether an end has just failed. */
    let failed = false;
    /** Whether a clock runs that this sign-out has not asked about. A saved tap can start one. */
    const holdsClock = (): boolean =>
      leaving.scope === 'person' && clock.running() !== null && !(runsOn && session.isLive(runsOn));
    /** Whose clock this sign-out has waited for. */
    let readFor: Binding | null = null;
    /** Whether „no clock“ may only mean that nobody has read it yet, as right after a change of organization. */
    const mayStillRun = (): boolean =>
      leaving.scope === 'person' && clock.running() === null && !(readFor && session.isLive(readFor));
    async function waitFor(read: Promise<void>, binding: Binding): Promise<void> {
      await inTime(read, PATIENCE_MS).catch(() => undefined);
      // The server may have named the organization meanwhile. That was the wait for its clock too.
      const now = session.binding();
      readFor = now?.generation === binding.generation ? now : binding;
    }
    /** Offers to end that clock, and no other one. Answers whether the person still wants to leave. */
    async function endClock(binding: Binding): Promise<boolean> {
      if (leaving.scope !== 'person') return true;
      const canEnd = clock.running() === 'can_end';
      const choice = await leaving.askRunning({ canEnd, failed });
      if (!isWanted() || choice === 'stay') return false;
      if (choice === 'leave') {
        // They agreed while the phone could not end it. If it can now, they are asked again.
        if (!canEnd && clock.running() === 'can_end') return true;
        runsOn = binding;
        failed = false;
        return true;
      }
      // A change of organization behind the question leaves the clock they wanted to end out of reach, so they
      // stay signed in.
      const isHere = (): boolean => isWanted() && session.isLive(binding);
      // A clock takes no end before it is read. A new check that fails would refuse one the phone can store, so
      // it is asked for only where the last one, or the read, brought no clock.
      const now = session.state();
      const isRead = now.status === 'signedIn' && now.check === 'confirmed' && !clock.state().failed;
      if (isHere()) await waitFor(isRead ? clock.settled() : clock.retry(), binding);
      // An end that did not reach the phone's store waits in the clock with its time. A tap they gave up stays out.
      const { unsaved } = clock.state();
      const savedEnd =
        isHere() &&
        unsaved &&
        !givenUp.has(unsaved) &&
        (await clock.saveAgain(unsaved)) &&
        unsaved.action === 'end';
      if (!isHere()) return false;
      failed = !savedEnd && clock.running() !== null && !(await clock.act(null));
      // With signal the end is then with the server, and the next question need not name it.
      if (!failed) await inTime(sendNow(), SEND_WAIT_MS).catch(() => undefined);
      // The server refused it. The read behind that knows whether another device has ended the clock.
      if (!failed && clock.running() === 'cannot_end') await waitFor(clock.settled(), binding);
      return true;
    }
    let agreed: {
      latest: number | 'unreadable' | null;
      save: Promise<boolean> | null;
      work: PendingWork;
      stopped: boolean;
      outdated: boolean;
    } | null = null;
    function leave(rechecking: boolean): true {
      clock.giveUp([...givenUp], leaving.scope === 'organization' ? leaving.to : null);
      if (leaving.scope === 'person') leaving.leave();
      else if (!rechecking) leaving.leave(() => check(true));
      return true;
    }
    return check(false);

    /** After consent or /me, ask again only about new work or a change to when it will go out. */
    async function check(rechecking: boolean): Promise<boolean> {
      let tried = false;
      for (;;) {
        // A tap queued behind a count is in neither the count nor the unsaved question until its save answers.
        const save = clock.latestSave();
        if (save) await save;
        if (save !== clock.latestSave()) continue;
        const binding = session.binding();
        if (!binding || !isWanted()) return false;
        if (mayStillRun()) {
          // Asks once more: another device may have started one while this app stood open or in the background.
          await waitFor(clock.retry(), binding);
          continue;
        }
        // A refresh can remove access to another organization without changing this binding.
        const memberships = session.me()?.memberships;
        const mustAskFirst = (): boolean =>
          save !== clock.latestSave() ||
          !session.isLive(binding) ||
          (scope === 'person' && memberships !== session.me()?.memberships) ||
          holdsClock() ||
          nextTap() !== undefined;
        const running = holdsClock();
        const held = nextTap();
        if (!isThere() && (running || held)) {
          if (session.visit() === null) await session.opened(isWanted);
          else if (!(await (held && !running ? saveTap(held) : endClock(binding)))) return false;
          continue;
        }
        const { userId, organizationId } = binding;
        if (isThere()) return leave(rechecking);
        const owner = { userId, organizationId: organizationId ?? '' };
        let counts: LeavingQuestion['counts'] = null;
        let pending: PendingWork = [];
        let stopped = false;
        let latest: number | 'unreadable' | null = null;
        try {
          const ids = memberships?.map((member) => member.organizationId);
          const [waiting, isStopped, unsent] = await inTime(
            Promise.all([
              store.count(owner, ids),
              store.isStopped(userId, organizationId),
              work.count(owner, scope, ids),
            ]),
            STORE_WAIT_MS,
          );
          const { latest: position, ...totals } = waiting;
          latest = position;
          const { here, elsewhere, lostAccess } = totals;
          // Until the server has named the organization, nobody knows which of the person's time is another's.
          if (organizationId === null) counts = { here: here + elsewhere + (lostAccess ?? 0), elsewhere: 0 };
          else counts = scope === 'person' ? totals : { here, elsewhere: 0 };
          stopped = isStopped;
          pending = unsent;
        } catch (error) {
          // Unsent time may lie in a store nobody can read.
          if (error instanceof StoreRefusedError && error.reason === 'unreadable') {
            counts = 'unreadable';
            latest = 'unreadable';
          }
        }
        if (!isWanted()) return false;
        if (mustAskFirst()) continue;
        const other = pending
          .filter(({ kind }) => kind !== 'time')
          .map(({ kind, here, elsewhere, sendable, lostAccess }) => ({
            kind,
            here,
            elsewhere,
            sendable,
            ...(lostAccess ? { lostAccess } : {}),
          }));
        if (
          !other.length &&
          counts &&
          counts !== 'unreadable' &&
          counts.here + counts.elsewhere === 0 &&
          !counts.lostAccess
        )
          return leave(rechecking);
        const outdated = session.isOutdated();
        // Sending time can lower the last position. Only a higher one means a new tap.
        // When the store gives no position, only the clock can tell.
        if (
          agreed &&
          (typeof latest === 'number' && typeof agreed.latest === 'number'
            ? latest <= agreed.latest
            : agreed.latest === latest && agreed.save === save) &&
          !needsFreshConsent(agreed.work, pending) &&
          agreed.stopped === stopped &&
          agreed.outdated === outdated
        )
          return leave(rechecking);
        if (session.visit() === null) {
          // Android never shows a dialog that opens in the background, and it never answers. What waits may be
          // sent by the return, so it is counted again. One gap stays: Android knows a moment before JavaScript
          // that the person has left. A dialog that opens in that moment is lost, and its button stays busy until
          // the screen is left. Signing out from another screen still works.
          await session.opened(isWanted);
          continue;
        }
        void sendNow();
        const multipleOrganizations = (memberships?.length ?? 0) > 1;
        const choice = await ask(
          { counts, ...(other.length && { work: other }), stopped, outdated, tried },
          multipleOrganizations,
        );
        if (choice === 'stay' || !isWanted()) return false;
        if (choice === 'leave') {
          if (mustAskFirst() || session.isOutdated() !== outdated) continue;
          agreed = { latest, save, work: pending, stopped, outdated };
          // A photo may have finished saving behind the question. Count again unless the person
          // already agreed to leave without a count and would have to wait for the store again.
          if (!rechecking && (counts === null || counts === 'unreadable')) return leave(false);
          continue;
        }
        await inTime(sendNow(), SEND_WAIT_MS).catch(() => undefined);
        tried = true;
      }
    }
  };
}
