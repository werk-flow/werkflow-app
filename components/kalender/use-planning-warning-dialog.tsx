'use client';

import { useCallback, type ComponentType } from 'react';

import { lazyDialog } from '@/components/shared/lazy-dialog';
import { useWarningApproval } from '@/components/shared/use-warning-approval';
import type { PlanningConflict } from '@/lib/planning/types';
import type { PlanningWarningDialogProps } from './planning-warning-dialog';

// Only a save with planning conflicts shows it, and the field worker's job list prefetches the
// job page's code (`lab.field.cold-start`).
const lazyPlanningWarningDialog = lazyDialog(() =>
  import('./planning-warning-dialog').then((mod) => mod.PlanningWarningDialog),
);

/** The warning's dialog and the download it needs first. */
export type PlanningWarningSource = {
  load: () => Promise<unknown>;
  Dialog: ComponentType<PlanningWarningDialogProps>;
};

type PlanningApproval = { fingerprint: string; reason: string };
type PlanningWarning = { conflicts: PlanningConflict[]; fingerprint: string };

/**
 * Asks for the reason of a save the server refused for planning conflicts. A caller that has
 * nowhere to keep the entered data after a failed download passes the dialog already loaded.
 */
export function usePlanningWarningConfirmation({
  load,
  Dialog,
}: PlanningWarningSource = lazyPlanningWarningDialog): {
  requestApproval: (conflicts: PlanningConflict[], fingerprint: string) => Promise<PlanningApproval | null>;
  warningDialog: React.ReactNode;
} {
  const { warning, ask, answer } = useWarningApproval<PlanningWarning, PlanningApproval>(load);
  const requestApproval = useCallback(
    (conflicts: PlanningConflict[], fingerprint: string) => ask({ conflicts, fingerprint }),
    [ask],
  );
  return {
    requestApproval,
    warningDialog: warning && (
      <Dialog
        key={warning.fingerprint}
        open
        onOpenChange={(open) => !open && answer(null)}
        conflicts={warning.conflicts}
        onConfirm={(reason) => answer({ fingerprint: warning.fingerprint, reason })}
      />
    ),
  };
}
