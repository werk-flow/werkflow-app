import type { AnswerRule } from '@/operations/operation-store';
import { createPasses, ownerOf } from '@/operations/passes';
import type { createFieldSyncClient } from '@/api/field-sync-client';
import {
  recentAnswerSchema,
  searchAnswerSchema,
  type Article,
  type Recent,
  type RecentStore,
} from '@/material/articles';
import type { BookingStore, NewBooking, StoredBooking } from '@/material/booking-store';
import { bookingNoteSchema, type Action, type BookedArticle, type Place } from '@/material/lines';
import { watchLosses } from '@/session/losses';
import type { AppSession, Binding } from '@/session/session';
import type { Owner } from '@/store/day-store';
import type { createPacks } from '@/store/packs';

export type MaterialState = {
  /** What the person booked here and the job's pack does not count yet. */
  readonly bookings: readonly StoredBooking[];
  readonly recent: Recent | null;
  readonly recentFailed: boolean;
  readonly read: 'unavailable' | 'loading' | 'ready' | 'failed';
};

/** A booking as its form opens. Its ids belong to the form, so a second tap on its button makes no second booking. */
export type BookingDraft = {
  readonly owner: Owner;
  /** The session's generation that opened the form. A lost membership voids it (session/losses.ts). */
  readonly openedIn: number;
  readonly operationId: string;
  readonly jobId: string;
  readonly jobLabel: string;
  readonly action: Action;
  readonly lineId: string;
  readonly newLine: boolean;
  readonly article: BookedArticle;
  /** The refused booking this one is made anew from. */
  readonly replaces: string | null;
};
type Entries = { quantity: number; place: Place | null; note: string };

/** `failed` and `offline`: no answer. `more`: the search found more than it shows. */
export type SearchResult = { articles: readonly Article[]; more: boolean } | 'offline' | 'failed';

const NOTHING: MaterialState = { bookings: [], recent: null, recentFailed: false, read: 'unavailable' };
/** As old as a kept pack may get (store/packs.ts). A booking the server took asks for the list anew at once. */
const REFRESH_AFTER_MS = 3 * 60 * 60 * 1000;
/** The longest search the server takes. */
const LONGEST_SEARCH = 80;

/**
 * The person's bookings of material and the articles they can book without signal
 * (docs/technical/phone-store.md, "Material"). A booking is stored with its operation, goes out through
 * the one box, and leaves the phone once the job's pack was read after it.
 */
