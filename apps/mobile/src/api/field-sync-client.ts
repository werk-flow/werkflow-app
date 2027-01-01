import { APP_HEADERS, type AppPlatform } from '@werkflow/contracts/app-headers';
import { FIELD_SYNC_ME_PATH, fieldSyncMeSchema, type FieldSyncMe } from '@werkflow/contracts/me';
import { FORBIDDEN, UPDATE_REQUIRED, type FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import { z } from '@werkflow/contracts/zod';
import { parsed, REQUEST_TIMEOUT_MS, type NoAnswer } from '@/session/auth';
import type { AppSession, Binding } from '@/session/session';

/** `ended`: the session of the request is over, and nothing of its answer may reach the screen. */
export type Answer<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'refused'; status: number; verdict: Verdict }
  | { kind: 'ended' | 'offline' | 'failed' };

/** A successful answer carries the visit, app refusal and confirmation count at dispatch. */
type Asked<T> =
  | Exclude<Answer<T>, { kind: 'ok' }>
  | { kind: 'ok'; value: T; refusal: symbol | null; known: number; visit: number | null };

/** `stayed`: the person cancelled. `replaced`: a newer tap took the place of this choice. */
export type ChoiceResult = 'chosen' | 'replaced' | 'stayed' | NoAnswer;

type Recheck = () => Promise<boolean>;

/** An answer whose list lacks the organization it names contradicts itself. It confirms and ends nothing. */
const meSchema = fieldSyncMeSchema.refine(({ organizationId, memberships }) =>
  memberships.some((membership) => membership.organizationId === organizationId),
);

/** Each request names the app by it, so the server can ask an old version to update. */
export type RunningApp = { platform: AppPlatform; version: string; build: string };

/** The path starts with the API's own, so none can name another server, as `//other.example` would. */
type FieldSyncRequest = {
  path: `/api/field-sync/v1/${string}`;
  method?: 'GET' | 'POST';
  body?: string;
  /** Starts only while the app is open, also when the app is left during the wait for a new token. */
  onlyOpen?: boolean;
  /** Recheck after each token wait, including a retry. False leaves this request for a later pass. */
  mayDispatch?: () => Promise<boolean>;
  /** Invalidate object access immediately, even when the subsequent membership check stalls. */
  onForbidden?: () => void | Promise<void>;
};

const verdictSchema = z.object({ outcome: z.string(), code: z.string() });
type Verdict = z.infer<typeof verdictSchema>;
const UNAUTHENTICATED: FieldSyncVerdict = { outcome: 'retry', code: 'unauthenticated' };

/** Whether the server itself refused with this verdict: a proxy in front of it may answer with the same status. */
const refusedWith = (
  answer: { status: number; verdict: Verdict | undefined } | null,
  status: 401 | 403 | 426,
  { outcome, code }: FieldSyncVerdict,
): boolean =>
  answer?.status === status && answer.verdict?.outcome === outcome && answer.verdict.code === code;

/** Only this response has already reached the request's onForbidden handler. */
export const isForbidden = (answer: Parameters<typeof refusedWith>[0]) => refusedWith(answer, 403, FORBIDDEN);

/**
 * The one way to `/api/field-sync/v1/*`. Every request names the binding it was made for. It is sent
 * only while that binding lives. Its end stops the request, and an answer that still comes is dropped.
 */
