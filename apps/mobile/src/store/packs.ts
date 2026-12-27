import { FORBIDDEN } from '@werkflow/contracts/outcomes';
import type { FieldSyncToday } from '@werkflow/contracts/today';
import { uuidSchema } from '@werkflow/contracts/uuid';
import { fieldWorkPackSchema, type FieldWorkPack } from '@werkflow/contracts/work-pack';
import { isSameLocalDay } from '@werkflow/domain/berlin';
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

/** The one job the person is clocked in on, also through a break; null for none, undefined while the phone does not know. */
function runningJob(clock: Pick<ReturnType<typeof createClock>, 'state'>): string | null | undefined {
  const { state } = clock.state().shown;
  if (!state) return undefined;
  return state.isClockedIn ? (state.activeJobId ?? state.resumeActivity?.jobId ?? null) : null;
}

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
  day: Pick<ReturnType<typeof createDay>, 'state' | 'subscribe'>;
  clock: Pick<ReturnType<typeof createClock>, 'state' | 'subscribe'>;
}) {
  /** The jobs a screen shows. */
  const open = new Map<string, Shown>();
  const asking = new Map<string, { binding: Binding; done: Promise<Outcome> }>();
  /** Jobs the server refused, with the day that still named them: no later answer with that day asks again. */
  const refused = new Map<string, string>();
  let shownFor: Binding | null = null;
  let seenDay: FieldSyncToday | null = null;
  /** The last day whose packs were fetched. */
  let fetchedFor: FieldSyncToday | null = null;
  let running: string | null | undefined;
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
  /** The phone keeps the packs of the day's jobs, and the one the person is clocked in on. */
  const belongsHere = (jobId: string): boolean =>
    jobId === runningJob(clock) ||
    (day.state().day?.assignments.some((assignment) => assignment.jobId === jobId) ?? false);

  /** Shows `pack` until it ends. The phone must not show it a moment longer, also when the app stays open. */
  function show(jobId: string, pack: FieldWorkPack): void {
    const shown = open.get(jobId);
    if (!shown) return;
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
    clearTimeout(open.get(jobId)?.ending);
    set(jobId, state);
  }

  async function refuse(jobId: string): Promise<void> {
    const held = holder();
    if (!held) return;
    refused.set(jobId, dayVersion());
    clear(jobId, GONE);
    await store.remove(held.owner, [jobId]).catch(() => undefined);
  }

  async function askServer(
    jobId: string,
    { binding, owner }: NonNullable<ReturnType<typeof holder>>,
    current: () => boolean,
  ): Promise<Outcome> {
    const version = dayVersion();
    const visit = session.visit();
    set(jobId, { loading: true });
    const answer = await request(binding, { path: `/api/field-sync/v1/jobs/${jobId}` }, fieldWorkPackSchema);
    if (answer.kind === 'ended' || !session.isLive(binding) || !current()) return 'ended';
    if (answer.kind === 'refused' && answer.verdict.code === FORBIDDEN.code) {
      await refuse(jobId);
      return 'gone';
    }
    const pack = answer.kind === 'ok' ? answer.value : null;
    const isTheirs =
      pack?.userId === owner.userId && pack.organizationId === owner.organizationId && pack.job.id === jobId;
    // Another person's pack is a fault of the server, and one that ended by this phone's clock cannot show.
    if (!pack || !isTheirs || Date.parse(pack.validUntil) <= Date.now()) {
      const noAnswer = answer.kind === 'offline' ? 'offline' : 'failed';
      if (refused.has(jobId)) set(jobId, GONE);
      else set(jobId, { loading: false, noAnswer });
      return noAnswer;
    }
    refused.delete(jobId);
    const shown = open.get(jobId);
    if (shown) shown.visit = visit;
    show(jobId, pack);
    set(jobId, { loading: false, noAnswer: null });
    if (!belongsHere(jobId)) return 'ok';
    const notStored = await store.save(pack, version).then(
      () => false,
      () => true,
    );
    if (session.isLive(binding)) set(jobId, { notStored });
    return 'ok';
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
    const asked = {
      binding: held.binding,
      done: askServer(jobId, held, (): boolean => asking.get(jobId) === asked).finally(() => {
        if (asking.get(jobId) === asked) asking.delete(jobId);
      }),
    };
    asking.set(jobId, asked);
    return asked.done;
  }

  /** What a screen that opens shows: the kept pack at once, then the server's. */
  async function load(jobId: string): Promise<void> {
    const held = holder();
    if (!held) return;
    const answered = ask(jobId, held);
    const pack = refused.has(jobId) ? null : await store.read(held.owner, jobId).catch(() => null);
    const state = open.get(jobId)?.state;
    // The server may have been faster.
    if (
      pack &&
      state &&
      !state.pack &&
      !refused.has(jobId) &&
      session.isLive(held.binding) &&
      (belongsHere(jobId) || (!day.state().day && isSameLocalDay(new Date(pack.confirmedAt), new Date())))
    )
      show(jobId, pack);
    await answered;
  }

  /**
   * Deletes the kept packs that no longer belong on the phone, and names the others; null when the store
   * does not answer. A pack the server let outlive the day stays while the phone does not know the clock.
   */
  async function tidy(owner: Owner): Promise<Map<string, KeptPack> | null> {
    try {
      const kept = await store.kept(owner);
      const today = day.state().day;
      const stays = ({ jobId, validUntil, savedAt }: KeptPack): boolean => {
        if (refused.has(jobId)) return false;
        if (belongsHere(jobId)) return true;
        if (!today) return runningJob(clock) === undefined || isSameLocalDay(new Date(savedAt), new Date());
        return runningJob(clock) === undefined && validUntil > Date.parse(today.validUntil);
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
    if (refused.get(jobId) === dayVersion()) return false;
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
    const kept = await tidy(held.owner);
    for (const jobId of new Set([
      ...open.keys(),
      ...today.assignments.map((assignment) => assignment.jobId),
    ])) {
      if (round !== latest || !session.isLive(held.binding)) return;
      if (isDue(jobId, kept) && (await ask(jobId, held)) === 'offline') return;
    }
  }

  /**
   * A job that starts changes its pack: its state, and how long the pack may stay past midnight. The
   * server answers both only once it recorded the start.
   */
  async function followClock(held: NonNullable<ReturnType<typeof holder>>): Promise<void> {
    const { marker, settling } = clock.state().shown;
    if (marker !== null || settling) return;
    const now = runningJob(clock);
    if (now === running || now === undefined) return;
    running = now;
    const pending = now && asking.get(now);
    const kept = await tidy(held.owner);
    if (now === null || !kept || !session.isLive(held.binding)) return;
    const outlivesDay = (kept.get(now)?.validUntil ?? 0) > Date.parse(day.state().day?.validUntil ?? '');
    if (outlivesDay) return;
    if (pending) await pending.done;
    if (!session.isLive(held.binding) || running !== now || runningJob(clock) !== now || refused.has(now))
      return;
    if ((await ask(now, held)) === 'offline' && session.isLive(held.binding) && running === now)
      running = undefined;
  }

  /** Follows the session, the day and the clock. Another person or organization starts with nothing. */
  function follow(): void {
    const held = holder();
    if ((held?.binding ?? null) !== shownFor) {
      shownFor = held?.binding ?? null;
      seenDay = fetchedFor = null;
      running = undefined;
      latest += 1;
      refused.clear();
      asking.clear();
      for (const [jobId, shown] of open) {
        clearTimeout(shown.ending);
        delete shown.visit;
        set(jobId, NO_PACK);
        if (held) void load(jobId);
      }
      // Also without signal nothing of another organization stays.
      if (held) void tidy(held.owner);
    }
    if (!held) return;
    // The timer of an app that slept past a pack's end comes late.
    const { day: today, loading, noAnswer } = day.state();
    for (const [jobId, { state }] of open) {
      if (state.pack && Date.parse(state.pack.validUntil) <= Date.now()) set(jobId, { pack: null });
      if (belongsHere(jobId) || refused.has(jobId)) continue;
      const removed = seenDay !== today && seenDay?.assignments.some((job) => job.jobId === jobId);
      const overnight = state.pack && !isSameLocalDay(new Date(state.pack.confirmedAt), new Date());
      if (removed || (overnight && runningJob(clock) !== undefined))
        clear(jobId, today ? NO_PACK : { ...NO_PACK, loading: false, noAnswer: 'offline' });
    }
    const answered = today !== null && !loading && noAnswer === null && today !== fetchedFor;
    if (answered) {
      seenDay = fetchedFor = today;
      void fetchPacks(held, today);
    } else if (today !== seenDay) {
      seenDay = today;
      void tidy(held.owner);
    }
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
    state: (jobId: string): PackState => open.get(jobId)?.state ?? (refused.has(jobId) ? GONE : NO_PACK),
    /** Shows the pack of `jobId` while a screen is open. The returned function ends that. */
    watch(jobId: string): () => void {
      const shown = open.get(jobId) ?? { state: refused.has(jobId) ? GONE : NO_PACK, watchers: 0 };
      shown.watchers += 1;
      open.set(jobId, shown);
      if (shown.watchers === 1) void load(jobId);
      return () => {
        shown.watchers -= 1;
        if (shown.watchers > 0) return;
        clearTimeout(shown.ending);
        open.delete(jobId);
      };
    },
    /** Asks the server for the pack again, and stores it. */
    async reload(jobId: string): Promise<void> {
      const held = holder();
      if (held) await ask(jobId, held);
    },
  };
}
