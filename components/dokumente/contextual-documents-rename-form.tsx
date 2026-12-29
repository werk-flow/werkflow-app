'use client';

import type { ReactElement, ReactNode } from 'react';

import { FormBody } from '@/components/shared/form-body';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';

type ContextualDocumentsRenameFormProps = {
  value: string;
  error: string | null;
  isPending: boolean;
  /** Why the name cannot be saved yet, with its way on. */
  feedback: ReactNode;
  onValueChange: (value: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
};

/** Body and footer of the rename dialog of a contextual document list. */
export function ContextualDocumentsRenameForm({
  value,
  error,
  isPending,
  feedback,
  onValueChange,
  onCancel,
  onSubmit,
}: ContextualDocumentsRenameFormProps): ReactElement {
  return (
    <FormBody
      dialog={{
        secondaryAction: (
          <Button type="button" size="dialog-action" variant="ghost" onClick={onCancel} disabled={isPending}>
            Abbrechen
          </Button>
        ),
      }}
      state={{
        kind: 'ready',
        onSubmit,
        submit: { label: 'Umbenennen', pending: isPending },
        feedback,
        sections: [
          {
            fields: (
              <Field label="Dateiname" htmlFor="contextual-document-name" required error={error}>
                <Input
                  value={value}
                  onChange={(event) => onValueChange(event.target.value)}
                  placeholder="Dateiname"
                />
              </Field>
            ),
          },
        ],
      }}
    />
  );
}
