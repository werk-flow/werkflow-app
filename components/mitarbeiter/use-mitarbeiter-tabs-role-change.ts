'use client';

import { useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useBanner } from '@/components/ui/banner';
import type { OrgMember } from './members-table';
import { getRoleLabel } from '@/lib/roles';
import { useBusyIds } from '@/hooks/use-busy-id';
import type { OptimisticList } from '@/hooks/use-optimistic-list';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { updateMemberRole } from '@/lib/members/actions';
import type { OrgRole } from '@/lib/roles';
import { getMemberActionErrorMessage } from '@/lib/members/errors';

type MitarbeiterTabsRoleChangeInput = {
  /** The merged member list the table shows. */
  members: OrgMember[];
  /** The server list; the busy mark holds until it changes. */
  initialMembers: OrgMember[];
  updateMember: (id: string, next: OrgMember) => void;
  revertMember: OptimisticList<OrgMember>['revert'];
};

// Role change: the row flips at once and stays marked until the refreshed
// list lands; the banner fires only after the server confirmed. A failure
// rolls the role back and resolves with its sentence, which the caller shows
// at its point of action (the row's banner or the open confirmation).
export function useMitarbeiterTabsRoleChange({
  members,
  initialMembers,
  updateMember,
  revertMember,
}: MitarbeiterTabsRoleChangeInput) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const { run: runBusy, busyIds } = useBusyIds();
  const waitForMembers = useSettleOnChange(initialMembers);

  const handleRoleChange = useCallback(
    (memberId: string, newRole: OrgRole, firstName: string, lastName: string): Promise<string | null> => {
      const member = members.find((candidate) => candidate.user_id === memberId);
      if (!member) return Promise.resolve(null);
      const displayName = `${firstName} ${lastName}`.trim() || 'Mitglied';
      updateMember(memberId, { ...member, role: newRole });
      return runBusy(memberId, async () => {
        const result = await updateMemberRole(memberId, newRole).catch(() => null);
        if (!result || !result.success) {
          let refusal: string | null = null;
          revertMember(
            memberId,
            `Die Rolle von ${displayName} konnte nicht geändert werden: ${getMemberActionErrorMessage(result)}`,
            (message) => {
              refusal = message;
            },
          );
          return refusal;
        }
        showBanner({
          variant: 'success',
          message: `Die Rolle von ${displayName} wurde erfolgreich zu ${getRoleLabel(newRole)} geändert.`,
        });
        router.refresh();
        await waitForMembers();
        return null;
      });
    },
    [members, updateMember, revertMember, runBusy, router, showBanner, waitForMembers],
  );

  return { handleRoleChange, busyIds };
}
