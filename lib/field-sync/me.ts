import 'server-only';

import { getCachedMemberships, getCachedUserProfile } from '@/lib/data/cached';
import type { ActionContext } from '@/lib/org/action-context';
import type { FieldSyncMe } from '@werkflow/contracts/me';

/** The caller of a field sync request as the phone's profile shows them. Throws when a read fails. */
export async function readFieldSyncMe(context: ActionContext): Promise<FieldSyncMe> {
  const [profile, memberships] = await Promise.all([
    // The phone gets no email, so the read is given none.
    getCachedUserProfile(context.userId, ''),
    getCachedMemberships(context.userId),
  ]);
  return {
    userId: context.userId,
    name: [profile?.firstName?.trim(), profile?.lastName?.trim()].filter(Boolean).join(' ') || null,
    organizationId: context.orgId,
    memberships: memberships.map(({ orgId, name, role }) => ({ organizationId: orgId, name, role })),
  };
}
