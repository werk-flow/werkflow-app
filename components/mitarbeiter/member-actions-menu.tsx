'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { MoreHorizontal, UserCog, UserMinus, ExternalLink } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useBanner } from '@/components/ui/banner';
import { untilPageLeaves, usePendingTask } from '@/hooks/use-server-action';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { removeMember } from '@/lib/members/actions';
import type { OrgRole } from '@/lib/roles';
import { bueroMayManage, ROLE_LABELS } from '@/lib/roles';
import { getMemberActionErrorMessage } from '@/lib/members/errors';
import { MemberRemoveConfirmDialog } from './member-actions-menu-remove-dialog';
import { RoleEscalationConfirmDialog, useConfirmedRoleChange } from './role-escalation-confirm-dialog';
import { loadDocument } from '@/lib/navigation/document-load';
import { canAdminister } from '@/lib/org/can-administer';

const ADMIN_ASSIGNABLE_ROLES: OrgRole[] = ['buero', 'employee'];

const BUERO_ASSIGNABLE_ROLES: OrgRole[] = ['employee'];

interface MemberActionsMenuProps {
  memberId: string;
  memberName: string;
  memberFirstName: string;
  memberLastName: string;
  memberRole: OrgRole;
  currentUserId: string;
  currentUserRole: OrgRole;
  removalBlockedMessage?: string | undefined;
  /** The list has a change for this row in flight (role change settling). */
  isBusy?: boolean;
  /**
   * The list owns the role change: optimistic role, the server call, the
   * rollback and the banner, so the row shows pending until props land.
   */
  onRoleChange: (
    memberId: string,
    newRole: OrgRole,
    firstName: string,
    lastName: string,
  ) => Promise<string | null>;
}

export function MemberActionsMenu({
  memberId,
  memberName,
  memberFirstName,
  memberLastName,
  memberRole,
  currentUserId,
  currentUserRole,
  removalBlockedMessage,
  isBusy = false,
  onRoleChange,
}: MemberActionsMenuProps) {
  const router = useRouter();
  const { run: runRemove, isPending: isRemoving } = usePendingTask();
  const [showRemoveDialog, setShowRemoveDialog] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { showBanner } = useBanner();
  const roleChange = useConfirmedRoleChange(
    memberRole,
    (role) => onRoleChange(memberId, role, memberFirstName, memberLastName),
    (message) => showBanner({ variant: 'error', message }),
  );

  // Check if this is the current user's own row
  const isOwnRow = memberId === currentUserId;

  const canBueroManage = currentUserRole === 'buero' && bueroMayManage(memberRole);

  // Admins can manage anyone except themselves
  const canAdminManage = canAdminister(currentUserRole) && !isOwnRow && !canAdminister(memberRole);

  // Determine if current user can actually manage this member
  const canActuallyManage = canAdminManage || canBueroManage;

  const getAvailableRoles = (): OrgRole[] => {
    if (!canActuallyManage) return [];
    const assignableRoles = canAdminister(currentUserRole) ? ADMIN_ASSIGNABLE_ROLES : BUERO_ASSIGNABLE_ROLES;
    return assignableRoles.filter((role) => role !== memberRole);
  };

  const handleRemove = async () => {
    if (isRemoving) return;
    setError(null);

    await runRemove(async () => {
      try {
        const result = await removeMember(memberId);

        if (result.success) {
          setShowRemoveDialog(false);
          // Stay pending: the component unmounts after navigation and the
          // destination page shows the success banner.
          // Hard navigation: a Realtime-triggered refresh of the removed
          // member's surface can redirect to plain /mitarbeiter and land after a
          // soft push, dropping the banner param (the documented post-delete
          // race; same remedy as the customer delete).
          loadDocument(`/mitarbeiter?removed_member=${encodeURIComponent(memberName || 'Mitglied')}`);
          return untilPageLeaves();
        }
        setError(getMemberActionErrorMessage(result));
      } catch {
        setError(getMemberActionErrorMessage(null));
      }
    });
  };

  // Don't render anything if user can't manage this member
  if (!canActuallyManage) {
    return null;
  }

  const availableRoles = getAvailableRoles();

  // Show loading state for either role change or member removal
  const isLoading = isBusy || isRemoving;

  return (
    <>
      <MemberActionsDropdown
        isLoading={isLoading}
        availableRoles={availableRoles}
        onShowDetails={() => router.push(`/mitarbeiter/${memberId}`)}
        onRoleSelect={roleChange.requestRoleChange}
        onRemove={() => setShowRemoveDialog(true)}
      />

      <RoleEscalationConfirmDialog memberName={memberName} roleChange={roleChange} />

      <MemberRemoveConfirmDialog
        open={showRemoveDialog}
        onOpenChange={setShowRemoveDialog}
        memberName={memberName}
        removalBlockedMessage={removalBlockedMessage}
        error={error}
        isRemoving={isRemoving}
        onRemove={handleRemove}
      />
    </>
  );
}

type MemberActionsDropdownProps = {
  isLoading: boolean;
  availableRoles: OrgRole[];
  onShowDetails: () => void;
  onRoleSelect: (role: OrgRole) => void;
  onRemove: () => void;
};

function MemberActionsDropdown({
  isLoading,
  availableRoles,
  onShowDetails,
  onRoleSelect,
  onRemove,
}: MemberActionsDropdownProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          pending={isLoading}
          variant="ghost"
          size="icon-sm"
          label="Aktionen öffnen"
          disabled={isLoading}
        >
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={onShowDetails}>
          <ExternalLink className="size-4" />
          Details anzeigen
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {availableRoles.length > 0 && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <UserCog className="size-4" />
              Rolle ändern
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {availableRoles.map((role) => (
                <DropdownMenuItem key={role} onClick={() => onRoleSelect(role)}>
                  {ROLE_LABELS[role]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={onRemove}>
          <UserMinus className="size-4" />
          Entfernen
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
