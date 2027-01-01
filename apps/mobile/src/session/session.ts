import type { FieldSyncMe } from '@werkflow/contracts/me';
import type { Auth, NoAnswer, SignInResult } from '@/session/auth';
import type { SessionStore, SessionTokens, StoredSession } from '@/session/session-store';

/**
 * Whom a request belongs to. Each sign-in and each choice of an organization counts `generation` up, so
 * older work never goes out under the new one, not even when the same person or organization returns.
 */
export type Binding = {
  readonly userId: string;
  /** Null until the server has named the organization of this session. */
  readonly organizationId: string | null;
  readonly generation: number;
  /** The generation of the sign-in itself: a choice of an organization keeps it. */
  readonly signIn: number;
};

/**
 * `expired`: Supabase Auth ended the session. `forbidden`: the person lost the organization of the session.
 * `no_membership`: the server named none at all, so the work of every organization is lost.
 */
export type EndReason = 'expired' | 'forbidden' | 'no_membership';

/**
 * What the last check with the server said. `entering` and `restored` wait for the first answer: after
 * a sign-in the app stays closed until then, after a start it opens with the session it kept.
 * `outdated`: the server no longer answers this version of the app.
 */
export type AccessCheck = 'entering' | 'restored' | 'confirmed' | 'outdated' | NoAnswer;

export type SessionState =
  | { readonly status: 'loading' }
  /** `wipeFailed`: the phone could not delete the stored session, or neither mark nor delete it yet. */
  | { readonly status: 'signedOut'; readonly reason: EndReason | null; readonly wipeFailed: boolean }
  | { readonly status: 'signedIn'; readonly check: AccessCheck };

export type Access = { kind: 'token'; token: string } | { kind: 'ended' | NoAnswer };

/** A token that ends within this time is renewed before it is used. */
const RENEW_BEFORE_MS = 60_000;

/** One sign-in: once `live` is another object, everything that still waits for this one is void. */
type Live = {
  binding: Binding;
  tokens: SessionTokens;
  me: FieldSyncMe | null;
  renewal: Promise<'renewed' | NoAnswer> | null;
};

