'use client';

import { useState } from 'react';
import { PlusCircle, UserPlus } from 'lucide-react';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { SwitcherSelect } from '@/components/ui/switcher-select';
import { useOrganization } from './organization-context';
import { useSidebar } from '@/components/sidebar/app-shell';
import { CreateOrgDialog } from './create-org-dialog';
import { getRoleLabel } from '@/lib/roles';
import { canAdminister } from '@/lib/org/can-administer';

// Only joining an organization needs the code form on the field worker's phone.
const lazyJoinOrgDialog = lazyDialog(() => import('./join-org-dialog').then((mod) => mod.JoinOrgDialog));

export function OrganizationSwitcher() {
  const { memberships, activeOrgId, setActiveOrg, isLoading, isSwitchingOrg } = useOrganization();
  const { setIsOpen: setSidebarOpen } = useSidebar();
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [isJoinDialogOpen, setIsJoinDialogOpen] = useState(false);
  // A further organization is paid from one the caller administers, the active one first.
  const adminOrganizationId = (
    memberships.find((membership) => membership.orgId === activeOrgId && canAdminister(membership.role)) ??
    memberships.find((membership) => canAdminister(membership.role))
  )?.orgId;

  const handleChange = async (value: string) => {
    if (!value || value === activeOrgId) return;
    // Collapse the sidebar on mobile after switching orgs
    setSidebarOpen(false);
    await setActiveOrg(value);
  };

  return (
    <>
      <SwitcherSelect
        id="organization-switcher"
        ariaLabel="Organisation wählen"
        listLabel="Deine Organisationen"
        options={memberships.map((org) => ({
          value: org.orgId,
          label: org.name,
          description: getRoleLabel(org.role),
        }))}
        value={activeOrgId ?? ''}
        onChange={(value) => void handleChange(value)}
        placeholder="Organisation wählen"
        searchPlaceholder="Name suchen …"
        emptyMessage="Keine Organisation gefunden"
        disabled={isLoading || isSwitchingOrg || memberships.length === 0}
        // Admins create organizations; everyone else joins one with its code.
        action={
          adminOrganizationId
            ? {
                label: 'Organisation erstellen',
                icon: <PlusCircle className="size-4" />,
                onClick: () => setIsCreateDialogOpen(true),
              }
            : {
                label: 'Organisation beitreten',
                icon: <UserPlus className="size-4" />,
                onClick: () => setIsJoinDialogOpen(true),
              }
        }
      />

      {adminOrganizationId && (
        <CreateOrgDialog
          open={isCreateDialogOpen}
          onOpenChange={setIsCreateDialogOpen}
          adminOrganizationId={adminOrganizationId}
        />
      )}
      <lazyJoinOrgDialog.Dialog open={isJoinDialogOpen} onOpenChange={setIsJoinDialogOpen} />
    </>
  );
}
