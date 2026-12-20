import { Constants } from '@werkflow/database-types';
import { z } from '@/lib/zod';

// What `start_ai_turn_declining_cards` answers (lib/ai/turn.ts): ids only when the turn started.
export const turnStartSchema = z.discriminatedUnion('verdict', [
  z.object({
    verdict: z.literal('started'),
    run_id: z.string(),
    user_item_id: z.string(),
    user_item_sequence: z.number(),
    answer_item_id: z.string(),
    answer_item_sequence: z.number(),
  }),
  z.object({
    verdict: z.enum([
      'answered',
      'run_active',
      'replayed',
      'command_conflict',
      'disabled',
      'budget_exhausted',
    ]),
  }),
]);

/** A started turn's file items, by file id, and the thread rows of the cards its message declined. */
export const startedExtrasSchema = z.object({
  files: z.array(z.object({ fileId: z.string(), sequence: z.number() })).default([]),
  declined: z
    .array(
      z.object({
        idempotency_key: z.string(),
        sequence: z.number(),
        kind: z.string(),
        status: z.enum(Constants.public.Enums.ai_thread_item_status),
        body: z.unknown(),
      }),
    )
    .default([]),
});
