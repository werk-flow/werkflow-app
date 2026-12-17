import { timeActivitySelectionSchema } from './activity-selection-schema';
import { uuidSchema } from './uuid';
import { z } from './zod';

/**
 * The payload of `time.transition` (decision record 0010): a clock start, switch or end captured on
 * the phone, with the session and version it expects on the server.
 */
export const timeTransitionPayloadSchema = z.strictObject({
  action: z.enum(['start', 'switch', 'end']),
  expectedSessionId: uuidSchema.nullable(),
  expectedVersion: z.number().int().positive().nullable(),
  selection: timeActivitySelectionSchema.nullable(),
  acknowledgeLong: z.boolean(),
});
