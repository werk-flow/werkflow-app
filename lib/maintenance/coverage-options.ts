import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

export const maintenanceCoverageOptionSchema = z.object({
  id: uuidSchema,
  coverageNumber: z.string(),
  reference: z.string().nullable(),
  clientId: uuidSchema,
  /** Null: the contract covers every Einsatzort of its customer. */
  siteId: uuidSchema.nullable(),
});

export const maintenanceCoverageOptionsPageSchema = z.object({
  options: z.array(maintenanceCoverageOptionSchema).max(50),
  hasMore: z.boolean(),
});
