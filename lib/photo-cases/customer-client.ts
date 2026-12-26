import type { ActionResult } from '@/lib/action-result';
import { z } from '@/lib/zod';
import type { CustomerEntry } from './customer-form';

// The page behind a photo link talks to the server through these three calls. The token travels only in the body.

const businessSchema = z.object({ name: z.string(), phone: z.string().nullable() });
export type CustomerBusiness = z.output<typeof businessSchema>;

/** What a link opens. `invalid` is one answer for every link that opens nothing, whatever the reason. */
type OpenedLink = { state: 'ready' | 'received'; business: CustomerBusiness } | { state: 'invalid' };

export type CustomerActions = {
  open: (token: string, signal: AbortSignal) => Promise<ActionResult<{ link: OpenedLink }>>;
  redeem: (code: string, attemptKey: string) => Promise<ActionResult<{ token: string }>>;
  /** `repeated`: an earlier sending had already arrived, and this one changed nothing. */
  send: (token: string, entry: CustomerEntry) => Promise<ActionResult<{ repeated: boolean }>>;
};

const failureSchema = z.object({ error: z.string() });

async function post<Answer extends z.ZodType>(
  step: 'oeffnen' | 'code' | 'senden',
  body: unknown,
  answer: Answer,
  signal?: AbortSignal,
): Promise<ActionResult<{ data: z.output<Answer> }>> {
  try {
    const response = await fetch(`/api/fotos/${step}`, {
      method: 'POST',
      // The server reads no cookie here; staging's sign-in in front of it does.
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: signal ?? null,
    });
    const json: unknown = await response.json();
    const parsed = answer.safeParse(json);
    if (response.ok && parsed.success) return { success: true, data: parsed.data };
    const failure = failureSchema.safeParse(json);
    return { success: false, error: failure.success ? failure.data.error : 'unavailable' };
  } catch {
    // No answer arrived: the caller shows the failure with its retry.
    return { success: false, error: 'unavailable' };
  }
}

export const customerActions: CustomerActions = {
  open: async (token, signal) => {
    const answer = await post(
      'oeffnen',
      { token },
      z.object({ state: z.enum(['ready', 'received']), business: businessSchema }),
      signal,
    );
    if (answer.success) return { success: true, link: answer.data };
    return answer.error === 'photo_link_invalid' ? { success: true, link: { state: 'invalid' } } : answer;
  },
  redeem: async (code, attemptKey) => {
    const answer = await post('code', { code, attemptKey }, z.object({ token: z.string().min(1) }));
    return answer.success ? { success: true, token: answer.data.token } : answer;
  },
  send: async (token, entry) => {
    const answer = await post('senden', { token, ...entry }, z.object({ repeated: z.boolean() }));
    return answer.success ? { success: true, repeated: answer.data.repeated } : answer;
  },
};
