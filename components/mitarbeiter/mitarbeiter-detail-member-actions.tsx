'use client';

import { UserCog, UserMinus } from 'lucide-react';

import { RecordToolsMenu } from '@/components/shared/record-tools-menu';
import {
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu';
import type { OrgRole } from '@/lib/roles';
import { ROLE_LABELS } from '@/lib/roles';
import {
  RoleEscalationConfirmDialog,
  useConfirmedRoleChange,
  type RoleChange,
} from './role-escalation-confirm-dialog';

type MitarbeiterDetailActionsMenuProps = {
  memberName: string;
  memberRole: OrgRole;
  availableRoles: OrgRole[];
  isUpdatingRole: boolean;
  onRoleChange: RoleChange;
  onRoleChangeFailure: (message: string) => void;
  onRemoveRequest: () => void;
};

export function MitarbeiterDetailActionsMenu({
  memberName,
  memberRole,
  availableRoles,
  isUpdatingRole,
  onRoleChange,
  onRoleChangeFailure,
  onRemoveRequest,
}: MitarbeiterDetailActionsMenuProps) {
  const roleChange = useConfirmedRoleChange(memberRole, onRoleChange, onRoleChangeFailure);

  return (
    <>
      <RecordToolsMenu
        busy={isUpdatingRole}
        menu={[{ id: 'remove', icon: UserMinus, label: 'Entfernen', danger: true, onClick: onRemoveRequest }]}
        submenu={
          availableRoles.length > 0 ? (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <UserCog className="size-4" />
                Rolle ändern
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {availableRoles.map((role) => (
                  <DropdownMenuItem key={role} onClick={() => roleChange.requestRoleChange(role)}>
                    {ROLE_LABELS[role]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          ) : null
        }
      />
      {roleChange.confirmingRole && (
        <RoleEscalationConfirmDialog memberName={memberName} roleChange={roleChange} />
      )}
    </>
  );
}
