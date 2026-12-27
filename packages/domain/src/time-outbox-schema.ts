import { timeActivitySelectionSchema } from '@werkflow/contracts/activity-selection-schema';
import { z } from '@werkflow/contracts/zod';
import { storedClockSchema, storedVersionSchema } from './stored-clock';

// Reads the records of time-outbox-record.ts back from a device, wherever the client keeps them. A
// record these schemas refuse is a stop for its person: it is never skipped, sent or deleted unread.

const expectationSchema = z.object({ sessionId: z.string().nullable(), version: z.number().nullable() });

export const storedTimeEventSchema = z.object({
  version: storedVersionSchema,
  operationId: z.string(),
  userId: z.string(),
  organizationId: z.string(),
  sequence: z.number(),
  capturedAt: z.string(),
  action: z.enum(['start', 'switch', 'end']),
  selection: timeActivitySelectionSchema.nullable(),
  expected: expectationSchema.nullable(),
  triedOnline: z.boolean(),
  verdict: z.object({ outcome: z.enum(['rejected', 'conflict']), code: z.string() }).nullable(),
});

export const storedHolderClockSchema = z.object({
  version: storedVersionSchema,
  holder: z.string(),
  userId: z.string(),
  organizationId: z.string(),
  base: storedClockSchema.nullable(),
  after: expectationSchema.optional(),
  afterAt: z.string().optional(),
  beforeRead: z.object({ after: expectationSchema, afterAt: z.string() }).optional(),
  recorded: z.array(z.string()).optional(),
  wipeGeneration: z.string(),
});
