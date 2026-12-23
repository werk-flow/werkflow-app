import type { Auth, NoAnswer, SignInResult } from '@/session/auth';
import type { SessionStore, SessionTokens } from '@/session/session-store';

/**
 * Whom a request belongs to. Each sign-in counts `generation` up, so work of an ended session never
 * goes out with the token of a later one, not even when the same person signs in again.
 */
export type Binding = {
  readonly userId: string;
  /** Null until the server has named the organization of this session. */
  readonly organizationId: string | null;
  readonly generation: number;
};

/** `expired`: Supabase Auth ended the session. `forbidden`: the person has no access any more. */
export type EndReason = 'expired' | 'forbidden';

/**
 * What the last check with the server said. `entering` and `restored` wait for the first answer: after
 * a sign-in the app stays closed until then, after a start it opens with the session it kept.
 */
export type AccessCheck = 'entering' | 'restored' | 'confirmed' | NoAnswer;

export type SessionState =
  | { readonly status: 'loading' }
  | { readonly status: 'signedOut'; readonly reason: EndReason | null }
  | { readonly status: 'signedIn'; readonly check: AccessCheck };

export type Access = { kind: 'token'; token: string } | { kind: 'ended' | NoAnswer };

/** A token that ends within this time is renewed before it is used. */
const RENEW_BEFORE_MS = 60_000;

/** One sign-in: once `live` is another object, everything that still waits for this one is void. */
type Live = {
  binding: Binding;
  tokens: SessionTokens;
  renewal: Promise<'renewed' | NoAnswer> | null;
};

/** The app's one session: who is signed in, with which token, and when that ends. */
export function createSession({ store, auth }: { store: SessionStore; auth: Auth }) {
  let state: SessionState = { status: 'loading' };
  let live: Live | null = null;
  let generation = 0;
  let foreground = true;
  const listeners = new Set<() => void>();
  /** Writes to the store run one after the other, so a late one never brings back an ended session. */
  let writes: Promise<void> = Promise.resolve();

  function setState(next: SessionState): void {
    state = next;
    for (const listener of listeners) listener();
  }
  function write(job: () => Promise<void>): Promise<void> {
    const done = writes.then(job);
    writes = done.catch(() => undefined);
    return done;
  }
  function begin(tokens: SessionTokens, check: AccessCheck): void {
    generation += 1;
    live = { binding: { userId: tokens.userId, organizationId: null, generation }, tokens, renewal: null };
    setState({ status: 'signedIn', check });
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
    // A key store that does not answer opens nothing, and deletes nothing: the next start asks again.
    const tokens = await store.load().catch(() => null);
    if (state.status !== 'loading') return;
    if (tokens) begin(tokens, 'restored');
    else setState({ status: 'signedOut', reason: null });
  }

  async function signIn(email: string, password: string): Promise<'signed_in' | SignInFailure> {
    const result = await auth.signIn(email, password);
    if (result.kind !== 'session') return result.kind;
    try {
      await write(async () => {
        // Each sign-in gets a key of its own.
        await store.clear();
        await store.save(result.tokens);
      });
    } catch {
      // A session this phone cannot keep safely is none.
      void auth.revoke(result.tokens.accessToken);
      return 'failed';
    }
    begin(result.tokens, 'entering');
    return 'signed_in';
  }

  /** Ends the session of `binding` and wipes it from the phone. A later session stays untouched. */
  function end(binding: Binding, reason: EndReason | null): void {
    if (!liveFor(binding)) return;
    live = null;
    // Nothing is left to do about a failed deletion: the app is closed, and store.clear says how rare it is.
    void write(() => store.clear()).catch(() => undefined);
    setState({ status: 'signedOut', reason });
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
    current.tokens = result.tokens;
    void write(async () => {
      // A sign-out meanwhile wins. If the write fails, this start goes on, and the next one asks to sign in.
      if (live === current) await store.save(result.tokens);
    }).catch(() => undefined);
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

  /** Records what the server said about the person of `binding`. */
  function checked(binding: Binding, answer: NoAnswer | { organizationId: string }): void {
    const current = liveFor(binding);
    if (!current) return;
    if (typeof answer !== 'string')
      current.binding = { ...current.binding, organizationId: answer.organizationId };
    setState({ status: 'signedIn', check: typeof answer === 'string' ? answer : 'confirmed' });
  }

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    state: (): SessionState => state,
    binding: (): Binding | null => live?.binding ?? null,
    isLive: (binding: Binding): boolean => liveFor(binding) !== null,
    setForeground(value: boolean): void {
      foreground = value;
    },
    restore,
    signIn,
    signOutHere,
    end,
    accessToken,
    checked,
  };
}

export type SignInFailure = Exclude<SignInResult['kind'], 'session'>;
export type AppSession = ReturnType<typeof createSession>;
