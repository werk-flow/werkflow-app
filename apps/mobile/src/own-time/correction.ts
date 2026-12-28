import { FIELD_SYNC_OPERATIONS_PATH, TIME_CORRECTION_REQUEST_KIND } from '@werkflow/contracts/operations';
import { z } from '@werkflow/contracts/zod';
import { formatBerlinLocalDateTime, resolveCorrectedWallTime } from '@werkflow/domain/berlin';
import type { createFieldSyncClient } from '@/api/field-sync-client';
import type { Correction, correctionPayload } from '@/own-time/correction-payload';
import type { OwnEntry } from '@/own-time/own-time';
import type { NoAnswer } from '@/session/auth';
import type { Binding } from '@/session/session';

// A `Zeitkorrektur` of the person's own time: the office gets the new time of one entry and why, and
// decides. It never changes the entry. The outbox holds the clock's taps alone, so a correction goes out
// only with signal, and the form keeps what was typed until the server has it.

/** What the form holds: the day stepped to, and the texts of its two fields. */
export type CorrectionInput = { day: string; time: string; reason: string };
/** What the server refuses, or `ended` when the session of the request is over. */
export type CorrectionFailure =
  | NoAnswer
  | 'changed'
  | 'closed_period'
  | 'invalid'
  | 'forbidden'
  | 'earlier_stands';
export type CorrectionResult = 'filed' | 'ended' | CorrectionFailure;

/** The recorded day and time of an entry, as the form opens with them. */
export function recordedInput(entry: OwnEntry): CorrectionInput {
  const [day = '', time = ''] = formatBerlinLocalDateTime(entry.timestamp).split('T');
  return { day, time, reason: '' };
}

/** `HH:MM` of a typed time; null when it is none. The number pad has no colon on every phone, so 730 is 07:30. */
function clockTime(typed: string): string | null {
  const [, hours = '', minutes = ''] = /^(\d{1,2})[:.,\s]?(\d{2})$/.exec(typed.trim()) ?? [];
  if (!hours || Number(hours) > 23 || Number(minutes) > 59) return null;
  return `${hours.padStart(2, '0')}:${minutes}`;
}

type CheckedInput =
  | { correction: Omit<Correction, 'factId'>; problems: null }
  | { correction: null; problems: { time?: 'missing' | 'unchanged'; reason?: 'missing' } };

/** The correction that `input` asks for, or what is wrong with its fields. */
export function checkedInput(entry: OwnEntry, input: CorrectionInput): CheckedInput {
  const time = clockTime(input.time);
  const instant = time && resolveCorrectedWallTime(`${input.day}T${time}`, entry.timestamp);
  const reason = input.reason.trim();
  const isUnchanged = instant && instant.getTime() === Date.parse(entry.timestamp);
  // The server takes a reason from three letters on.
  if (instant && !isUnchanged && reason.length >= 3)
    return { correction: { timestamp: instant.toISOString(), reason }, problems: null };
  return {
    correction: null,
    problems: {
      ...(!instant ? { time: 'missing' } : isUnchanged ? { time: 'unchanged' } : {}),
      ...(reason.length < 3 ? { reason: 'missing' } : {}),
    },
  };
}

const answerSchema = z.object({
  results: z.array(z.object({ operationId: z.string(), outcome: z.string(), code: z.string() })),
});
const REFUSALS: Partial<Record<string, CorrectionFailure>> = {
  closed_period: 'closed_period',
  invalid: 'invalid',
  forbidden: 'forbidden',
  idempotency_conflict: 'earlier_stands',
};

/**
 * Sends one correction. Sent again under its `operationId`, it files nothing twice: the server answers
 * the same content as `replayed`, and another content as a conflict with the one it has.
 */
export async function sendCorrection(
  { request, checkAccess }: Pick<ReturnType<typeof createFieldSyncClient>, 'request' | 'checkAccess'>,
  binding: Binding,
  operationId: string,
  payload: ReturnType<typeof correctionPayload>,
): Promise<CorrectionResult> {
  const now = new Date().toISOString();
  const { userId: actorUserId, organizationId } = binding;
  const kind = TIME_CORRECTION_REQUEST_KIND;
  const operation = { operationId, kind, capturedAt: now, sentAt: now, organizationId, actorUserId, payload };
  const body = JSON.stringify({ operations: [operation] });
  const answer = await request(
    binding,
    { path: FIELD_SYNC_OPERATIONS_PATH, method: 'POST', body },
    answerSchema,
  );
  if (answer.kind === 'refused') return 'failed';
  if (answer.kind !== 'ok') return answer.kind;
  const result = answer.value.results.find((given) => given.operationId === operationId);
  if (!result) return 'failed';
  if (result.outcome === 'accepted' || result.outcome === 'replayed') return 'filed';
  if (result.outcome === 'conflict') return 'changed';
  // The server took the session for somebody else's, or its organization is another one by now.
  if (result.code === 'unauthenticated' || result.code === 'organization_mismatch') void checkAccess();
  return REFUSALS[result.code] ?? 'failed';
}
