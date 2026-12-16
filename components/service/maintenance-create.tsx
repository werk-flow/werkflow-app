'use client';

import { useState, type ReactElement } from 'react';
import { FileCheck2, Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import type { MaintenanceCatalogs } from '@/lib/maintenance/types';

import { MaintenanceCoverageDialog } from './maintenance-coverage-dialog';
import { MaintenancePlanDialog } from './maintenance-plan-dialog';
import { maintenanceSubmissions } from './use-maintenance-pending-creates';

export type MaintenanceCreation = 'plan' | 'coverage';

/** The toolbar actions; the page renders them beside the h2, ahead of the workspace. */
export function MaintenanceCreateButtons({
  templates,
}: {
  /** Null: the catalog read failed, and the plan dialog's template field shows it. */
  templates: MaintenanceCatalogs['templates'] | null;
}): ReactElement {
  const [create, setCreate] = useState<MaintenanceCreation | null>(null);
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" onClick={() => setCreate('coverage')}>
        <FileCheck2 className="size-4" />
        Wartungsvertrag erfassen
      </Button>
      <Button type="button" onClick={() => setCreate('plan')}>
        <Plus className="size-4" />
        Wartungsplan anlegen
      </Button>
      <MaintenanceCreateDialogs create={create} onClose={() => setCreate(null)} templates={templates} />
    </div>
  );
}

/** The plan or contract dialog, opened from the toolbar or from an empty list. */
export function MaintenanceCreateDialogs({
  create,
  onClose,
  templates,
}: {
  create: MaintenanceCreation | null;
  onClose: () => void;
  templates: MaintenanceCatalogs['templates'] | null;
}): ReactElement | null {
  const closeOnDismiss = (open: boolean) => {
    if (!open) onClose();
  };
  if (create === 'plan')
    return (
      <MaintenancePlanDialog
        open
        onOpenChange={closeOnDismiss}
        templates={templates}
        onSubmitted={maintenanceSubmissions.announce}
      />
    );
  if (create === 'coverage')
    return (
      <MaintenanceCoverageDialog
        open
        onOpenChange={closeOnDismiss}
        onSubmitted={maintenanceSubmissions.announce}
      />
    );
  return null;
}
