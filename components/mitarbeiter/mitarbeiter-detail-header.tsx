'use client';

import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { EmploymentStateBadge } from './personnel-state-badges';
import { getEmploymentState } from '@/lib/personnel/types';
import type { PersonnelDetail } from '@/lib/personnel/actions';
import type { MemberDetail } from '@/lib/members/actions';
import { ROLE_LABELS } from '@/lib/roles';
import { MitarbeiterDetailActionsMenu } from './mitarbeiter-detail-member-actions';
import type { MitarbeiterDetailMemberActions } from './use-mitarbeiter-detail-member-actions';

type MitarbeiterDetailHeaderProps = {
  member: MemberDetail;
  personnel: PersonnelDetail | null;
  fullName: string;
  memberActions: MitarbeiterDetailMemberActions;
};

export function EmployeeBadges({ children, ownLine = false }: { children: ReactNode; ownLine?: boolean }) {
  return (
    <span
      className={
        ownLine ? 'flex flex-wrap items-center gap-1.5 max-md:w-full' : 'flex flex-wrap items-center gap-1.5'
      }
    >
      {children}
    </span>
  );
}

export function memberIdentity(member: MemberDetail, personnel: PersonnelDetail | null) {
  return {
    customer: member.email,
    badges: (
      <EmployeeBadges ownLine>
        <Badge variant="secondary" className="text-xs">
          {ROLE_LABELS[member.role]}
        </Badge>
        {personnel && getEmploymentState(personnel.record) !== 'aktiv' && (
          <EmploymentStateBadge state={getEmploymentState(personnel.record)} />
        )}
      </EmployeeBadges>
    ),
  };
}

export function memberHeader({ member, personnel, fullName, memberActions }: MitarbeiterDetailHeaderProps) {
  const {
    canManage,
    availableRoles,
    isUpdatingRole,
    handleRoleChange,
    showActionError,
    setShowRemoveDialog,
  } = memberActions;

  return {
    identity: memberIdentity(member, personnel),
    tools: canManage ? (
      <MitarbeiterDetailActionsMenu
        memberName={fullName}
        memberRole={member.role}
        availableRoles={availableRoles}
        isUpdatingRole={isUpdatingRole}
        onRoleChange={handleRoleChange}
        onRoleChangeFailure={showActionError}
        onRemoveRequest={() => setShowRemoveDialog(true)}
      />
    ) : null,
  };
}
