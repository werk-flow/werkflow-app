import { uuidSchema } from './uuid';
import { z } from './zod';

// `GET /api/field-sync/v1/me` (decision record 0010): who the caller is, the
// organization this request selected and the ones they may choose. No email and
// no other member. A field leaves or changes meaning only in `/v2/`. An installed
// app checks its access with this answer, so a field or role it does not know yet
// must not fail it: the objects are open and `role` is a text.

export const FIELD_SYNC_ME_PATH = '/api/field-sync/v1/me';

export const fieldSyncMeSchema = z.object({
  userId: uuidSchema,
  /** First and last name; null while the person has stored neither. */
  name: z.string().min(1).nullable(),
  organizationId: uuidSchema,
  /** Each organization where the caller's access is operational now, the selected one included. */
  memberships: z.array(
    z.object({
      organizationId: uuidSchema,
      name: z.string(),
      role: z.string(),
    }),
  ),
});
export type FieldSyncMe = z.infer<typeof fieldSyncMeSchema>;