/** The app's one session: who is signed in, with which token, and when that ends. */
export function createSession({ store, auth }: { store: SessionStore; auth: Auth }) {
  let state: SessionState = { status: 'loading' };
  let live: Live | null = null;
  let generation = 0;
  let foreground = true;
  /**
   * The server's newest refusal of this version of the app; null while it answers the app. That is no
   * fact about the person, so it outlives a sign-out, and only an answer that accepts the app ends it. The
   * phone does not store it: without signal nobody can update, and a new version must not start blocked
   * (decision 0013).
   */
  let refusal: symbol | null = null;
  let lastBlock: symbol | null = null;
  /** How often the app was opened or came back. */
  let visits = 1;
  const listeners = new Set<() => void>();
  /** Writes to the store run one after the other, so a late one never brings back an ended session. */
  let writes: Promise<void> = Promise.resolve();

  function notify(): void {
    for (const listener of listeners) listener();
  }
  function setState(next: SessionState): void {
    state = next;
    notify();
  }
  function write(job: () => Promise<void>): Promise<void> {
    const done = writes.then(job);
    writes = done.catch(() => undefined);
    return done;
  }
  function begin(session: StoredSession, check: AccessCheck): void {
    generation += 1;
    const { organizationId, me, ...tokens } = session;
    const binding = { userId: tokens.userId, organizationId, generation, signIn: generation };
    live = { binding, tokens, me, renewal: null };
    setState({ status: 'signedIn', check });
  }
  /**
   * Stores the session as it is when its turn comes. A sign-out meanwhile wins. If the write fails, the
   * phone forgets the session, because the older one there has a used token or no organization: this
   * start goes on, and the next one asks to sign in unless a later write works.
   */
  function keep(current: Live): void {
    void write(async () => {
      if (live !== current) return;
      const { tokens, binding, me } = current;
      const session = { ...tokens, organizationId: binding.organizationId, me };
      await store.save(session, 'current').catch(() => store.clear());
    }).catch(() => undefined);
  }
  /** Deletes the stored session. Until that worked, the signed-out state says so. */
  async function wipe(): Promise<void> {
    const wipeFailed = await write(async () => {
      if (!live) await store.clear();
    }).then(
      () => false,
      () => true,
    );
    if (state.status === 'signedOut') setState({ ...state, wipeFailed });
  }
  function liveFor(binding: Binding): Live | null {
    const now = live?.binding;
    return now?.generation === binding.generation &&
      now.userId === binding.userId &&
      now.organizationId === binding.organizationId
      ? live
      : null;
  }

  /** Opens the app with the session this phone kept. */
  async function restore(): Promise<void> {
    // A phone that does not answer opens nothing, and deletes nothing: the next start asks again.
    const stored = await store.load().catch(() => undefined);
    if (state.status !== 'loading') return;
    if (stored) return begin(stored, 'restored');
    setState({ status: 'signedOut', reason: null, wipeFailed: false });
    // The app may have closed before the end of the last session had deleted everything.
    if (stored === null) await wipe();
  }

  async function signIn(email: string, password: string): Promise<'signed_in' | SignInFailure> {
    const result = await auth.signIn(email, password);
    if (result.kind !== 'session') return result.kind;
    const session = { ...result.tokens, organizationId: null, me: null };
    try {
      await write(async () => {
        await store.save(session, 'new');
        begin(session, 'entering');
      });
    } catch {
      // A session this phone cannot keep safely is none.
      void auth.revoke(result.tokens.accessToken);
      return 'failed';
    }
    return 'signed_in';
  }

  /** Ends the session of `binding` and wipes it from the phone. A later session stays untouched. */
  function end(binding: Binding, reason: EndReason | null): void {
    if (!liveFor(binding)) return;
    live = null;
    // Without the mark the session is not over before its deletion worked, so the page says so until then.
    setState({ status: 'signedOut', reason, wipeFailed: !store.markEnded() });
    void wipe();
  }

  /** Signs this phone out. Works without signal: the phone forgets the session first, then tells the server. */
  function signOutHere(): void {
    if (!live) return;
    const { accessToken } = live.tokens;
    end(live.binding, null);
    void auth.revoke(accessToken);
  }

  async function renew(current: Live): Promise<'renewed' | NoAnswer> {
    const result = await auth.refresh(current.tokens.refreshToken);
    if (result.kind === 'rejected') {
      end(current.binding, 'expired');
      return 'failed';
    }
    if (result.kind !== 'session') return result.kind;
    // Another person's answer is a fault of the server and says nothing about this session.
    if (result.tokens.userId !== current.binding.userId) return 'failed';
    current.tokens = result.tokens;
    keep(current);
    return 'renewed';
  }

  /**
   * The token for a request of `binding`, renewed when it is about to end or when it is `rejected`, the
   * one the server just refused. While the app is in the background it renews nothing.
   */
  async function accessToken(binding: Binding, rejected?: string): Promise<Access> {
    const current = liveFor(binding);
    if (!current) return { kind: 'ended' };
    const { accessToken: token, expiresAt } = current.tokens;
    if (token !== rejected && expiresAt * 1000 - Date.now() > RENEW_BEFORE_MS)
      return { kind: 'token', token };
    if (!foreground) return { kind: 'failed' };
    current.renewal ??= renew(current).finally(() => (current.renewal = null));
    const outcome = await current.renewal;
    if (!liveFor(binding)) return { kind: 'ended' };
    return outcome === 'renewed' ? { kind: 'token', token: current.tokens.accessToken } : { kind: outcome };
  }

  /** Whether the server refused the app after a request made under `asked`. Its yes is older then and opens nothing. */
  const refusedSince = (asked: symbol | null): boolean => refusal !== null && refusal !== asked;

  /** Records what the server said about the person of `binding`. `asked`: `refusal()` before the request. */
  function checked(binding: Binding, said: NoAnswer | 'outdated' | FieldSyncMe, asked = refusal): void {
    const current = liveFor(binding);
    if (!current) return;
    const answer = typeof said !== 'string' && refusedSince(asked) ? 'failed' : said;
    if (typeof answer !== 'string') refusal = null;
    else if (answer === 'outdated') {
      refusal = Symbol('update_required');
      lastBlock = refusal;
    }
    if (typeof answer !== 'string' && JSON.stringify(answer) !== JSON.stringify(current.me)) {
      current.binding = { ...current.binding, organizationId: answer.organizationId };
      current.me = answer;
      keep(current);
    }
    const check = typeof answer === 'string' ? answer : 'confirmed';
    setState({ status: 'signedIn', check: refusal ? 'outdated' : check });
  }

  /**
   * Moves the session of `binding` to the organization of `answer`, which the person chose and the server
   * confirmed. The tokens stay, the binding is a new one: all that was asked under the old one is void.
   * Answers whether it moved. `asked` as in `checked`.
   */
  function choose(binding: Binding, answer: FieldSyncMe, asked = refusal): boolean {
    const current = liveFor(binding);
    if (!current || refusedSince(asked)) return false;
    generation += 1;
    current.binding = { ...current.binding, organizationId: answer.organizationId, generation };
    current.me = answer;
    keep(current);
    refusal = null;
    setState({ status: 'signedIn', check: 'confirmed' });
    return true;
  }

  /** Calls `listener` when the state changes and when the app comes back. */
  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }
  /** Which stay in the app this is; null in the background. */
  const visit = (): number | null => (foreground ? visits : null);

  /** Waits until the app is open and names that stay in it; null once `isWanted` says no. */
  async function opened(isWanted: () => boolean): Promise<number | null> {
    while (isWanted()) {
      const current = visit();
      if (current !== null) return current;
      await new Promise<void>((resolve) => {
        const stop = subscribe(() => {
          stop();
          resolve();
        });
      });
    }
    return null;
  }

  return {
    subscribe,
    state: (): SessionState => state,
    /** What the server last said about the signed-in person; null before its first answer. */
    me: (): FieldSyncMe | null => live?.me ?? null,
    binding: (): Binding | null => live?.binding ?? null,
    /** An answer belongs to the sign-in and organization that asked, even if the same person returns. */
    bindQuestion(): () => boolean {
      const asked = refusal === null ? live?.binding : null;
      const before = lastBlock;
      return () => !!asked && !!liveFor(asked) && before === lastBlock;
    },
    isLive: (binding: Binding): boolean => liveFor(binding) !== null,
    /** While this holds, the app takes no new work and sends nothing. What the phone holds stays. */
    isOutdated: (): boolean => refusal !== null,
    /** Which refusal that is, so a request can tell whether another one came after it left. */
    refusal: (): symbol | null => refusal,
    refusedSince,
    setForeground(value: boolean): void {
      const returned = value && !foreground;
      foreground = value;
      if (!returned) return;
      visits += 1;
      notify();
      if (state.status === 'signedOut' && state.wipeFailed) void wipe();
    },
    visit,
    opened,
    restore,
    wipe,
    signIn,
    signOutHere,
    end,
    accessToken,
    checked,
    choose,
  };
}

export type SignInFailure = Exclude<SignInResult['kind'], 'session'>;
export type AppSession = ReturnType<typeof createSession>;
