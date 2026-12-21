import { after } from 'next/server';

import { hasVisibleText } from '@/lib/ai/context';
import { aiMessageFileIds } from '@/lib/ai/files/types';
import { AI_TURN_LIMITS } from '@/lib/ai/limits';
import { createKiLiveBroadcast } from '@/lib/ai/live/broadcast';
import { type AiThreadRow, aiSubjectSchema } from '@/lib/ai/thread-types';
import { type AiTurnRefusal, startAiTurn } from '@/lib/ai/turn';
import { createTurnEventStream } from '@/lib/ai/turn-stream';
import { logError } from '@/lib/logging';
import { resolveActionContextFor } from '@/lib/org/action-context';
import { verifySameOriginJsonRequest } from '@/lib/security/same-origin';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

// The turn's total timeout plus the limits of its last cost write, its saves, its settlement and its last
// live sends (lib/ai/limits.test.ts).
export const maxDuration = 150;

const privateHeaders = { 'Cache-Control': 'private, no-store' };

const turnSchema = z.object({
  organizationId: uuidSchema,
  commandId: uuidSchema,
  // A message of invisible characters alone is empty to the model, so it is refused before it is saved.
  text: z.string().trim().min(1).max(AI_TURN_LIMITS.chat.maxMessageCharacters).refine(hasVisibleText),
  fileIds: aiMessageFileIds.optional(),
  // The page's object by kind and id alone (B8); a key beyond those refuses the message.
  subject: aiSubjectSchema.optional(),
});

const REFUSAL_STATUS: Readonly<Record<AiTurnRefusal, number>> = {
  not_released: 403,
  disabled: 403,
  thread_not_found: 404,
  run_active: 409,
  command_conflict: 409,
  file_not_found: 409,
  files_over_cap: 413,
  too_many_turns: 429,
  budget_exhausted: 429,
  unavailable: 503,
};

function refuse(error: string, status: number): Response {
  return Response.json({ error }, { status, headers: privateHeaders });
}

/**
 * One WerkFlow KI turn in the caller's own thread: saves the message, runs
 * the model and streams the answer as newline-delimited JSON to the caller,
 * and on the thread's live channel to the author's other tabs and devices.
 * The run goes on after the client leaves; the saved answer is the record.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ threadId: string }> },
): Promise<Response> {
  const receivedAt = Date.now();
  if (!verifySameOriginJsonRequest(request).allowed) return refuse('forbidden_origin', 403);
  const threadId = uuidSchema.safeParse((await params).threadId);
  const body: unknown = await request.json().catch(() => null);
  const parsed = turnSchema.safeParse(body);
  if (!threadId.success || !parsed.success) return refuse('invalid_input', 400);

  try {
    const auth = await resolveActionContextFor(parsed.data.organizationId);
    if (!auth.success) return refuse(auth.error, auth.error === 'not_authenticated' ? 401 : 403);
    const { userId, orgId, role } = auth.context;
    const start = await startAiTurn({
      entryPoint: 'chat',
      organizationId: orgId,
      userId,
      role,
      threadId: threadId.data,
      commandId: parsed.data.commandId,
      receivedAt,
      text: parsed.data.text,
      ...(parsed.data.fileIds ? { fileIds: parsed.data.fileIds } : {}),
      ...(parsed.data.subject ? { subject: parsed.data.subject } : {}),
    });
    if (start.status === 'refused') return refuse(start.refusal, REFUSAL_STATUS[start.refusal]);
    if (start.status === 'already_done')
      return Response.json({ status: 'already_done' }, { headers: privateHeaders });

    // When the server took the message: the turn's message and answer show it until a read gives their saved time.
    const at = new Date(receivedAt).toISOString();
    const stream = createTurnEventStream();
    stream.send({
      type: 'started',
      at,
      userItem: start.userItem,
      assistantItem: start.assistantItem,
      // Only a message with files names them, so a turn without files sends what it sent before.
      ...(start.files.length > 0 ? { files: start.files } : {}),
    });
    const live = createKiLiveBroadcast({
      threadId: threadId.data,
      commandId: parsed.data.commandId,
      entryPoint: 'chat',
    });
    live.start({
      type: 'started',
      at,
      command: parsed.data.commandId,
      user: { sequence: start.userItem.sequence, text: parsed.data.text },
      answer: { sequence: start.assistantItem.sequence },
    });
    const sink = {
      text: (delta: string) => {
        stream.sink.text(delta);
        live.sink.text(delta);
      },
      saved: live.sink.saved,
      revoked: () => {
        stream.sink.revoked?.();
        live.sink.revoked();
      },
      row: (row: AiThreadRow) => {
        stream.sink.row?.(row);
        live.sink.row(row);
      },
    };
    // The card the message declined reads „Abgelehnt“ in this tab and the others.
    for (const row of start.declined) sink.row(row);
    // The invocation stays alive until the run has saved its answer, settled its cost and told the other tabs.
    after(
      start.run(sink).then(async (end) => {
        stream.end(end);
        await live.end(end);
      }),
    );
    return new Response(stream.readable, {
      headers: { ...privateHeaders, 'Content-Type': 'application/x-ndjson; charset=utf-8' },
    });
  } catch (error) {
    logError('aiTurnRoute: turn failed', error);
    return refuse('unavailable', 503);
  }
}
