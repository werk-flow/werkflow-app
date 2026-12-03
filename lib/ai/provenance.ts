import { z } from '@/lib/zod';

// The one provenance a history entry carries when WerkFlow KI made its change
// (B19 of werk-flow/werkflow-planning#20): the approval's write function adds
// `via` with the thread and tool-call ids (app_private.consume_ai_approval).

const viaSchema = z.object({ via: z.object({ agent: z.literal('werkflow_ki') }) });

/** Whether a history entry's payload says WerkFlow KI made the change, once its author approved it. */
export function madeViaAi(payload: Record<string, unknown>): boolean {
  return viaSchema.safeParse(payload).success;
}
