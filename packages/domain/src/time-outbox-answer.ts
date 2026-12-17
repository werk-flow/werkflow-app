import { z } from '@werkflow/contracts/zod';
import type { HeadAnswer } from './time-outbox';
import type { StoredTimeEvent } from './time-outbox-record';

// What the server's answer to one sent event means for the chain (decision record 0010, "Outcome classes").

const verdictSchema = z.object({
  outcome: z.string(),
  code: z.string(),
  state: z
    .object({
      sessionId: z.string().nullable(),
      segmentId: z.string().nullable(),
      version: z.number().nullable(),
    })
    .optional(),
});
/** One event's result, or the verdict of a request the server refused as a whole. */
const answerSchema = z.union([
  z.object({ results: z.array(verdictSchema.extend({ operationId: z.string().nullable() })) }),
  verdictSchema,
]);

/**
 * What the device does with the server's answer for one event, or null to keep it pending: a
 * `retry`, a body that is no field sync answer (a captive portal's page, a cut-off response) and
 * an unknown outcome behind a 5xx status. Any other unknown outcome stops the event as refused, so
 * a newer server never makes this client drop it (decision record 0010, "Outcome classes").
 */
export function answerOf(
  response: { status: number; body: unknown },
  event: StoredTimeEvent,
): HeadAnswer | null {
  const parsed = answerSchema.safeParse(response.body);
  if (!parsed.success) return null;
  const own =
    'results' in parsed.data
      ? parsed.data.results.find((result) => result.operationId === event.operationId)
      : parsed.data;
  if (!own || own.outcome === 'retry') return null;
  const { outcome, code } = own;
  if (outcome === 'accepted' || outcome === 'replayed')
    return { kind: 'recorded', state: own.state ?? { sessionId: null, segmentId: null, version: null } };
  // Another organization is active now, as after a switch in another tab: the event waits for its own.
  if (code === 'organization_mismatch') return null;
  // The online call that failed on this phone used the same operation id without a captured time,
  // so the server holds that id. It may hold the action, or only a recovery it answered instead:
  // the person checks, the device decides nothing.
  if (code === 'idempotency_conflict' && event.triedOnline)
    return { kind: 'stopped', verdict: { outcome: 'conflict', code: 'unconfirmed_online' } };
  if (outcome === 'conflict') return { kind: 'stopped', verdict: { outcome, code } };
  if (outcome === 'rejected' || response.status < 500)
    return { kind: 'stopped', verdict: { outcome: 'rejected', code } };
  return null;
}
