import { APP_HEADERS, type AppPlatform } from '@werkflow/contracts/app-headers';
import { FIELD_SYNC_ME_PATH, fieldSyncMeSchema } from '@werkflow/contracts/me';
import { FORBIDDEN, UPDATE_REQUIRED, type FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import { z } from '@werkflow/contracts/zod';
import { parsed, REQUEST_TIMEOUT_MS, type NoAnswer } from '@/session/auth';
import type { AppSession, Binding } from '@/session/session';

/** `ended`: the session of the request is over, and nothing of its answer may reach the screen. */
export type Answer<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'refused'; status: number; verdict: Verdict }
  | { kind: 'ended' | 'offline' | 'failed' };

/** Each request names the app by it, so the server can ask an old version to update. */
export type RunningApp = { platform: AppPlatform; version: string; build: string };

/** The path starts with the API's own, so none can name another server, as `//other.example` would. */
type FieldSyncRequest = { path: `/api/field-sync/v1/${string}`; method?: 'GET' | 'POST'; body?: string };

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

  /** The status, the body and the server's own verdict for a refusal; null without an answer. */
  async function call(
    token: string,
    binding: Binding,
    organizationId: string | null,
    { path, method = 'GET', body }: FieldSyncRequest,
  ) {
    // The session may have ended since its token was handed out.
    if (!session.isLive(binding)) return null;
    const stopped = new AbortController();
    const stop = () => stopped.abort();
    const timer = setTimeout(stop, REQUEST_TIMEOUT_MS);
    const unsubscribe = session.subscribe(() => {
      if (!session.isLive(binding)) stop();
    });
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
      onAnswer?.(response.headers.get('date'), askedAt, Date.now());
      const json = parsed(await response.text());
      const verdict = response.ok ? undefined : verdictSchema.safeParse(json).data;
      return { status: response.status, ok: response.ok, json, verdict };
    } catch {
      // No signal, no answer in time, or the session ended.
      return null;
    } finally {
      clearTimeout(timer);
      unsubscribe();
    }
  }

  /** `organizationId` is the one of `binding`, except where a choice asks for another. */
  async function ask<T>(
    binding: Binding,
    organizationId: string | null,
    asked: FieldSyncRequest,
    schema: z.ZodType<T>,
  ): Promise<Answer<T>> {
    // The server would refuse anything else too. Its yes to this read ends the block.
    if (session.isOutdated() && asked.path !== FIELD_SYNC_ME_PATH) return { kind: 'failed' };
    let access = await session.accessToken(binding);
    if (access.kind === 'offline') onOffline?.();
    if (access.kind !== 'token') return access;
    let answer = await call(access.token, binding, organizationId, asked);
    if (refusedWith(answer, 401, UNAUTHENTICATED)) {
      access = await session.accessToken(binding, access.token);
      if (access.kind !== 'token') return access;
      answer = await call(access.token, binding, organizationId, asked);
      if (refusedWith(answer, 401, UNAUTHENTICATED)) session.end(binding, 'expired');
    }
    if (!session.isLive(binding)) return { kind: 'ended' };
    if (!answer) {
      onOffline?.();
      return { kind: 'offline' };
    }
    if (answer.ok) {
      const value = schema.safeParse(answer.json);
      return value.success ? { kind: 'ok', value: value.data } : { kind: 'failed' };
    }
    if (refusedWith(answer, 426, UPDATE_REQUIRED)) session.checked(binding, 'outdated');
    if (refusedWith(answer, 403, FORBIDDEN)) {
      // The server answers the same for one job that is not theirs. This read names no object, so its
      // refusal is about the person.
      if (asked.path === FIELD_SYNC_ME_PATH) session.end(binding, 'forbidden');
      else await checkAccess();
      if (!session.isLive(binding)) return { kind: 'ended' };
    }
    return answer.status < 500 && answer.verdict
      ? { kind: 'refused', status: answer.status, verdict: answer.verdict }
      : { kind: 'failed' };
  }

  const request = <T>(binding: Binding, asked: FieldSyncRequest, schema: z.ZodType<T>): Promise<Answer<T>> =>
    ask(binding, binding.organizationId, asked, schema);

  /** Waits until the app is open or the session of `binding` is over. */
  async function opened(binding: Binding): Promise<void> {
    while (session.visit() === null && session.isLive(binding))
      await new Promise<void>((resolve) => {
        const stop = session.subscribe(() => {
          stop();
          resolve();
        });
      });
  }

  /**
   * An answer counts only in the stay in the app that asked for it. In the background nothing is renewed
   * and the phone may cut the connection, and access can end before the person returns. So a check
   * that the person left waits for the return and asks again.
   */
  async function check(binding: Binding): Promise<void> {
    await opened(binding);
    const visit = session.visit();
    const answer = await request(binding, { path: FIELD_SYNC_ME_PATH }, fieldSyncMeSchema);
    if (answer.kind === 'ended') return;
    if (session.visit() !== visit) return check(binding);
    if (answer.kind !== 'ok')
      return session.checked(binding, answer.kind === 'offline' ? 'offline' : 'failed');
    const { userId, organizationId } = answer.value;
    // Another person's answer is a fault of the server and confirms nothing.
    if (userId !== binding.userId) return session.checked(binding, 'failed');
    // A membership that ended gets the person's next organization. This session was for the old one.
    if (binding.organizationId !== null && organizationId !== binding.organizationId)
      session.end(binding, 'forbidden');
    else session.checked(binding, answer.value);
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
   * Moves the session to another of the person's organizations. The server says first that they are in it,
   * so without its answer nothing changes and the session goes on in the old one.
   */
  async function chooseOrganization(organizationId: string): Promise<'chosen' | NoAnswer> {
    const binding = session.binding();
    if (!binding) return 'failed';
    const visit = session.visit();
    const answer = await ask(binding, organizationId, { path: FIELD_SYNC_ME_PATH }, fieldSyncMeSchema);
    if (answer.kind !== 'ok') return answer.kind === 'offline' ? 'offline' : 'failed';
    const chosen = answer.value.userId === binding.userId && answer.value.organizationId === organizationId;
    if (chosen) session.choose(binding, answer.value);
    // Without the membership the server answers with another organization, and the list is out of date.
    // An answer to an earlier stay in the app says nothing about this one.
    if (!chosen || session.visit() !== visit) void checkAccess();
    return chosen ? 'chosen' : 'failed';
  }

  return { request, checkAccess, chooseOrganization };
}
