import { FORBIDDEN } from '@werkflow/contracts/outcomes';
import type { FieldSyncToday } from '@werkflow/contracts/today';
import { uuidSchema } from '@werkflow/contracts/uuid';
import { fieldWorkPackSchema, type FieldWorkPack } from '@werkflow/contracts/work-pack';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { recordedStart, UNUSUALLY_LONG_SESSION_MS } from '@werkflow/domain/kept-clock';
import { jobOnClock } from '@werkflow/domain/paused-job';
import type { createFieldSyncClient } from '@/api/field-sync-client';
import type { createClock } from '@/clock/clock';
import type { NoAnswer } from '@/session/auth';
import type { AppSession, Binding } from '@/session/session';
import type { createDay } from '@/store/day';
import type { Owner } from '@/store/day-store';
import type { KeptPack, PackStore } from '@/store/pack-store';

export type PackState = {
  /** The job's work pack, from the phone or the server; null without one. */
  readonly pack: FieldWorkPack | null;
  /** Whether an answer that may still bring a pack is on its way. */
  readonly loading: boolean;
  /** Why the server's last answer brought no pack; null when it did. `gone`: the job is no longer this person's. */
  readonly noAnswer: NoAnswer | 'gone' | null;
  /** The phone should keep the shown pack and could not. */
  readonly notStored: boolean;
};

const NO_PACK: PackState = { pack: null, loading: true, noAnswer: null, notStored: false };

const GONE: PackState = { ...NO_PACK, loading: false, noAnswer: 'gone' };

/**
 * A kept pack older than this is asked for again with the next day the server answers. The day's own
 * version already says when a visit, its place, contact or instructions changed. Material, documents and
 * blockers it does not hold.
 */
const REFRESH_AFTER_MS = 3 * 60 * 60 * 1000;

type Shown = {
  state: PackState;
  watchers: number;
  ending?: ReturnType<typeof setTimeout>;
  visit?: number | null;
};
type Outcome = 'ok' | 'ended' | NonNullable<PackState['noAnswer']>;

/** When the clock stops keeping a pack beside the day (decision 0013, "What the phone keeps offline"). */
const clockKeepsUntil = (state: LiveClockState): number =>
  new Date(recordedStart(state) ?? 0).getTime() + UNUSUALLY_LONG_SESSION_MS;

/**
 * The one job the person is clocked in on, also through a break; null for none and after the shift's 24
 * hours, undefined while the phone does not know.
 */
function runningJob(clock: Pick<ReturnType<typeof createClock>, 'state'>): string | null | undefined {
  const { state } = clock.state().shown;
  if (!state) return undefined;
  return Date.now() < clockKeepsUntil(state) ? jobOnClock(state) : null;
}

/** The job of a break the server no longer names: the office finished or parked it, or it is no longer the person's. */
const withheldJob = (clock: Pick<ReturnType<typeof createClock>, 'state'>): string | undefined =>
  clock.state().shown.state?.pausedJobId;

/**
 * The work packs of the signed-in person. After each day the server answers, the phone gets the packs it
 * lacks, one after the other, so a visit opens without signal that nobody opened before
 * (docs/technical/phone-store.md, "The work packs"). An open screen shows the kept pack first, then the server's.
 */
