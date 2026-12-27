'use client';

import { lazyDialog } from '@/components/shared/lazy-dialog';

// People open these on few days of the year, and the task list prefetches the page (`lab.admin.tasks-open`).

export type OwnAbsenceDialogProps = {
  open: boolean;
  /** Closing says whether a save landed, so the entry shows that it settles. */
  onOpenChange: (open: boolean, saved?: boolean) => void;
};

export const lazyVacationRequestDialog = lazyDialog(() =>
  import('./vacation-section-request-dialog').then((mod) => mod.OwnVacationRequestDialog),
);
export const lazySicknessReportDialog = lazyDialog(() =>
  import('./sickness-section-report-dialog').then((mod) => mod.OwnSicknessReportDialog),
);
export const lazySicknessEndDialog = lazyDialog(() =>
  import('./sickness-section-end-dialog').then((mod) => mod.OwnSicknessEndDialog),
);
export const lazySicknessCancelDialog = lazyDialog(() =>
  import('./sickness-section-cancel-dialog').then((mod) => mod.OwnSicknessCancelDialog),
);
