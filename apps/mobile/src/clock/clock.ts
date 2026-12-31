import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { keptClockAt } from '@werkflow/domain/kept-clock';
import { withPausedJob } from '@werkflow/domain/paused-job';
import { advanceShownClock, NOTHING_SHOWN, type ShownClock } from '@werkflow/domain/shown-clock-rule';
import { outboxWithClock } from '@werkflow/domain/time-outbox';
import type { createFieldSyncClient } from '@/api/field-sync-client';
import { readOwnClock } from '@/clock/own-clock';
import { inTime, STORE_WAIT_MS } from '@/outbox/in-time';
import { NO_WIPE_SIGNAL, type ClockTap, type createOutbox, type SeenClock } from '@/outbox/outbox';
import type { OutboxStore } from '@/outbox/outbox-store';
import type { createUnsentTime } from '@/outbox/unsent-time';
import type { createPhoneClock } from '@/session/phone-clock';
import type { AppSession, Binding } from '@/session/session';
import type { Owner } from '@/store/day-store';

export type ClockState = {
  /** What the clock shows, by the rule both apps share. */
  readonly shown: ShownClock;
  /** The clock as the server last confirmed it, by a read or by recording this phone's time, whatever `shown` waits for. */
  readonly confirmed: LiveClockState | null;
  /** An action may start: the shown clock is one the phone can go on from. */
  readonly ready: boolean;
  /** Nobody could say what the clock is and nothing the phone holds stands in for it, or the phone's store did not answer. */
  readonly failed: boolean;
  /** A tap the phone's store did not take. It keeps its time until it is saved. */
  readonly unsaved: ClockTap | null;
  /**
   * It is certain that no time of this person waits on the phone, for whichever organization, and that no
   * tap of theirs is unsaved. Only then may they record in the browser: the server would refuse what waits.
   */
  readonly nothingWaits: boolean;
  /**
   * Whether this phone's own clock is wrong. With signal the server refuses each of its taps, so none is
   * offered until an answer finds the clock right. Without signal the phone cannot learn that it was set
   * right, so taps go on.
   */
  readonly wrongClock: 'refused' | 'unproven' | null;
};

/**
 * How long a person waits for the server's clock (decision 0013). After a start with bad signal a tap then
 * goes on from the clock the phone kept, as without signal: a server that knows better stops it, and the
 * person hears why.
 */
export const PATIENCE_MS = 3000;

/** How often an open sheet looks at the time: a new day and a session that ran too long change what it offers. */
const TICK_MS = 60_000;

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

