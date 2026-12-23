import type { FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import { FIELD_SYNC_TODAY_PATH, fieldSyncTodaySchema } from '@werkflow/contracts/today';
import { z } from '@werkflow/contracts/zod';
import { REQUEST_TIMEOUT_MS } from '@/session/auth';
import type { AppSession, Binding } from '@/session/session';

/** `ended`: the session of the request is over, and nothing of its answer may reach the screen. */
export type Answer<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'refused'; code: string }
  | { kind: 'ended' | 'offline' | 'failed' };

type FieldSyncRequest = { path: string; method?: 'GET' | 'POST'; body?: string };

const verdictSchema = z.object({ code: z.string() });
const UNAUTHENTICATED: FieldSyncVerdict['code'] = 'unauthenticated';
const FORBIDDEN: FieldSyncVerdict['code'] = 'forbidden';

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

  /** The status, the body and the server's own code for a refusal; null without an answer. */
  async function call(token: string, binding: Binding, { path, method = 'GET', body }: FieldSyncRequest) {
    try {
      const response = await send(new URL(path, backendUrl).href, {
        method,
        headers: headers(token, binding, body !== undefined),
        ...(body === undefined ? {} : { body }),
        // The token goes to WerkFlow's server and no other.
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const text = await response.text();
      const json = parsed(text);
      const code = response.ok ? undefined : verdictSchema.safeParse(json).data?.code;
      return { status: response.status, ok: response.ok, json, code };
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
    // Only the server's own words count: a proxy in front of it may answer 401 or 403 too.
    if (answer?.status === 401 && answer.code === UNAUTHENTICATED) {
      access = await session.accessToken(binding, access.token);
      if (access.kind !== 'token') return access;
      answer = await call(access.token, binding, asked);
      if (answer?.status === 401 && answer.code === UNAUTHENTICATED) session.end(binding, 'expired');
    }
    if (!session.isLive(binding)) return { kind: 'ended' };
    if (!answer) return { kind: 'offline' };
    if (answer.ok) {
      const value = schema.safeParse(answer.json);
      return value.success ? { kind: 'ok', value: value.data } : { kind: 'failed' };
    }
    if (answer.status === 403 && answer.code === FORBIDDEN) {
      // The server answers the same for one job that is not theirs. The day read names no object, so
      // its refusal is about the person.
      if (asked.path === FIELD_SYNC_TODAY_PATH) session.end(binding, 'forbidden');
      else await checkAccess();
      if (!session.isLive(binding)) return { kind: 'ended' };
    }
    return answer.status < 500 && answer.code !== undefined
      ? { kind: 'refused', code: answer.code }
      : { kind: 'failed' };
  }

  /** Asks the server whether the signed-in person still has access, and in which organization. */
  async function checkAccess(): Promise<void> {
    const binding = session.binding();
    if (!binding) return;
    const answer = await request(binding, { path: FIELD_SYNC_TODAY_PATH }, fieldSyncTodaySchema);
    if (answer.kind !== 'ok') {
      if (answer.kind !== 'ended') session.checked(binding, answer.kind === 'offline' ? 'offline' : 'failed');
      return;
    }
    // A membership that ended gets the person's next organization. This session was for the old one.
    if (binding.organizationId !== null && answer.value.organizationId !== binding.organizationId)
      session.end(binding, 'forbidden');
    else session.checked(binding, { organizationId: answer.value.organizationId });
  }

  return { request, checkAccess };
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // A page of a proxy is no answer of the server.
    return undefined;
  }
}
