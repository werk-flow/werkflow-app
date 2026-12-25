'use client';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import type { SicknessReport } from '@/lib/sickness/types';

import { SicknessReportFields } from './sickness-report-record-dialog';
import { useSicknessReportCorrectionForm } from './use-sickness-report-correction-form';

export function CorrectSicknessDialog({
  report,
  onClose,
}: {
  report: SicknessReport;
  onClose: (saved: boolean) => void;
}) {
  const form = useSicknessReportCorrectionForm(report, onClose);
  const { reason, setReason, isSaving, error, fieldErrors, handleSubmit } = form;

  return (
    <DialogLayout
      open
      size="md"
      onOpenChange={(open) => !open && onClose(false)}
      title="Krankmeldung korrigieren"
      description="Jede Korrektur bleibt im Verlauf nachvollziehbar."
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          sections: [
            {
              fields: (
                <>
                  <SicknessReportFields mode="correct" form={form} />
                  <Field
                    density="form"
                    label="Grund"
                    htmlFor="correct-sickness-reason"
                    required
                    error={fieldErrors?.reason}
                  >
                    <Textarea
                      placeholder="z. B. Datum telefonisch korrigiert"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      disabled={isSaving}
                    />
                  </Field>
                </>
              ),
            },
          ],
          onSubmit: handleSubmit,
          submit: { label: 'Korrektur speichern', pending: isSaving, pendingLabel: 'Wird gespeichert…' },
          error,
        },
      }}
    />
  );
}
