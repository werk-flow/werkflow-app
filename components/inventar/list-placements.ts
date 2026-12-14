import type { InsertPlacement } from '@/hooks/use-optimistic-list';
import type { JobMaterialLine } from '@/lib/inventory/types';

/**
 * The reader lists a job's material lines oldest first, so a new line closes
 * the list (realtime-and-caching.md, "A create lands in place").
 */
export const JOB_MATERIAL_LINE_PLACEMENT: InsertPlacement<JobMaterialLine> = {
  strategy: 'creation-order',
  newest: 'last',
};