const keyOf = ({ userId, organizationId }: Owner): string => `${userId}:${organizationId}`;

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
    confirmed: null,
    ready: false,
    failed: false,
    unsaved: null,
    nothingWaits: false,
    wrongClock: null,
  };
  let memory = NOTHING_SHOWN;
  let facts = START;
  /** Whose clock this is: `scope` ends with each session and organization, `owner` names both. */
  let holder: { scope: string; owner: string } | null = null;
  let seen: unknown;
  /** Whether the last request reached the server. */
  let online = true;
  /**
   * The taps the phone's store did not take, by their owner. One outlives its session and organization and
   * waits for its person, until the app closes. Only `givenUp` goes, and only with the leaving it was given up for.
   */
  const unsaved = new Map<string, ClockTap>();
  /** `signIn`: whose leaving. The next person may work in the organization `to`. */
  let givenUp: { taps: readonly ClockTap[]; to: string | null; signIn: number | null } = {
    taps: [],
    to: null,
    signIn: null,
  };
  /** The taps the store took, some of them after the limit. A later attempt that fails takes none of them back. */
  const taken = new WeakSet<ClockTap>();
  let acting = false;
  let latestSave: Promise<boolean> | null = null;
  /** Counts the reads. Only the latest one answers. */
  let latest = 0;
  let lastStart = -1;
  let reading: Promise<void> = Promise.resolve();
  let replaceReading = (): void => undefined;
  let patience: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  /** Sign-out covers every organization of this person, even before the server names the current one. */
  function retainedTaps(): ClockTap[] {
    const userId = session.binding()?.userId;
    return [...unsaved.values()].filter(({ owner }) => owner.userId === userId);
  }
  /** Forget only the exact taps given up for this departure, after it actually happened. */
  function forgetGivenUp(binding: Binding | null): void {
    const { taps, to, signIn } = givenUp;
    const left = to === null ? binding === null : binding?.organizationId === to && binding.signIn === signIn;
    if (!left) return;
    for (const tap of taps) {
      const key = keyOf(tap.owner);
      if (unsaved.get(key) === tap) unsaved.delete(key);
    }
    givenUp.taps = [];
  }

  /** Another person or organization starts with nothing of the former one's. */
  function adopt(): void {
    const binding = session.binding();
    forgetGivenUp(binding);
    let next: typeof holder = null;
    if (binding && binding.organizationId !== null) {
      const { userId, organizationId, generation } = binding;
      const owner = keyOf({ userId, organizationId });
      next = { scope: `${owner}:${generation}`, owner };
    }
    if (next?.scope === holder?.scope) return;
    holder = next;
    facts = START;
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

  /** The clock the server last confirmed. Before its first answer the one this phone kept, from no read of this start. */
  function confirmed(): SeenClock {
    const { kept } = unsent.state();
    return facts.server ?? (kept && { state: kept, readAt: null });
  }

  /** The shown clock as it stands now: nobody may have read it again since its day ended. */
  function asOfNow(shown: ShownClock): ShownClock {
    const clock = shown.state && keptClockAt(shown.state, new Date());
    return clock === shown.state ? shown : { ...shown, state: clock };
  }

  /** Shows what the phone knows now, and asks the server once more where the shown clock waits for it. */
  function update(): void {
    adopt();
    const { view, answeredAt, elsewhere, failed: storeFailed, kept, recordedAt } = unsent.state();
    if (facts.server) {
      // The store may answer after the server, and only the kept clock knows the job from before a restart.
      const named = withPausedJob(facts.server.state, kept);
      if (named !== facts.server.state) facts = { ...facts, server: { ...facts.server, state: named } };
    }
    const { server, answer, failedFrom, patient } = facts;
    const known = confirmed()?.state ?? null;
    const retained = retainedTaps();
    const organization = session.binding()?.organizationId ?? null;
    const tap =
      retained.find(({ owner }) => organization === null || owner.organizationId === organization) ?? null;
    memory = advanceShownClock(memory, {
      server: known,
      serverFrom: server?.from ?? -1,
      failedFrom,
      device: view,
      deviceFrom: answeredAt ?? -1,
      keptEcho: null,
      checkingDevice: answeredAt === null,
      online,
      scope: holder?.scope ?? null,
    });
    // A saved tap may be missing from the last view. Keep the memory for recovery, but hide its clock.
    const shown = storeFailed ? { ...memory.shown, state: null } : asOfNow(memory.shown);
    const onDevice = view?.status === 'pending';
    const now = session.state();
    // Until a check has named the organization there is no clock to read, so the check's failure is the clock's.
    const failed = holder
      ? storeFailed ||
        shown.readFailed ||
        (!onDevice && !shown.settling && (answer === 'failed' || (answer !== null && !known)))
      : now.status === 'signedIn' && (now.check === 'failed' || now.check === 'offline');
    const next: ClockState = {
      shown,
      // While events wait, the kept clock takes in what the server records and no read. The newer one counts.
      confirmed: kept && server && recordedAt && recordedAt > server.readAt ? kept : known,
      ready:
        shown.state !== null &&
        answeredAt !== null &&
        !shown.actionsWait &&
        !failed &&
        (answer !== null || onDevice || !patient) &&
        !acting &&
        !tap &&
        !session.isOutdated() &&
        wrongClock() !== 'refused',
      failed,
      unsaved: tap,
      nothingWaits:
        answeredAt !== null && !storeFailed && !view && !elsewhere && !acting && retained.length === 0,
      wrongClock: wrongClock(),
    };
    if (
      next.shown !== state.shown ||
      next.confirmed !== state.confirmed ||
      next.ready !== state.ready ||
      next.failed !== state.failed ||
      next.unsaved !== state.unsaved ||
      next.nothingWaits !== state.nothingWaits ||
      next.wrongClock !== state.wrongClock
    ) {
      state = next;
      for (const listener of listeners) listener();
    }
    if (memory.settledAt !== null && online && lastStart < memory.settledAt) void read();
  }

  /** Ends with its answer, or once a newer read starts: its answer counts no more then, however late it comes. */
  function read(): Promise<void> {
    const binding = session.binding();
    if (!binding || binding.organizationId === null || session.visit() === null || session.isOutdated())
      return reading;
    replaceReading();
    const replaced = new Promise<void>((resolve) => (replaceReading = resolve));
    reading = Promise.race([ask(binding, binding.organizationId), replaced]);
    return reading;
  }
  /** Ends with the newest read. */
  async function settled(): Promise<void> {
    for (let last; last !== reading; ) await (last = reading);
  }
  async function ask(binding: Binding, organizationId: string): Promise<void> {
    const owner = { userId: binding.userId, organizationId };
    const from = performance.now();
    const readAt = new Date();
    const turn = (latest += 1);
    lastStart = from;
    const answer = await readOwnClock(request, binding);
    if (turn !== latest || !session.isLive(binding) || answer.kind === 'ended') return;
    if (answer.kind === 'offline') {
      // It answered nothing, so a clock that waits for it is asked for again once a request reaches the server.
      lastStart = -1;
      return learn({ answer: 'offline' });
    }
    if (answer.kind !== 'ok') return learn({ answer: 'failed', failedFrom: from });
    const answered = withPausedJob(answer.value, facts.server?.state ?? null);
    learn({ answer: 'ok', server: { state: answered, readAt, from } });
    // The next start without signal then shows an older clock, or none.
    const kept = store.change(owner, (current) =>
      outboxWithClock(current, owner, { state: answered, readAt }, NO_WIPE_SIGNAL),
    );
    await inTime(kept, STORE_WAIT_MS).catch(() => undefined);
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

  function keep(tap: ClockTap): Promise<boolean> {
    latestSave = save(tap);
    return latestSave;
  }

  /** Saves `tap` on the phone, and answers once the clock shows it. A store that does not answer in time did not take it. */
  async function save(tap: ClockTap): Promise<boolean> {
    acting = true;
    update();
    const key = keyOf(tap.owner);
    /** The tap is stored and nobody need save it again. It counts as unsaved until the view shows it. */
    const stored = async (): Promise<void> => {
      await unsent.settled();
      if (unsaved.get(key) === tap) unsaved.delete(key);
      update();
    };
    const saving = outbox.save(tap).then((answer) => {
      if (answer === 'on_device') taken.add(tap);
      return answer === 'on_device';
    });
    await inTime(saving, STORE_WAIT_MS).catch(() => undefined);
    const saved = taken.has(tap);
    if (saved) await stored();
    else {
      unsaved.set(key, tap);
      // The store may still take it after the limit.
      void saving.then((late) => (late ? stored() : undefined)).catch(() => undefined);
    }
    acting = false;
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
    /** Keeps the shown clock at the present time while a screen shows it. Answers the call that ends it. */
    watch(): () => void {
      const timer = setInterval(update, TICK_MS);
      return () => clearInterval(timer);
    },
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
    settled,
    /** A count that started before this save can miss the tap, even if it is already on the phone. */
    latestSave: () => latestSave,
    /** „Erneut versuchen“: asks the phone's store and the server again. */
    async retry(): Promise<void> {
      await Promise.all([unsent.refresh(), checkAccess()]);
      await settled();
    },
    /** One tap: an activity, or null for the end. Answers whether the phone holds it. */
    async act(selection: TimeActivitySelection | null): Promise<boolean> {
      // The app may have stood open past midnight, or past the hours a session may run.
      update();
      const clock = state.shown.state;
      if (!state.ready || !clock || needsReview(clock)) return false;
      const action = selection === null ? 'end' : clock.isClockedIn ? 'switch' : 'start';
      const tap = outbox.tap(action, selection, confirmed());
      return tap !== null && keep(tap);
    },
    retainedTaps,
    /** Retry the exact tap the person saw. A question may have outlived its tap or its session. */
    saveAgain: async (tap: ClockTap | null = state.unsaved): Promise<boolean> =>
      tap && !acting && wrongClock() !== 'refused' && retainedTaps().includes(tap) ? keep(tap) : false,
    /** A change the server does not confirm leaves every tap where it is. */
    giveUp(taps: readonly ClockTap[], to: string | null): void {
      givenUp = { taps, to, signIn: session.binding()?.signIn ?? null };
    },
    /**
     * Whether the clock runs while its person is about to leave, and whether the phone can end it. Behind
     * time that stopped an end would only wait. There, and until the server has answered what the phone sent,
     * the clock the server confirmed counts: the shown one may stand on a tap it refused.
     */
    running(): 'can_end' | 'cannot_end' | null {
      const { shown, confirmed: known } = state;
      const stopped = unsent.state().view?.status === 'stopped';
      const clock = stopped || shown.settling ? known : shown.state;
      if (!clock?.isClockedIn) return null;
      return stopped ||
        needsReview(keptClockAt(clock, new Date())) ||
        session.isOutdated() ||
        wrongClock() === 'refused'
        ? 'cannot_end'
        : 'can_end';
    },
  };
}
