import { fieldSyncTodaySchema } from '@werkflow/contracts/today';
import { z } from '@werkflow/contracts/zod';

const { shape } = fieldSyncTodaySchema;
const assignment = shape.assignments.element;
const { visits, project, instructions } = assignment.shape;

/**
 * The day as this app reads it. The server may add a field in `/v1/` (decision 0010), and an installed
 * app must not lose the whole day over it. So each object here drops what it does not know, where the
 * contract the server builds the day with allows nothing else.
 */
export const daySchema = z.object({
  ...shape,
  assignments: z.array(
    z.object({
      ...assignment.shape,
      visits: z.array(z.object(visits.element.shape)).min(1),
      project: z.object(project.unwrap().shape).nullable(),
      instructions: z.array(z.object(instructions.element.shape)),
    }),
  ),
});

/** The day as the phone keeps it. A day kept by an app from before `confirmedAt` has none. */
export const storedDaySchema = daySchema.extend({
  refusedJobs: z.array(z.string()).optional(),
  confirmedAt: z.iso.datetime().nullable().default(null),
});
