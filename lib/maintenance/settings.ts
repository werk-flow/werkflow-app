import { z } from '@/lib/zod';

export const maintenanceLookaheadDaysSchema = z.number().int().min(1).max(90);
export const maintenanceLookaheadInputSchema = z.object({ days: maintenanceLookaheadDaysSchema });
