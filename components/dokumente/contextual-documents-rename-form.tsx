'use client';

import type { ReactElement, ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { DialogBody, DialogFooter } from '@/components/ui/dialog';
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
    <form
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (isPending) return;
        onSubmit();
      }}
      noValidate
      className="flex min-h-0 flex-1 flex-col gap-4"
    >
      <DialogBody>
        <Field label="Dateiname" htmlFor="contextual-document-name" required error={error}>
          <Input
            value={value}
            onChange={(event) => onValueChange(event.target.value)}
            placeholder="Dateiname"
          />
        </Field>
        {feedback}
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={isPending}>
          Abbrechen
        </Button>
        <Button pending={isPending} type="submit" disabled={isPending}>
          Umbenennen
        </Button>
      </DialogFooter>
    </form>
  );
}
