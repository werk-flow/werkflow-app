'use client';

import { type ComponentProps, useState } from 'react';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { StaleRegion } from '@/components/shared/stale-region';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

export function DecisionReasonDialog({
  fieldId,
  label = 'Grund',
  missing = 'Bitte gib einen Grund an.',
  initialReason = '',
  maxLength,
  read,
  title,
  description,
  confirmLabel,
  isBusy,
  submitError,
  onConfirm,
  onClose,
}: {
  fieldId: string;
  label?: string;
  missing?: string;
  initialReason?: string;
  maxLength?: number;
  read?: Pick<ComponentProps<typeof StaleRegion>, 'stale' | 'onRetry'>;
  title: string;
  description: string;
  confirmLabel: string;
  isBusy: boolean;
  submitError: string | null;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState(initialReason);
  const [attempted, setAttempted] = useState(false);
  const reasonError = reason.trim() ? undefined : missing;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAttempted(true);
    if (focusFirstInvalidField({ [fieldId]: reasonError })) return;
    onConfirm(reason.trim());
  };

  const field = (
    <Field
      density="form"
      label={label}
      htmlFor={fieldId}
      required
      error={attempted ? reasonError : undefined}
    >
      <Textarea
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        disabled={isBusy}
        maxLength={maxLength}
      />
    </Field>
  );
  return (
    <DialogLayout
      open
      size="md"
      title={title}
      description={description}
      onOpenChange={(open) => !open && onClose()}
      state={{
        kind: 'form',
        cancel: false,
        secondaryAction: { label: 'Abbrechen', variant: 'ghost', onClick: onClose },
        form: {
          kind: 'ready',
          onSubmit: handleSubmit,
          submit: { label: confirmLabel, pending: isBusy, disabled: read?.stale ?? false },
          error: submitError,
          sections: [{ fields: read ? <StaleRegion {...read}>{field}</StaleRegion> : field }],
        },
      }}
    />
  );
}
