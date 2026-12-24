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
 * How long an answer may take and still say something about the device's clock. The server answers
 * `correction_required` when `sentAt` is more than 5 minutes from its receipt, and a send that waited
 * in a dead spot arrives with an old `sentAt` too.
 */
const CLOCK_ANSWER_WAIT_MS = 60_000;

export type TimeEventResponse = {
  status: number;
  body: unknown;
  /**
   * Milliseconds from `sentAt` to the answer on a clock that never jumps (`performance.now()`).
   * The device's date would count its own correction as waiting, and the next send would then
   * record the time the wrong clock captured.
   */
  waitedMs: number;
};

/**
 * What the device does with the server's answer for one event, or null to keep it pending: a
 * `retry`, a `correction_required` that took too long to judge the clock (the next send carries a
 * new `sentAt`), a body that is no field sync answer (a captive portal's page, a cut-off response) and
 * an unknown outcome behind a 5xx status. Any other unknown outcome stops the event as refused, so
 * a newer server never makes this client drop it (decision record 0010, "Outcome classes").
 */
export function answerOf(response: TimeEventResponse, event: StoredTimeEvent): HeadAnswer | null {
  const parsed = answerSchema.safeParse(response.body);
  if (!parsed.success) return null;
  const own =
    'results' in parsed.data
      ? parsed.data.results.find((result) => result.operationId === event.operationId)
      : parsed.data;
  if (!own || own.outcome === 'retry') return null;
  const { outcome, code } = own;
  if (code === 'correction_required' && response.waitedMs > CLOCK_ANSWER_WAIT_MS) return null;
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
