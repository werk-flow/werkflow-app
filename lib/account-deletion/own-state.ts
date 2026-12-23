import 'server-only';

// What „Konto löschen“ shows the caller for the organization the page renders
// for. The page resolved the caller and their role (lib/org/page-context.ts).

import { logError } from '@/lib/logging';
import { canAdminister } from '@/lib/org/can-administer';
import { readOrganizationDeletionScope } from '@/lib/org/deletion-scope';
import type { UserOrg } from '@/lib/org/types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

export type AccountDeletionState =
  /** A member asks the Admin; `requestedAt` is null without a waiting request. */
  | { kind: 'member'; requestedAt: string | null }
  /** An Admin deletes the organization first, unless its records have to stay. */
  | { kind: 'admin'; organizationDeletable: boolean };

export async function readAccountDeletionState(
  userId: string,
  membership: UserOrg,
): Promise<AccountDeletionState | 'load_failed'> {
  if (canAdminister(membership.role)) {
    const read = await readOrganizationDeletionScope(membership.orgId);
    if (!read.success) return 'load_failed';
    return { kind: 'admin', organizationDeletable: read.scope.retentionRefusals.length === 0 };
  }
  const { data, error } = await createSupabaseAdminClient()
    .from('account_deletion_requests')
    .select('requested_at')
    .eq('organization_id', membership.orgId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    logError('readAccountDeletionState: request read failed', error);
    return 'load_failed';
  }
  return { kind: 'member', requestedAt: data?.requested_at ?? null };
}
