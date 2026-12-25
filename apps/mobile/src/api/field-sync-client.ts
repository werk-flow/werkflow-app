import { FORBIDDEN, type FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import { FIELD_SYNC_TODAY_PATH, fieldSyncTodaySchema } from '@werkflow/contracts/today';
import { z } from '@werkflow/contracts/zod';
import { parsed, REQUEST_TIMEOUT_MS } from '@/session/auth';
import type { AppSession, Binding } from '@/session/session';

/** `ended`: the session of the request is over, and nothing of its answer may reach the screen. */
export type Answer<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'refused'; code: string }
  | { kind: 'ended' | 'offline' | 'failed' };

/** The path starts with the API's own, so none can name another server, as `//other.example` would. */
type FieldSyncRequest = { path: `/api/field-sync/v1/${string}`; method?: 'GET' | 'POST'; body?: string };

const verdictSchema = z.object({ outcome: z.string(), code: z.string() });
const UNAUTHENTICATED: FieldSyncVerdict = { outcome: 'retry', code: 'unauthenticated' };

/** Whether the server itself refused with this verdict: a proxy in front of it may answer 401 or 403 too. */
const refusedWith = (
  answer: { status: number; verdict: z.infer<typeof verdictSchema> | undefined } | null,
  status: 401 | 403,
  { outcome, code }: FieldSyncVerdict,
): boolean =>
  answer?.status === status && answer.verdict?.outcome === outcome && answer.verdict.code === code;

/**
 * The one way to `/api/field-sync/v1/*`. Every request names the binding it was made for. It is sent
 * only while that session lives, and an answer that comes later is dropped.
 */
export function createFieldSyncClient({
  session,
  backendUrl,
  send = fetch,
}: {
  session: AppSession;
  backendUrl: string;
  send?: typeof fetch;
}) {
  function headers(token: string, { organizationId }: Binding, hasBody: boolean): Record<string, string> {
    return {
      Authorization: `Bearer ${token}`,
      ...(organizationId ? { 'X-WerkFlow-Organization': organizationId } : {}),
      ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      // The app's version goes here (werk-flow/werkflow-planning#701).
    };
  }

  /** The status, the body and the server's own verdict for a refusal; null without an answer. */
  async function call(token: string, binding: Binding, { path, method = 'GET', body }: FieldSyncRequest) {
    // The session may have ended since its token was handed out.
    if (!session.isLive(binding)) return null;
    try {
      const response = await send(new URL(path, backendUrl).href, {
        method,
        headers: headers(token, binding, body !== undefined),
        ...(body === undefined ? {} : { body }),
        // The token goes to WerkFlow's server and no other.
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const json = parsed(await response.text());
      const verdict = response.ok ? undefined : verdictSchema.safeParse(json).data;
      return { status: response.status, ok: response.ok, json, verdict };
    } catch {
      // No signal, or no answer in time.
      return null;
    }
  }

  async function request<T>(
    binding: Binding,
    asked: FieldSyncRequest,
    schema: z.ZodType<T>,
  ): Promise<Answer<T>> {
    let access = await session.accessToken(binding);
    if (access.kind !== 'token') return access;
    let answer = await call(access.token, binding, asked);
    if (refusedWith(answer, 401, UNAUTHENTICATED)) {
      access = await session.accessToken(binding, access.token);
      if (access.kind !== 'token') return access;
      answer = await call(access.token, binding, asked);
      if (refusedWith(answer, 401, UNAUTHENTICATED)) session.end(binding, 'expired');
    }
    if (!session.isLive(binding)) return { kind: 'ended' };
    if (!answer) return { kind: 'offline' };
    if (answer.ok) {
      const value = schema.safeParse(answer.json);
      return value.success ? { kind: 'ok', value: value.data } : { kind: 'failed' };
    }
    if (refusedWith(answer, 403, FORBIDDEN)) {
      // The server answers the same for one job that is not theirs. The day read names no object, so
      // its refusal is about the person.
      if (asked.path === FIELD_SYNC_TODAY_PATH) session.end(binding, 'forbidden');
      else await checkAccess();
      if (!session.isLive(binding)) return { kind: 'ended' };
    }
    return answer.status < 500 && answer.verdict
      ? { kind: 'refused', code: answer.verdict.code }
      : { kind: 'failed' };
  }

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
    const answer = await request(binding, { path: FIELD_SYNC_TODAY_PATH }, fieldSyncTodaySchema);
    if (answer.kind === 'ended') return;
    if (session.visit() !== visit) return check(binding);
    if (answer.kind !== 'ok')
      return session.checked(binding, answer.kind === 'offline' ? 'offline' : 'failed');
    const { userId, organizationId } = answer.value;
    // Another person's day is a fault of the server and confirms nothing.
    if (userId !== binding.userId) return session.checked(binding, 'failed');
    // A membership that ended gets the person's next organization. This session was for the old one.
    if (binding.organizationId !== null && organizationId !== binding.organizationId)
      session.end(binding, 'forbidden');
    else session.checked(binding, { organizationId });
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

  return { request, checkAccess };
}
