'use client';

import { useState, type ReactElement } from 'react';
import { FileCheck2 } from 'lucide-react';

import { useOrganization } from '@/components/organization/organization-context';
import { usePageAction } from '@/components/shared/page-action';
import { RecordToolsMenu } from '@/components/shared/record-tools-menu';
import { useBanner } from '@/components/ui/banner';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

import {
  MaintenanceCoverageDialog,
  type MaintenanceCoverageCreateSubmission,
} from './maintenance-coverage-dialog';
import { maintenanceSubmissions } from './use-maintenance-pending-creates';

/** Wartung's rarer actions beside its create button. They hide with it while the workspace is unavailable. */
export function MaintenanceMenu(): ReactElement | null {
  const { unavailable } = usePageAction();
  const { activeOrg } = useOrganization();
  const { showBanner } = useBanner();
  const [open, setOpen] = useState(false);
  if (unavailable || !activeOrg || !canDoOfficeWork(activeOrg.role)) return null;

  const announce = (submission: MaintenanceCoverageCreateSubmission): void => {
    if (maintenanceSubmissions.announce(submission)) return;
    // The menu works before the lists have loaded, and then nobody else shows a refusal.
    void submission.result.then((outcome) => {
      if (!outcome.success) showBanner({ variant: 'error', message: outcome.message });
    });
  };

  return (
    <>
      <RecordToolsMenu
        menu={[
          {
            id: 'coverage',
            icon: FileCheck2,
            label: 'Wartungsvertrag erfassen',
            onClick: () => setOpen(true),
          },
        ]}
      />
      {open && <MaintenanceCoverageDialog open onOpenChange={setOpen} onSubmitted={announce} />}
    </>
  );
}
