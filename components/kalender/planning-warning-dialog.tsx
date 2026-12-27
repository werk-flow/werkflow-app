'use client';

import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { REASON_MIN_8_MESSAGE } from '@/lib/ui/planning-field-validation';
import { useState } from 'react';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import type { PlanningConflict } from '@/lib/planning/types';
import { PlanningConflicts } from './planning-conflicts';

export type PlanningWarningDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conflicts: PlanningConflict[];
  onConfirm: (reason: string) => void;
};

function PlanningWarningReasonField({
  reason,
  reasonError,
  onReasonChange,
}: {
  reason: string;
  reasonError: string | null;
  onReasonChange: (reason: string) => void;
}): React.JSX.Element {
  return (
    <Field
      density="form"
      label="Kurze Begründung"
      htmlFor="planning-warning-reason"
      required
      description="Mindestens 8 Zeichen."
      error={reasonError}
    >
      <Textarea
        value={reason}
        onChange={(event) => onReasonChange(event.target.value)}
        placeholder="z. B. abgestimmter Notdiensteinsatz"
        // planning_occurrence_assessments.override_reason holds at most 500 characters.
        maxLength={500}
      />
    </Field>
  );
}

/** Asks for the reason that saves a change in spite of its planning conflicts. */
export function PlanningWarningDialog({
  open,
  onOpenChange,
  conflicts,
  onConfirm,
}: PlanningWarningDialogProps): React.JSX.Element {
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  function confirm() {
    const nextReasonError = reason.trim().length < 8 ? REASON_MIN_8_MESSAGE : undefined;
    setReasonError(nextReasonError ?? null);
    if (focusFirstInvalidField({ 'planning-warning-reason': nextReasonError })) return;
    onConfirm(reason.trim());
  }
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      size="2xl"
      title="Planungshinweise prüfen"
      description="Die Änderung bleibt möglich. WerkFlow dokumentiert eine bewusste Abweichung mit ihrer Begründung."
      state={{
        kind: 'ready',
        content: (
          <div className="space-y-4">
            <PlanningConflicts conflicts={conflicts} />
            <PlanningWarningReasonField
              reason={reason}
              reasonError={reasonError}
              onReasonChange={setReason}
            />
          </div>
        ),
        secondaryActions: [{ label: 'Änderung zurücknehmen', onClick: () => onOpenChange(false) }],
        action: { label: 'Mit Begründung speichern', onClick: confirm },
      }}
    />
  );
}