export function createFieldSyncClient({
  session,
  app,
  backendUrl,
  send = fetch,
  onAnswer,
  onOffline,
}: {
  session: AppSession;
  app: RunningApp;
  backendUrl: string;
  send?: typeof fetch;
  /** Hears the server's own time with each answer, and when the phone asked and got it. */
  onAnswer?: (date: string | null, askedAt: number, receivedAt: number) => void;
  /** Hears that a request of the live session reached no server. */
  onOffline?: () => void;
}) {
  function headers(token: string, organizationId: string | null, hasBody: boolean): Record<string, string> {
    return {
      Authorization: `Bearer ${token}`,
      ...(organizationId ? { 'X-WerkFlow-Organization': organizationId } : {}),
      ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      [APP_HEADERS.platform]: app.platform,
      [APP_HEADERS.version]: app.version,
      [APP_HEADERS.build]: app.build,
    };
  }

  /**
   * Whether a request may not go out: an app the server refused asks it only whether it answers again
   * (decision 0013). Looked at each time one leaves, because the refusal can come during the wait for a token.
   */
  const isHeld = ({ path }: FieldSyncRequest): boolean => session.isOutdated() && path !== FIELD_SYNC_ME_PATH;

  /**
   * How often the server confirmed this person's list. An answer asked for before the last one may be older.
   * Noted each time a request leaves, so the answer to one repeated with a new token counts as the newer one it is.
   */
  let confirmations = 0;

  /** The status, the body and the server's own verdict for a refusal; null without an answer. */
  async function call(
    token: string,
    binding: Binding,
    organizationId: string | null,
    asked: FieldSyncRequest,
  ) {
    const { path, method = 'GET', body, onlyOpen = false } = asked;
    if (asked.mayDispatch && !(await asked.mayDispatch())) return 'held' as const;
    // The session may have ended, or the app been left, since the token was handed out.
    const visit = session.visit();
    if (!session.isLive(binding) || (onlyOpen && visit === null) || isHeld(asked)) return null;
    const stopped = new AbortController();
    const stop = () => stopped.abort();
    const timer = setTimeout(stop, REQUEST_TIMEOUT_MS);
    const unsubscribe = session.subscribe(() => {
      if (!session.isLive(binding)) stop();
    });
    const refusal = session.refusal();
    const known = confirmations;
    const askedAt = Date.now();
    try {
      const response = await send(new URL(path, backendUrl).href, {
        method,
        headers: headers(token, organizationId, body !== undefined),
        ...(body === undefined ? {} : { body }),
        // The token goes to WerkFlow's server and no other.
        redirect: 'manual',
        signal: stopped.signal,
      });
      if (session.isLive(binding)) onAnswer?.(response.headers.get('date'), askedAt, Date.now());
      const json = parsed(await response.text());
      const verdict = response.ok ? undefined : verdictSchema.safeParse(json).data;
      return { status: response.status, ok: response.ok, json, verdict, refusal, known, visit };
    } catch {
      // No signal, no answer in time, or the session ended.
      if (session.isLive(binding)) onOffline?.();
      return null;
    } finally {
      clearTimeout(timer);
      unsubscribe();
    }
  }

  /** The token for a request, a new one where the server refused `refused`. None without signal is no signal too. */
  async function tokenOf(binding: Binding, asked: FieldSyncRequest, refused?: string) {
    if (isHeld(asked)) return { kind: 'failed' } as const;
    const access = await session.accessToken(binding, refused);
    if (access.kind === 'offline' && session.isLive(binding)) onOffline?.();
    return access;
  }

  /** `organizationId` is the one of `binding`, except where a choice asks for another. */
  async function ask<T>(
    binding: Binding,
    organizationId: string | null,
    asked: FieldSyncRequest,
    schema: z.ZodType<T>,
  ): Promise<Asked<T>> {
    let access = await tokenOf(binding, asked);
    if (access.kind !== 'token') return access;
    let answer = await call(access.token, binding, organizationId, asked);
    if (answer === 'held') return { kind: 'failed' };
    if (refusedWith(answer, 401, UNAUTHENTICATED)) {
      access = await tokenOf(binding, asked, access.token);
      if (access.kind !== 'token') return access;
      answer = await call(access.token, binding, organizationId, asked);
      if (answer === 'held') return { kind: 'failed' };
      if (refusedWith(answer, 401, UNAUTHENTICATED)) session.end(binding, 'expired');
    }
    if (!session.isLive(binding)) return { kind: 'ended' };
    if (!answer) return { kind: isHeld(asked) ? 'failed' : 'offline' };
    if (answer.ok) {
      const value = schema.safeParse(answer.json);
      const { refusal, known, visit } = answer;
      return value.success ? { kind: 'ok', value: value.data, refusal, known, visit } : { kind: 'failed' };
    }
    if (refusedWith(answer, 426, UPDATE_REQUIRED)) session.checked(binding, 'outdated');
    if (isForbidden(answer)) {
      // The server answers the same for one job that is not theirs. This read names no object, so its
      // refusal is about the person: with any membership left, the server would name that organization.
      if (asked.path === FIELD_SYNC_ME_PATH) {
        if (confirmations === answer.known) session.end(binding, 'no_membership');
      } else {
        try {
          await asked.onForbidden?.();
        } finally {
          if (session.isLive(binding)) await checkAccess();
        }
      }
      if (!session.isLive(binding)) return { kind: 'ended' };
    }
    return answer.status < 500 && answer.verdict
      ? { kind: 'refused', status: answer.status, verdict: answer.verdict }
      : { kind: 'failed' };
  }

  const request = <T>(binding: Binding, asked: FieldSyncRequest, schema: z.ZodType<T>): Promise<Answer<T>> =>
    ask(binding, binding.organizationId, asked, schema);

  /** Waits until the app is open and names that stay in it; null when the session of `binding` is over. */
  const opened = (binding: Binding): Promise<number | null> => session.opened(() => session.isLive(binding));

  function confirm(binding: Binding, me: FieldSyncMe, refusal: symbol | null): void {
    // The session turns down a yes from before a newer refusal of the app. That one confirms nothing.
    if (!session.refusedSince(refusal)) confirmations += 1;
    session.checked(binding, me, refusal);
  }

  /**
   * An answer counts only in the stay in the app that asked for it. In the background nothing is renewed
   * and the phone may cut the connection, and access can end before the person returns. So a check
   * that the person left waits for the return and asks again.
   */
  async function check(binding: Binding): Promise<void> {
    const before = { visit: await opened(binding), known: confirmations };
    const answer = await ask(binding, binding.organizationId, { path: FIELD_SYNC_ME_PATH }, meSchema);
    if (answer.kind === 'ended') return;
    const { visit, known } = answer.kind === 'ok' ? answer : before;
    if (visit === null || session.visit() !== visit || confirmations !== known) return check(binding);
    if (answer.kind !== 'ok')
      return session.checked(binding, answer.kind === 'offline' ? 'offline' : 'failed');
    const { userId, organizationId } = answer.value;
    // Another person's answer is a fault of the server and confirms nothing.
    if (userId !== binding.userId) return session.checked(binding, 'failed');
    // A membership that ended gets the person's next organization. This session was for the old one.
    if (binding.organizationId !== null && organizationId !== binding.organizationId)
      session.end(binding, 'forbidden');
    else confirm(binding, answer.value, answer.refusal);
  }

  let running: { generation: number; done: Promise<void> } | null = null;

  /**
   * Asks the server whether the signed-in person still has access, and in which organization. Whoever
   * asks while a check of this session runs waits for that one: the first answer names the
   * organization, which would void the answer to a second.
   */
  function checkAccess(): Promise<void> {
    const binding = session.binding();
    if (!binding) return Promise.resolve();
    if (running?.generation === binding.generation) return running.done;
    const started = {
      generation: binding.generation,
      done: check(binding).finally(() => {
        if (running === started) running = null;
      }),
    };
    running = started;
    return started.done;
  }

  /**
   * For the return of the network. A check that runs may hang on the old connection and says nothing about
   * the new one, so without its answer another follows it.
   */
  async function networkReturned(): Promise<void> {
    if (running) {
      await running.done;
      const now = session.state();
      if (now.status === 'signedIn' && now.check === 'confirmed') return;
    }
    await checkAccess();
  }

  /** Even a successful check already in flight may predate the list we just dropped. */
  async function checkAfterReplacedChoice(binding: Binding): Promise<void> {
    if (running?.generation === binding.generation) await running.done;
    if (session.isLive(binding)) await checkAccess();
  }

  let choices = 0;

  /**
   * Moves the session to another of the person's organizations. The server says first that they are in it,
   * so without its answer nothing changes and the session goes on in the old one. As in `check`, an answer
   * to an earlier stay in the app is none. The person can go back while the server is asked and choose
   * again: the newest tap wins, also one on the organization they are in, which needs no server.
   */
  async function chooseOrganization(
    organizationId: string,
    before?: (leave: (recheck: Recheck) => void) => Promise<boolean>,
  ): Promise<ChoiceResult> {
    choices += 1;
    const choice = choices;
    const binding = session.binding();
    if (!binding) return 'failed';
    const own = binding.organizationId;
    // A newer choice replaces this one even when the person cancels at the first question.
    let recheck: Recheck | undefined;
    if (before) {
      const confirmed = await before((check) => {
        recheck = check;
      });
      if (choice !== choices) return 'replaced';
      if (!confirmed || !recheck) return 'stayed';
      if (!session.isLive(binding)) return 'failed';
    }
    if (organizationId === own) return 'chosen';
    const isReplaced = (): boolean => choice !== choices;
    for (;;) {
      const asked = { visit: await opened(binding), known: confirmations };
      if (isReplaced()) return 'replaced';
      const answer = await ask(binding, organizationId, { path: FIELD_SYNC_ME_PATH }, meSchema);
      const { visit, known } = answer.kind === 'ok' ? answer : asked;
      const isLate = visit === null || session.visit() !== visit || confirmations !== known;
      if (isReplaced() && (isLate || answer.kind !== 'ok')) {
        // A list and a `forbidden` can both say that a membership ended.
        const isAboutAccess = answer.kind === 'ok' || (answer.kind === 'refused' && isForbidden(answer));
        if (isAboutAccess && confirmations !== known) void checkAfterReplacedChoice(binding);
        return 'replaced';
      }
      if (answer.kind === 'ended') return 'failed';
      if (isLate) continue;
      if (answer.kind !== 'ok') return answer.kind === 'offline' ? 'offline' : 'failed';
      const { value, refusal } = answer;
      if (value.userId !== binding.userId) {
        void checkAccess();
        return isReplaced() ? 'replaced' : 'failed';
      }
      // The session would not take it, so it must not end anything either. The app is blocked now, and
      // the next check brings a current list.
      if (session.refusedSince(refusal)) return isReplaced() ? 'replaced' : 'failed';
      const isOffered = value.organizationId === organizationId;
      // The list counts at once, whatever becomes of the choice: a second question could fail, and the
      // phone would never learn what the person lost.
      if (own !== null && !value.memberships.some((membership) => membership.organizationId === own)) {
        // Nobody can stay, so the final count has nothing to ask.
        if (isOffered && !isReplaced() && session.choose(binding, value, refusal)) return 'chosen';
        session.end(binding, 'forbidden');
        return isReplaced() ? 'replaced' : 'failed';
      }
      // Before the first answer there is no organization to stay in, except the one the server names.
      const stay = own ?? (isOffered ? null : value.organizationId);
      if (stay !== null) confirm(binding, { ...value, organizationId: stay }, refusal);
      if (isReplaced()) return 'replaced';
      if (!isOffered) return 'failed';
      const beforeRecheck = confirmations;
      if (recheck && (!(await recheck()) || isReplaced())) return 'replaced';
      // A refresh during the final count may have removed the destination.
      if (session.visit() !== visit || confirmations !== beforeRecheck) continue;
      return session.choose(binding, value, refusal) ? 'chosen' : 'failed';
    }
  }

  // The drawing already lives in SQLCipher. PUT its bytes directly, without a cache file or bearer.
  async function putSignature(binding: Binding, address: string, png: Uint8Array) {
    const current = session.bindQuestion();
    if (!session.isLive(binding) || !current() || session.visit() === null) return false;
    const controller = new AbortController();
    const stop = () => controller.abort();
    const timer = setTimeout(stop, REQUEST_TIMEOUT_MS);
    const unsubscribe = session.subscribe(() => {
      if (!current() || session.visit() === null) stop();
    });
    try {
      const response = await send(address, {
        method: 'PUT',
        body: new Uint8Array(png).buffer,
        headers: { 'Content-Type': 'image/png' },
        credentials: 'omit',
        redirect: 'manual',
        signal: controller.signal,
      });
      return response.ok && !controller.signal.aborted;
    } catch {
      // The next pass checks the upload state before it sends any more bytes.
      return false;
    } finally {
      clearTimeout(timer);
      unsubscribe();
    }
  }

  return { request, checkAccess, networkReturned, chooseOrganization, putSignature };
}
