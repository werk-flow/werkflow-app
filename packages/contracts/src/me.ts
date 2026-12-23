import { uuidSchema } from './uuid';
import { z } from './zod';

// `GET /api/field-sync/v1/me` (decision record 0010): who the caller is, the
// organization this request selected and the ones they may choose. No email and
// no other member. A field leaves or changes meaning only in `/v2/`.

export const FIELD_SYNC_ME_PATH = '/api/field-sync/v1/me';

export const fieldSyncMeSchema = z.strictObject({
  userId: uuidSchema,
  /** First and last name; null while the person has stored neither. */
  name: z.string().min(1).nullable(),
  organizationId: uuidSchema,
  /** Each organization where the caller's access is operational now, the selected one included. */
  memberships: z.array(
    z.strictObject({
      organizationId: uuidSchema,
      name: z.string(),
      role: z.enum(['admin', 'buero', 'employee']),
    }),
  ),
});
export type FieldSyncMe = z.infer<typeof fieldSyncMeSchema>;
