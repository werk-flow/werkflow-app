'use client';

import type { ReactElement } from 'react';

import type { MaintenanceCatalogs, MaintenancePlanItem } from '@/lib/maintenance/types';
import { MaintenancePlanActionDialog } from './maintenance-plan-action-dialog';
import type { PlanAction } from './maintenance-plan-cards';
import { MaintenancePlanContractDialog } from './maintenance-plan-contract-dialog';
import { MaintenancePlanDialog } from './maintenance-plan-dialog';

/** The plan each dialog is open for, or null while it is closed. */
type PlanDialogTargets = {
  editPlan: MaintenancePlanItem | null;
  setEditPlan: (plan: MaintenancePlanItem | null) => void;
  contractPlan: MaintenancePlanItem | null;
  setContractPlan: (plan: MaintenancePlanItem | null) => void;
  planAction: PlanAction | null;
  setPlanAction: (action: PlanAction | null) => void;
};

/** The chosen plan's edit, contract or status dialog, mounted while its target is set. */
export function MaintenancePlanDialogs({
  targets,
  catalogs,
  settleOn,
}: {
  targets: PlanDialogTargets;
  catalogs: MaintenanceCatalogs | null;
  settleOn: (id: string) => () => void;
}): ReactElement {
  const { editPlan, setEditPlan, contractPlan, setContractPlan, planAction, setPlanAction } = targets;
  return (
    <>
      {editPlan && (
        <MaintenancePlanDialog
          open
          onOpenChange={(open) => {
            if (!open) setEditPlan(null);
          }}
          templates={catalogs?.templates ?? null}
          initial={editPlan}
          onSaved={settleOn(editPlan.id)}
        />
      )}
      {contractPlan && (
        <MaintenancePlanContractDialog
          open
          onOpenChange={(open) => {
            if (!open) setContractPlan(null);
          }}
          plan={contractPlan}
          onSaved={settleOn(contractPlan.id)}
        />
      )}
      {planAction && (
        <MaintenancePlanActionDialog
          open
          onOpenChange={(open) => {
            if (!open) setPlanAction(null);
          }}
          {...planAction}
          onSaved={settleOn(planAction.plan.id)}
        />
      )}
    </>
  );
}
