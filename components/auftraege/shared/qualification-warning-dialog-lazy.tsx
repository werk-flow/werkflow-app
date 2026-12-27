'use client';

import { lazyDialog } from '@/components/shared/lazy-dialog';
import { useWarningApproval } from '@/components/shared/use-warning-approval';
import type { AssignmentApproval, AssignmentEvaluation } from '@/lib/qualifications/types';
import type { QualificationWarningDialogProps } from './qualification-warning-dialog';

// Only an assignment with a qualification gap shows it, and the field worker's job list
// prefetches the job page's code (`lab.field.cold-start`).
export const lazyQualificationWarningDialog = lazyDialog<
  QualificationWarningDialogProps & { open: boolean; onOpenChange: (open: boolean) => void }
>(() => import('./qualification-warning-dialog').then((mod) => mod.QualificationWarningDialog));

/** Asks for the reason of an assignment the server refused for a qualification gap. */
export function useQualificationWarningConfirmation(): {
  requestApproval: (evaluation: AssignmentEvaluation) => Promise<AssignmentApproval | null>;
  warningDialog: React.ReactNode;
} {
  const { warning, ask, answer } = useWarningApproval<AssignmentEvaluation, AssignmentApproval>(
    lazyQualificationWarningDialog.load,
  );
  return {
    requestApproval: ask,
    warningDialog: warning && (
      <lazyQualificationWarningDialog.Dialog
        open
        onOpenChange={(open) => !open && answer(null)}
        evaluation={warning}
        onCancel={() => answer(null)}
        onConfirm={answer}
      />
    ),
  };
}
