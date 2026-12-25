'use client';

import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { REASON_MIN_8_MESSAGE } from '@/lib/ui/planning-field-validation';
import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import type { PlanningConflict } from '@/lib/planning/types';
import { formatGermanDate } from '@/lib/utils';

export type PlanningWarningDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conflicts: PlanningConflict[];
  onConfirm: (reason: string) => void;
};

/** The warnings the approval answers. */
function PlanningWarningList({ conflicts }: { conflicts: PlanningConflict[] }): React.JSX.Element {
  return (
    <ul className="space-y-2 text-sm">
      {conflicts.map((conflict, index) => (
        <li
          key={`${conflict.kind}-${conflict.employeeRecordId}-${conflict.localDate}-${index}`}
          className="rounded-md border bg-panel px-3 py-2"
        >
          <p className="font-medium">
            {conflict.employeeName ? `${conflict.employeeName}: ` : ''}
            {conflict.message}
          </p>
          {conflict.localDate && (
            <p className="text-xs text-muted-foreground">{formatGermanDate(conflict.localDate)}</p>
          )}
        </li>
      ))}
    </ul>
  );
}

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
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="size-4 text-warning-text" />
            Planungshinweise prüfen
          </DialogTitle>
          <DialogDescription>
            Die Änderung bleibt möglich. WerkFlow dokumentiert eine bewusste Abweichung mit ihrer Begründung.
          </DialogDescription>
        </DialogHeader>
        <PlanningWarningList conflicts={conflicts} />
        <PlanningWarningReasonField reason={reason} reasonError={reasonError} onReasonChange={setReason} />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Änderung zurücknehmen
          </Button>
          <Button
            onClick={() => {
              const nextReasonError = reason.trim().length < 8 ? REASON_MIN_8_MESSAGE : undefined;
              setReasonError(nextReasonError ?? null);
              if (focusFirstInvalidField({ 'planning-warning-reason': nextReasonError })) return;
              onConfirm(reason.trim());
            }}
          >
            Mit Begründung speichern
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