export function createPacks({
  session,
  request,
  store,
  day,
  clock,
}: {
  session: AppSession;
  request: ReturnType<typeof createFieldSyncClient>['request'];
  store: PackStore;
  day: Pick<
    ReturnType<typeof createDay>,
    'state' | 'subscribe' | 'restoring' | 'refuseJob' | 'allowJob' | 'refusedFor' | 'jobsToRecheck'
  >;
  clock: Pick<ReturnType<typeof createClock>, 'state' | 'subscribe'>;
}) {
  /** The jobs a screen shows. */
  const open = new Map<string, Shown>();
  // Back ends a watcher, not the authority of an outstanding refusal.
  const access = new Map<string, symbol>();
  const asking = new Map<
    string,
    { binding: Binding; version: string; recheck: boolean; done: Promise<Outcome> }
  >();
  let shownFor: Binding | null = null;
  let seenDay: FieldSyncToday | null = null;
  let wasRestoring = false;
  /** The last day whose packs were fetched. */
  let fetchedFor: FieldSyncToday | null = null;
  let running: { jobId: string | null; sessionId: string | null; withheld: boolean } | undefined;
  let previousJob: string | null | undefined;
  /** What the last `tidy` could decide on, once the day and the clock had both settled; null until then. */
  let basis: 'clock' | 'no clock' | null = null;
  const refused = (jobId: string) => day.refusedFor(jobId) !== undefined;
  /** Counts the rounds over the day's jobs. Only the latest one goes on. */
  let latest = 0;
  const listeners = new Set<() => void>();

  function set(jobId: string, change: Partial<PackState>): void {
    const shown = open.get(jobId);
    if (!shown) return;
    shown.state = { ...shown.state, ...change };
    for (const listener of listeners) listener();
  }
  function holder(): { binding: Binding; owner: Owner } | null {
    const binding = session.binding();
    if (!binding || binding.organizationId === null) return null;
    return { binding, owner: { userId: binding.userId, organizationId: binding.organizationId } };
  }
  const dayVersion = (): string => day.state().day?.version ?? '';
  const inDay = (jobId: string): boolean =>
    day.state().day?.assignments.some((assignment) => assignment.jobId === jobId) ?? false;
  /** The phone keeps the packs of the day's jobs, and the one the person is clocked in on. */
  const belongsHere = (jobId: string): boolean => jobId === runningJob(clock) || inDay(jobId);

  /** `pack`, or the same with an earlier end: one that only the clock keeps goes with the shift's 24 hours. */
  function bounded(pack: FieldWorkPack): FieldWorkPack {
    const { state } = clock.state().shown;
    if (!state || inDay(pack.job.id) || runningJob(clock) !== pack.job.id) return pack;
    const end = clockKeepsUntil(state);
    return Date.parse(pack.validUntil) <= end ? pack : { ...pack, validUntil: new Date(end).toISOString() };
  }

  /** Shows `pack` until it ends. The phone must not show it a moment longer, also when the app stays open. */
  function show(jobId: string, answered: FieldWorkPack): void {
    const pack = bounded(answered);
    const shown = open.get(jobId);
    if (!shown || Date.parse(pack.validUntil) <= Date.now()) return;
    clearTimeout(shown.ending);
    shown.ending = setTimeout(
      () => {
        set(jobId, { pack: null });
        const held = holder();
        if (held) void ask(jobId, held);
      },
      Date.parse(pack.validUntil) - Date.now(),
    );
    set(jobId, { pack });
  }

  /** Forget even an in-flight answer from before the loss of access. */
  function clear(jobId: string, state: PackState): void {
    asking.delete(jobId);
    access.delete(jobId);
    const shown = open.get(jobId);
    if (shown) {
      clearTimeout(shown.ending);
    }
    set(jobId, state);
  }

  /** Remains the same across an ordinary refresh and a new name, but never across loss of access. */
  function accessTo(jobId: string): symbol {
    const current = access.get(jobId) ?? Symbol();
    access.set(jobId, current);
    return current;
  }

  async function refuse(jobId: string, version = dayVersion(), expected?: symbol): Promise<void> {
    if (expected && access.get(jobId) !== expected) return;
    const held = holder();
    if (!held) return;
    clear(jobId, GONE);
    // Queue both writes before a newer grant can store its pack.
    await Promise.all([
      day.refuseJob(jobId, version),
      store.remove(held.owner, [jobId]).catch(() => undefined),
    ]);
    // The refusal may be older than the day that assigned the job again, and a document's older than the
    // pack that came meanwhile. The job itself decides.
    const refusedUnder = day.refusedFor(jobId);
    if (
      session.isLive(held.binding) &&
      refusedUnder !== undefined &&
      (expected || refusedUnder !== dayVersion())
    )
      void ask(jobId, held);
  }

  /**
   * The pack with the end the server granted while the clock ran on its job, when that is later. During a
   * break the server names the next midnight, and a phone without signal would then lose the interrupted visit.
   * The pack may arrive before the clock knows of the break, or before the phone can read its clock. Once
   * the clock leaves the job, `tidy` takes the pack.
   */
  async function throughBreak(
    pack: FieldWorkPack,
    owner: Owner,
    shown: FieldWorkPack | null,
  ): Promise<FieldWorkPack> {
    const running = runningJob(clock);
    if (running !== undefined && running !== pack.job.id) return pack;
    const before = shown ?? (await store.read(owner, pack.job.id).catch(() => null));
    const later = before && Date.parse(before.validUntil) > Date.parse(pack.validUntil);
    return bounded(later ? { ...pack, validUntil: before.validUntil } : pack);
  }

  async function askServer(
    jobId: string,
    { binding, owner }: NonNullable<ReturnType<typeof holder>>,
    version: string,
    current: () => boolean,
  ): Promise<Outcome> {
    const visit = session.visit();
    // A refused job has no access left that a later refusal could end.
    const authority = refused(jobId) ? null : accessTo(jobId);
    set(jobId, { loading: true });
    // Queue this snapshot before sending the request. A later settlement cannot be in it.
    const recorded = store.recorded(owner).catch(() => new Set<string>());
    const answer = await request(
      binding,
      {
        path: `/api/field-sync/v1/jobs/${jobId}`,
        onForbidden: () => {
          if (current()) void refuse(jobId, version);
          // A new name replaced this request, not the access it was about.
          else if (authority) void refuse(jobId, version, authority);
        },
      },
      fieldWorkPackSchema,
    );
    if (answer.kind === 'ended' || !session.isLive(binding) || !current()) return 'ended';
    if (answer.kind === 'refused' && answer.verdict.code === FORBIDDEN.code) {
      await refuse(jobId, version);
      return 'gone';
    }
    const pack = answer.kind === 'ok' ? answer.value : null;
    const isTheirs =
      pack?.userId === owner.userId && pack.organizationId === owner.organizationId && pack.job.id === jobId;
    // Another person's pack is a fault of the server, and one that ended by this phone's clock cannot show.
    if (!pack || !isTheirs || Date.parse(pack.validUntil) <= Date.now()) {
      const noAnswer = answer.kind === 'offline' ? 'offline' : 'failed';
      if (refused(jobId)) set(jobId, GONE);
      else set(jobId, { loading: false, noAnswer });
      return noAnswer;
    }
    day.allowJob(jobId);
    const shown = open.get(jobId);
    if (shown) shown.visit = visit;
    const before = await recorded;
    if (!session.isLive(binding) || !current()) return 'ended';
    const previous = shown?.state.pack ?? null;
    const lasting = await throughBreak(pack, owner, previous);
    if (!session.isLive(binding) || !current()) return 'ended';
    const saved = await store
      .save(lasting, belongsHere(jobId) ? version : null, before, previous)
      .catch(() => ({
        pack: {
          ...lasting,
          materialLines: previous?.materialLines ?? {
            items: [],
            overflow: pack.materialLines.overflow || pack.materialLines.items.length > 0,
          },
        },
        notStored: true,
      }));
    if (!session.isLive(binding) || !current()) return 'ended';
    if (Date.parse(saved.pack.validUntil) <= Date.now()) {
      set(jobId, { loading: false, noAnswer: 'failed' });
      return 'failed';
    }
    show(jobId, saved.pack);
    set(jobId, { loading: false, noAnswer: null, notStored: saved.notStored });
    return saved.notStored ? 'failed' : 'ok';
  }

  /** Asks the server for the pack of `jobId`. Whoever asks meanwhile waits for the same answer. */
  function ask(jobId: string, held: NonNullable<ReturnType<typeof holder>>): Promise<Outcome> {
    // A link may name anything. Only an id reaches the address of a request.
    if (!uuidSchema.safeParse(jobId).success) {
      set(jobId, { loading: false, noAnswer: 'gone' });
      return Promise.resolve('gone');
    }
    const now = asking.get(jobId);
    if (now?.binding === held.binding) return now.done;
    const version = dayVersion();
    const asked = {
      binding: held.binding,
      version,
      recheck: refused(jobId),
      done: askServer(jobId, held, version, (): boolean => asking.get(jobId) === asked).finally(() => {
        if (asking.get(jobId) === asked) asking.delete(jobId);
      }),
    };
    asking.set(jobId, asked);
    return asked.done;
  }

  async function readKept(jobId: string, held: NonNullable<ReturnType<typeof holder>>): Promise<void> {
    if (day.restoring() || refused(jobId) || !belongsHere(jobId)) return;
    const pack = await store.read(held.owner, jobId).catch(() => null);
    const state = open.get(jobId)?.state;
    // The server may have been faster.
    if (pack && state && !state.pack && !refused(jobId) && session.isLive(held.binding) && belongsHere(jobId))
      show(jobId, pack);
  }

  /**
   * Deletes the kept packs that no longer belong on the phone, and names the others; null when the store
   * does not answer. While the clock is still loading they all stay, and once it failed the ones the server
   * let outlive the day.
   */
  async function tidy(owner: Owner): Promise<Map<string, KeptPack> | null> {
    try {
      const kept = await store.kept(owner);
      const { day: today, loading, storage } = day.state();
      const stays = ({ jobId, validUntil }: KeptPack): boolean => {
        if (refused(jobId)) return false;
        if (belongsHere(jobId)) return true;
        // A transient read failure leaves assignments unknown. Expired and foreign rows already left in kept().
        if (!today) return loading || storage === 'failed' || runningJob(clock) === undefined;
        if (runningJob(clock) !== undefined) return false;
        // On a start the day can load before the clock, which may run on this job.
        return !clock.state().failed || validUntil > Date.parse(today.validUntil);
      };
      const leaving = kept.filter((pack) => !stays(pack));
      if (leaving.length > 0)
        await store.remove(
          owner,
          leaving.map(({ jobId }) => jobId),
        );
      return new Map(kept.filter(stays).map((pack) => [pack.jobId, pack]));
    } catch {
      return null;
    }
  }

  /** Whether the server should be asked for the pack of `jobId` with a new answer of the day. */
  function isDue(jobId: string, kept: Map<string, KeptPack> | null): boolean {
    if (refused(jobId)) return day.refusedFor(jobId) !== dayVersion();
    const shown = open.get(jobId);
    if (shown && (!shown.state.pack || shown.state.noAnswer !== null || shown.visit !== session.visit()))
      return true;
    // A store that does not answer would take none of them.
    if (!kept || !belongsHere(jobId)) return false;
    const pack = kept.get(jobId);
    return (
      !pack || pack.dayVersion !== dayVersion() || Math.abs(Date.now() - pack.savedAt) >= REFRESH_AFTER_MS
    );
  }

  /** Gets the packs the phone lacks, one after the other. Without signal it stops: the next day answered goes on. */
  async function fetchPacks(
    held: NonNullable<ReturnType<typeof holder>>,
    today: FieldSyncToday,
  ): Promise<void> {
    const round = (latest += 1);
    // Their answers may replace a pack after `tidy` read it, also when they end before their turn.
    const outdated = new Map([...asking].filter(([, { version }]) => version !== today.version));
    const kept = await tidy(held.owner);
    const withheld = withheldJob(clock);
    for (const jobId of new Set([
      ...open.keys(),
      ...day.jobsToRecheck(),
      ...today.assignments.map((assignment) => assignment.jobId),
      // The clock keeps its pack beside the day, so nothing else notices when the person loses it.
      ...(withheld === undefined ? [] : [withheld]),
    ])) {
      if (round !== latest || !session.isLive(held.binding)) return;
      const pending = outdated.get(jobId);
      // Even if the day reverted to the kept version, this answer may still replace its pack.
      if (pending) {
        await pending.done;
        if (round !== latest || !session.isLive(held.binding)) return;
        if (day.refusedFor(jobId) === today.version) continue;
      } else if (!isDue(jobId, kept)) continue;
      if ((await ask(jobId, held)) === 'offline') return;
    }
  }

  /**
   * A job that starts changes its pack: its state, and how long the pack may stay past midnight. The
   * server answers both only once it recorded the start. A job the server withholds during its break may
   * no longer be the person's: the job itself decides.
   */
  async function followClock(held: NonNullable<ReturnType<typeof holder>>): Promise<void> {
    const { marker, settling, state } = clock.state().shown;
    const now = runningJob(clock);
    if (now === undefined || !state) return;
    const withheld = withheldJob(clock) !== undefined;
    if (running?.jobId === now && running.sessionId === state.sessionId && running.withheld === withheld)
      return;
    // Even an unsent departure ends the extension. A queued return needs its own confirmed refresh.
    running = undefined;
    if (marker !== null || settling) return;
    const start = { jobId: now, sessionId: state.sessionId, withheld };
    running = start;
    const pending = now && asking.get(now);
    // The next sign of the clock tries again what did not get through.
    const again = (): void => {
      if (session.isLive(held.binding) && running === start) running = undefined;
    };
    const kept = await tidy(held.owner);
    if (!kept) return again();
    if (now === null || !session.isLive(held.binding)) return;
    if (pending) await pending.done;
    if (!session.isLive(held.binding) || running !== start || runningJob(clock) !== now || refused(now))
      return;
    const outcome = await ask(now, held);
    if (outcome === 'offline' || outcome === 'failed') again();
  }

  /** Follows the session, the day and the clock. Another person or organization starts with nothing. */
  function follow(): void {
    const held = holder();
    if ((held?.binding ?? null) !== shownFor) {
      // A new name or role of the same person changes the binding too. A refusal on its way still counts.
      if (shownFor && !session.isLive(shownFor)) access.clear();
      shownFor = held?.binding ?? null;
      seenDay = fetchedFor = null;
      running = undefined;
      latest += 1;
      previousJob = undefined;
      basis = null;
      asking.clear();
      for (const [jobId, shown] of open) {
        clearTimeout(shown.ending);
        delete shown.visit;
        set(jobId, NO_PACK);
        if (held) void ask(jobId, held);
      }
      // Also without signal nothing of another organization stays.
      if (held) void tidy(held.owner);
    }
    if (!held) return;
    // The timer of an app that slept past a pack's end comes late.
    const { day: today, loading, noAnswer, storage } = day.state();
    const restored = wasRestoring && !day.restoring();
    wasRestoring = day.restoring();
    const currentJob = runningJob(clock);
    const left = previousJob;
    if (currentJob !== undefined) {
      previousJob = currentJob;
      // The visible clock can leave before the next day arrives or any time event reaches the server.
      if (left && left !== currentJob && !belongsHere(left))
        void store.remove(held.owner, [left]).catch(() => undefined);
    }
    for (const jobId of new Set([...open.keys(), ...asking.keys(), ...access.keys()])) {
      const state = open.get(jobId)?.state;
      if (refused(jobId)) {
        if (asking.get(jobId)?.recheck === false || access.has(jobId) || (state && state.noAnswer !== 'gone'))
          clear(jobId, GONE);
        continue;
      }
      const pack = state?.pack;
      if (pack && Date.parse(pack.validUntil) <= Date.now()) set(jobId, { pack: null });
      const wasAssigned = seenDay?.assignments.some((job) => job.jobId === jobId);
      if (belongsHere(jobId)) {
        // The day or the clock may have changed what keeps the pack.
        if (pack && bounded(pack) !== pack) show(jobId, pack);
        // A link can open the visit before either the stored day or the clock has loaded.
        if (state && !pack && (restored || (!wasAssigned && left !== jobId))) void readKept(jobId, held);
        continue;
      }
      const removed = seenDay !== today && wasAssigned;
      const clockLeft = left === jobId && currentJob !== undefined && currentJob !== jobId;
      if (removed || clockLeft) {
        clear(jobId, today ? NO_PACK : { ...NO_PACK, loading: false, noAnswer: 'offline' });
        if (clockLeft && open.has(jobId)) void ask(jobId, held);
      }
    }
    // Either may settle last, and what `tidy` left for want of an answer goes then.
    let basisNow: typeof basis = null;
    if (today !== null || (!loading && storage !== 'failed')) {
      if (currentJob !== undefined) basisNow = 'clock';
      else if (clock.state().failed) basisNow = 'no clock';
    }
    const answered = today !== null && !loading && noAnswer === null && today !== fetchedFor;
    if (answered) {
      seenDay = fetchedFor = today;
      void fetchPacks(held, today);
    } else if (today !== seenDay || (basisNow !== null && basisNow !== basis)) {
      seenDay = today;
      void tidy(held.owner);
    }
    basis = basisNow;
    void followClock(held);
  }
  session.subscribe(follow);
  day.subscribe(follow);
  clock.subscribe(follow);

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    refuse,
    dayVersion,
    documentAccess: (jobId: string): symbol | undefined =>
      open.get(jobId)?.state.pack ? accessTo(jobId) : undefined,
    state: (jobId: string): PackState => open.get(jobId)?.state ?? (refused(jobId) ? GONE : NO_PACK),
    /** Shows the pack of `jobId` while a screen is open. The returned function ends that. */
    watch(jobId: string): () => void {
      const shown = open.get(jobId) ?? { state: refused(jobId) ? GONE : NO_PACK, watchers: 0 };
      shown.watchers += 1;
      open.set(jobId, shown);
      const held = holder();
      if (shown.watchers === 1 && held) {
        void ask(jobId, held);
        void readKept(jobId, held);
      }
      return () => {
        shown.watchers -= 1;
        if (shown.watchers > 0) return;
        clearTimeout(shown.ending);
        open.delete(jobId);
      };
    },
    /** Asks the server for the pack again, and stores it. The phone's store may read by now what it could not. */
    async reload(jobId: string): Promise<void> {
      const held = holder();
      if (held) await Promise.all([ask(jobId, held), readKept(jobId, held)]);
    },
    /** Reads the pack anew after the server recorded something: an answer already on its way may be from before. */
    async renew(jobId: string): Promise<Outcome> {
      const held = holder();
      if (!held) return 'ended';
      await asking.get(jobId)?.done;
      return session.isLive(held.binding) ? ask(jobId, held) : 'ended';
    },
  };
}
