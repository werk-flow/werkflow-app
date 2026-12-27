'use client';

import { useState } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { usePendingTask } from '@/hooks/use-server-action';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { dispatchErrorMessage } from '@/lib/dispatch/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

export function DispatchReasonDialog({
  title,
  description,
  confirmLabel,
  minLength,
  onClose,
  onConfirm,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  minLength: number;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<string | null>;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { run: runConfirm, isPending: isSaving } = usePendingTask();

  const [reasonError, setReasonError] = useState<string | null>(null);

  const handleConfirm = async () => {
    const nextReasonError =
      reason.trim().length < minLength
        ? `Bitte gib eine Begründung mit mindestens ${minLength} Zeichen an.`
        : undefined;
    setReasonError(nextReasonError ?? null);
    if (focusFirstInvalidField({ 'dispatch-reason-dialog': nextReasonError })) return;
    await runConfirm(async () => {
      try {
        const failure = await onConfirm(reason.trim());
        if (failure) setError(failure);
      } catch {
        setError(dispatchErrorMessage('unexpected_error'));
      }
    });
  };

  const fields = (
    <Field
      density="form"
      label="Begründung"
      htmlFor="dispatch-reason-dialog"
      required
      description={`Mindestens ${minLength} Zeichen.`}
      error={reasonError}
    >
      <Textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={1000} />
    </Field>
  );
  return (
    <DialogLayout
      open
      onOpenChange={(open) => !open && onClose()}
      size="md"
      title={title}
      description={description}
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          sections: [{ fields }],
          error,
          onSubmit: handleConfirm,
          submit: { label: confirmLabel, pending: isSaving },
        },
      }}
    />
  );
}
