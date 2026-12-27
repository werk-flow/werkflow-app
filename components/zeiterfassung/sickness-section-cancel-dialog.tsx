'use client';

import { useRef } from 'react';

import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { useClosedMonthsNote } from '@/components/zeiterfassung/use-closed-months-note';
import type { ChangeSicknessDaysResult } from '@/lib/sickness/actions';
import { formatSicknessRange, SICKNESS_ERROR_MESSAGES, type SicknessReport } from '@/lib/sickness/types';
import type { ClosedMonths } from '@/lib/time-accounts/closed-months-missing-absences';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { OwnAbsenceDialogProps } from './own-absence-dialogs';
import { ownSicknessSaved } from './sickness-section-saved';

const CANCEL_FAILED = 'Die Meldung konnte nicht storniert werden.';

export function OwnSicknessCancelDialog({
  report,
  runCancel,
  open,
  onOpenChange,
}: OwnAbsenceDialogProps & {
  report: SicknessReport;
  runCancel: (input: { reportId: string }) => Promise<ChangeSicknessDaysResult>;
}) {
  const saved = useClosedMonthsNote('own', (wasSaved) => onOpenChange(false, wasSaved));
  // The confirmation closes the same way after „Abbrechen“ and after the save; this tells them apart.
  const cancelled = useRef<{ closedMonths: ClosedMonths } | null>(null);

  if (saved.note) {
    return (
      <DialogLayout
        open={open}
        size="md"
        onOpenChange={(next) => !next && saved.close()}
        title="Krankmeldung stornieren"
        description="Die Krankmeldung ist storniert."
        state={{ kind: 'ready', ...ownSicknessSaved([saved.note], saved.close) }}
      />
    );
  }

  return (
    <ConfirmActionDialog
      open={open}
      onOpenChange={(next) => {
        if (next) return;
        if (cancelled.current) saved.finishSave(cancelled.current.closedMonths);
        else saved.close();
      }}
      title="Krankmeldung stornieren"
      description={`Die Krankmeldung vom ${formatSicknessRange(report)} wird storniert und zählt nicht mehr als Abwesenheit.`}
      confirmLabel="Stornieren"
      variant="destructive"
      onConfirm={async () => {
        try {
          const result = await runCancel({ reportId: report.id });
          if (!result.success) return describeFailure(result.error, SICKNESS_ERROR_MESSAGES, CANCEL_FAILED);
          cancelled.current = { closedMonths: result.closedMonths };
          return null;
        } catch {
          return CANCEL_FAILED;
        }
      }}
    />
  );
}