export function createMaterial({
  session,
  request,
  store,
  recents,
  packs,
  sendOperations,
  createId,
}: {
  session: AppSession;
  request: ReturnType<typeof createFieldSyncClient>['request'];
  store: BookingStore;
  recents: RecentStore;
  packs: Pick<ReturnType<typeof createPacks>, 'renew'>;
  sendOperations: () => Promise<void>;
  createId: () => string;
}) {
  let state = NOTHING;
  let shownFor: Binding | null = null;
  /** Refusals whose job was already refreshed during this session. */
  const refreshedRefusals = new Set<string>();
  const listeners = new Set<() => void>();
  const isLost = watchLosses(session);
  function set(change: Partial<MaterialState>): void {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }

  /** Shows what the phone holds for the signed-in person. */
  async function refresh(): Promise<void> {
    const binding = session.binding();
    const owner = binding && ownerOf(binding);
    if (!owner) return;
    try {
      const bookings = await store.read(owner);
      if (session.isLive(binding)) set({ bookings, read: 'ready' });
    } catch (error) {
      // The write may already have committed. Other lists must read their own view of it.
      if (session.isLive(binding)) set({ read: 'failed' });
      throw error;
    }
  }

  /** Reads the packs of the jobs with an answered booking again. Answers whether the server can be reached. */
  async function renewPacks(binding: Binding, bookings: readonly StoredBooking[]): Promise<boolean> {
    // A read just after saving may have failed. The committed booking, even a use without a job
    // in its payload, names the job that needs a fresh pack.
    const due = bookings.filter(
      ({ state, operationId }) =>
        state === 'recorded' || (state === 'refused' && !refreshedRefusals.has(operationId)),
    );
    for (const jobId of new Set(due.map((booking) => booking.jobId))) {
      if (!session.isLive(binding)) return false;
      const outcome = await packs.renew(jobId);
      if (!session.isLive(binding)) return false;
      if (outcome === 'offline') return false;
      // Losing access to this job can end its request while the session is still live.
      if (outcome === 'failed') continue;
      for (const booking of due)
        if (booking.jobId === jobId && booking.state === 'refused')
          refreshedRefusals.add(booking.operationId);
    }
    return true;
  }

  async function renewRecent(binding: Binding, owner: Owner): Promise<void> {
    const answer = await request(binding, { path: '/api/field-sync/v1/material/recent' }, recentAnswerSchema);
    if (!session.isLive(binding)) return;
    if (answer.kind !== 'ok') {
      if (!state.recent) set({ recentFailed: true });
      return;
    }
    const recent = { articles: answer.value.items, savedAt: Date.now() };
    set({ recent, recentFailed: false });
    // One that is not stored is asked for again after the next start.
    await recents.save(owner, recent).catch(() => undefined);
  }

  async function readRecent(binding: Binding, owner: Owner) {
    try {
      const recent = await recents.read(owner);
      if (session.isLive(binding) && recent && !state.recent) set({ recent, recentFailed: false });
    } catch {
      if (session.isLive(binding) && !state.recent) set({ recentFailed: true });
    }
  }

  /** After the bookings are out: the packs that count them, and the list of recent articles when it is due. */
  const catchUp = createPasses(session, async (binding, owner) => {
    await sendOperations();
    const bookings = await store.read(owner);
    const booked = bookings.some((booking) => booking.state === 'recorded');
    const reached = await renewPacks(binding, bookings);
    await refresh();
    const age = Math.abs(Date.now() - (state.recent?.savedAt ?? 0));
    if (reached && (booked || age >= REFRESH_AFTER_MS)) await renewRecent(binding, owner);
  });

  const answered: AnswerRule = (database, owner, operation, answer) =>
    store.answered(database, owner, operation.operationId, answer);

  function settled() {
    void refresh().catch(() => undefined);
    void catchUp();
  }

  /** Another person or organization starts with what the phone holds for them. */
  session.subscribe(() => {
    const binding = session.binding();
    if (binding === shownFor) return;
    shownFor = binding;
    refreshedRefusals.clear();
    const owner = binding && ownerOf(binding);
    set(owner ? { ...NOTHING, read: 'loading' } : NOTHING);
    if (!owner) return;
    void refresh().catch(() => undefined);
    void readRecent(binding, owner);
  });

  /** Fixes a booking for the signed-in person. Without `lineId` its take makes a new line. */
  function begin({
    jobId,
    jobLabel,
    action,
    article: { itemId, name, unit },
    lineId,
    replaces,
  }: Pick<BookingDraft, 'jobId' | 'jobLabel' | 'action' | 'article' | 'replaces'> & {
    lineId: string | null;
  }): BookingDraft | null {
    const binding = session.binding();
    const owner = binding && ownerOf(binding);
    if (!owner || session.isOutdated()) return null;
    return {
      owner,
      openedIn: binding.generation,
      operationId: createId(),
      jobId,
      jobLabel,
      action,
      lineId: lineId ?? createId(),
      newLine: lineId === null,
      article: { itemId, name, unit },
      replaces,
    };
  }

  /** Puts a booking on the phone, then sends. After `not_saved` the same one can be saved again. */
  async function save(
    draft: BookingDraft,
    entries: Entries,
  ): Promise<'on_device' | 'not_saved' | 'invalid_note'> {
    const { owner, openedIn, replaces, article, ...rest } = draft;
    if (isLost(owner, openedIn)) return 'not_saved';
    const { place, quantity } = entries;
    const note = bookingNoteSchema.safeParse(entries.note);
    if (!note.success) return 'invalid_note';
    const booking: NewBooking = {
      ...rest,
      ...article,
      quantity,
      location: place && { id: place.id, name: place.name },
      note: note.data || null,
      capturedAt: new Date().toISOString(),
    };
    try {
      await store.save(owner, booking, replaces);
    } catch {
      return 'not_saved';
    }
    // The booking is on the phone. A screen that could not read it does so with the next answer.
    if (!session.binding()) set(NOTHING);
    else await refresh().catch(() => undefined);
    void sendOperations();
    return 'on_device';
  }

  /** Deletes a refused booking. Answers whether the phone did. */
  async function remove(operationId: string): Promise<boolean> {
    const binding = session.binding();
    const owner = binding && ownerOf(binding);
    if (!owner) return false;
    try {
      await store.remove(owner, operationId);
    } catch {
      return false;
    }
    // A committed deletion can release other bookings even if the list still shows the old one.
    await refresh().catch(() => undefined);
    void sendOperations();
    return true;
  }

  /** Deletes the bookings a lost membership stopped, once their time is over. */
  async function forgetLost(now: Date): Promise<boolean> {
    const changed = await store.forgetLost(now);
    if (changed) await refresh().catch(() => undefined);
    return changed;
  }

  /** Searches the catalog. It needs signal: the phone never holds the catalog. */
  async function search(query: string): Promise<SearchResult> {
    const binding = session.binding();
    if (!binding) return 'failed';
    const text = query
      .trim()
      .slice(0, LONGEST_SEARCH)
      .replace(/[\uD800-\uDBFF]$/, '');
    let q: string;
    try {
      q = encodeURIComponent(text);
    } catch {
      return 'failed';
    }
    const answer = await request(
      binding,
      { path: `/api/field-sync/v1/material/search?q=${q}` },
      searchAnswerSchema,
    );
    if (answer.kind !== 'ok') return answer.kind === 'offline' ? 'offline' : 'failed';
    const { items, nextCursor } = answer.value;
    return {
      articles: items.sort((a, b) => a.name.localeCompare(b.name, 'de')),
      more: nextCursor !== null,
    };
  }

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    state: (): MaterialState => state,
    refresh,
    async retryRecent() {
      const binding = session.binding();
      const owner = binding && ownerOf(binding);
      if (!owner) return;
      await readRecent(binding, owner);
      if (session.isLive(binding) && !state.recent) await renewRecent(binding, owner);
    },
    counted(ids: ReadonlySet<string>) {
      set({ bookings: state.bookings.filter(({ operationId }) => !ids.has(operationId)) });
    },
    answered,
    settled,
    begin,
    save,
    remove,
    forgetLost,
    search,
    /** Only fresh stock can supersede what the picker already showed. */
    async article({ itemId, name }: BookedArticle): Promise<Article | 'failed' | null> {
      const found = await search(name);
      return typeof found === 'string' ? 'failed' : (found.articles.find(({ id }) => id === itemId) ?? null);
    },
  };
}
