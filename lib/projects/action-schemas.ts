import { z } from '@/lib/zod';

import { blankableIsoDateSchema, blankableUuidSchema } from '@/lib/jobs/action-schemas';
import { uuidSchema } from '@/lib/validation/uuid';

// Boundary schemas of the project Server Actions in ./actions.ts: the arguments arrive from the network unchecked. Blank
// strings keep their meaning (an empty id or date clears the value).

const projectFieldsSchema = z.object({
  name: z.string().max(500),
  description: z.string().max(20_000).nullish(),
  clientId: blankableUuidSchema.nullish(),
  projectNumber: z.string().max(100).nullish(),
  plannedStartDate: blankableIsoDateSchema.nullish(),
  plannedEndDate: blankableIsoDateSchema.nullish(),
  siteId: blankableUuidSchema.nullish(),
  contactId: blankableUuidSchema.nullish(),
});

export const createProjectInputSchema = projectFieldsSchema.extend({
  templateVersionId: blankableUuidSchema.optional(),
});

// Stored values may predate today's length limits.
const openedProjectSchema = z
  .strictObject({
    name: z.string(),
    description: z.string().nullable(),
    clientId: uuidSchema.nullable(),
    projectNumber: z.string().nullable(),
    plannedStartDate: z.string().date().nullable(),
    plannedEndDate: z.string().date().nullable(),
    siteId: uuidSchema.nullable(),
    contactId: uuidSchema.nullable(),
  })
  .partial();
export type OpenedProjectValues = z.input<typeof openedProjectSchema>;

const projectEditSchema = projectFieldsSchema.partial().extend({ expected: openedProjectSchema.optional() });

function hasOpenedProjectValues({ expected, ...edit }: z.output<typeof projectEditSchema>): boolean {
  if (!expected) return true;
  return openedProjectSchema.keyof().options.every((field) => {
    const required =
      edit[field] !== undefined ||
      (field === 'clientId' && (edit.siteId !== undefined || edit.contactId !== undefined)) ||
      (edit.clientId !== undefined && (field === 'siteId' || field === 'contactId'));
    return required === (expected[field] !== undefined);
  });
}

export const updateProjectArgumentsSchema = z.object({
  projectId: uuidSchema,
  input: projectEditSchema.refine(hasOpenedProjectValues),
});
