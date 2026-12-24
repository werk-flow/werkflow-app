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
import type { Action, BookedArticle, Place } from '@/material/lines';
import type { AppSession, Binding } from '@/session/session';
import type { Owner } from '@/store/day-store';
import type { createPacks } from '@/store/packs';

export type MaterialState = {
  /** What the person booked here and the job's pack does not count yet. */
  readonly bookings: readonly StoredBooking[];
  readonly recent: Recent | null;
};

/** A booking as its form opens. Its ids belong to the form, so a second tap on its button makes no second booking. */
export type BookingDraft = {
  readonly owner: Owner;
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

const NOTHING: MaterialState = { bookings: [], recent: null };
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
  /** Jobs with a booking the server refused since their pack was read. */
  const refusedJobs = new Set<string>();
  const listeners = new Set<() => void>();
  function set(change: Partial<MaterialState>): void {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }

  /** Shows what the phone holds for the signed-in person. */
  async function refresh(): Promise<void> {
    const binding = session.binding();
    const owner = binding && ownerOf(binding);
    if (!owner) return;
    const bookings = await store.read(owner);
    if (session.isLive(binding)) set({ bookings });
  }

  /** Reads the packs of the jobs with an answered booking again. Answers whether the server can be reached. */
  async function renewPacks(owner: Owner): Promise<boolean> {
    const recorded = (await store.read(owner)).filter((booking) => booking.state === 'recorded');
    for (const jobId of new Set([...recorded.map((booking) => booking.jobId), ...refusedJobs])) {
      const outcome = await packs.renew(jobId);
      if (outcome === 'offline' || outcome === 'ended') return false;
      if (outcome === 'failed') continue;
      refusedJobs.delete(jobId);
      // The pack that came counts them, or the job is no longer this person's.
      await store.forget(
        recorded.filter((booking) => booking.jobId === jobId).map(({ operationId }) => operationId),
      );
    }
    return true;
  }

  async function renewRecent(binding: Binding, owner: Owner): Promise<void> {
    const answer = await request(binding, { path: '/api/field-sync/v1/material/recent' }, recentAnswerSchema);
    if (answer.kind !== 'ok' || !session.isLive(binding)) return;
    const recent = { articles: answer.value.items, savedAt: Date.now() };
    set({ recent });
    // One that is not stored is asked for again after the next start.
    await recents.save(owner, recent).catch(() => undefined);
  }

  /** After the bookings are out: the packs that count them, and the list of recent articles when it is due. */
  const catchUp = createPasses(session, async (binding, owner) => {
    await sendOperations();
    const booked = (await store.read(owner)).some((booking) => booking.state === 'recorded');
    const reached = await renewPacks(owner);
    await refresh();
    const age = Math.abs(Date.now() - (state.recent?.savedAt ?? 0));
    if (reached && (booked || age >= REFRESH_AFTER_MS)) await renewRecent(binding, owner);
  });

  /** What the server's answer to a booking changes. The reads behind it wait until the answer is stored. */
  const answered: AnswerRule = async (database, owner, operation, answer) => {
    const wish = await store.answered(database, owner, operation.operationId, answer);
    if (answer.means === 'waiting') return wish;
    if (answer.means === 'refused')
      for (const { operationId, jobId } of state.bookings)
        if (operationId === operation.operationId) refusedJobs.add(jobId);
    void refresh().catch(() => undefined);
    void catchUp();
    return wish;
  };

  /** Another person or organization starts with what the phone holds for them. */
  session.subscribe(() => {
    const binding = session.binding();
    if (binding === shownFor) return;
    shownFor = binding;
    refusedJobs.clear();
    set(NOTHING);
    const owner = binding && ownerOf(binding);
    if (!owner) return;
    void refresh().catch(() => undefined);
    recents.read(owner).then(
      (recent) => session.isLive(binding) && state.recent === null && set({ recent }),
      () => undefined,
    );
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
    if (!owner) return null;
    return {
      owner,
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
  async function save(draft: BookingDraft, entries: Entries): Promise<'on_device' | 'not_saved'> {
    const { owner, replaces, article, ...rest } = draft;
    const { place, quantity, note } = entries;
    const booking: NewBooking = {
      ...rest,
      ...article,
      quantity,
      location: place && { id: place.id, name: place.name },
      note: note.trim() || null,
      capturedAt: new Date().toISOString(),
    };
    try {
      await store.save(owner, booking, replaces);
    } catch {
      return 'not_saved';
    }
    // The booking is on the phone. A screen that could not read it does so with the next answer.
    await refresh().catch(() => undefined);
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
      await refresh();
    } catch {
      return false;
    }
    void sendOperations();
    return true;
  }

  /** Searches the catalog. It needs signal: the phone never holds the catalog. */
  async function search(query: string): Promise<SearchResult> {
    const binding = session.binding();
    if (!binding) return 'failed';
    const q = encodeURIComponent(query.trim().slice(0, LONGEST_SEARCH));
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
    answered,
    begin,
    save,
    remove,
    search,
    /** An article with its stock: from the server, or else as the phone last saw it. */
    async article({ itemId, name }: BookedArticle): Promise<Article | null> {
      const found = await search(name);
      const named = ({ id }: Article): boolean => id === itemId;
      return (
        (typeof found === 'string' ? undefined : found.articles.find(named)) ??
        state.recent?.articles.find(named) ??
        null
      );
    },
  };
}
