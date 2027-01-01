'use client';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-layout';
import { DateTimeField } from '@/components/ui/date-time-field';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Textarea } from '@/components/ui/textarea';
import type { CustomerRelationshipBundle } from '@/lib/customer-relationships/types';
import type { FollowUpDraft } from './use-follow-up-editor';

interface CustomerFollowUpDialogProps {
  /** Null while the dialog is closed; the parent keeps the draft. */
  followUpDraft: FollowUpDraft | null;
  followUpOwners: CustomerRelationshipBundle['followUpOwners'];
  followUpError: string | null;
  followUpTitleError: string | undefined;
  followUpOwnerError: string | undefined;
  followUpDueError: string | undefined;
  isPending: boolean;
  onDraftChange: (draft: FollowUpDraft) => void;
  onSave: () => void;
  onClose: () => void;
}

export function CustomerFollowUpDialog({
  followUpDraft,
  followUpOwners,
  followUpError,
  followUpTitleError,
  followUpOwnerError,
  followUpDueError,
  isPending,
  onDraftChange,
  onSave,
  onClose,
}: CustomerFollowUpDialogProps) {
  if (!followUpDraft) return null;
  const fields = (
    <>
      {followUpDraft.sourceLabel && (
        <p className="text-sm text-muted-foreground">Quelle: {followUpDraft.sourceLabel}</p>
      )}
      <CustomerFollowUpFields
        followUpDraft={followUpDraft}
        followUpOwners={followUpOwners}
        followUpTitleError={followUpTitleError}
        followUpOwnerError={followUpOwnerError}
        followUpDueError={followUpDueError}
        onDraftChange={onDraftChange}
      />
    </>
  );
  return (
    <DialogLayout
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={followUpDraft?.id ? 'Nachfassaktion bearbeiten' : 'Nachfassaktion anlegen'}
      description="Lege einen klaren nächsten Schritt mit Zuständigkeit und genauer Fälligkeit fest."
      size="form"
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: onSave,
          submit: { label: 'Speichern', pending: isPending },
          error: followUpError,
          sections: [{ fields }],
        },
      }}
    />
  );
}

type CustomerFollowUpFieldsProps = Pick<
  CustomerFollowUpDialogProps,
  'followUpOwners' | 'followUpTitleError' | 'followUpOwnerError' | 'followUpDueError' | 'onDraftChange'
> & { followUpDraft: FollowUpDraft };

/** The title, owner, due date and note fields of an open follow-up draft. */
function CustomerFollowUpFields({
  followUpDraft,
  followUpOwners,
  followUpTitleError,
  followUpOwnerError,
  followUpDueError,
  onDraftChange,
}: CustomerFollowUpFieldsProps) {
  return (
    <>
      <Field density="form" label="Titel" htmlFor="follow-up-title" required error={followUpTitleError}>
        <Input
          value={followUpDraft.title}
          onChange={(event) => onDraftChange({ ...followUpDraft, title: event.target.value })}
          maxLength={160}
        />
      </Field>
      <FormPair>
        <Field density="form" label="Zuständig" htmlFor="follow-up-owner" required error={followUpOwnerError}>
          <SearchableSelect
            options={followUpOwners.map((owner) => ({
              value: owner.userId,
              label: owner.name,
            }))}
            value={followUpDraft.ownerUserId}
            onChange={(value) => onDraftChange({ ...followUpDraft, ownerUserId: value })}
            // A saved owner without access stays named here, but the list no longer offers them.
            readOnlyLabel={
              followUpDraft.ownerUserId === followUpDraft.savedOwner?.userId
                ? followUpDraft.savedOwner.name
                : undefined
            }
            placeholder="Person wählen"
            searchPlaceholder="Person suchen…"
            emptyMessage="Keine Person gefunden"
          />
        </Field>
        <Field
          density="form"
          label="Fällig am"
          htmlFor="follow-up-due-date"
          required
          error={followUpDueError}
        >
          <DateTimeField
            idPrefix="follow-up-due"
            value={followUpDraft.dueAt}
            onChange={(value) => onDraftChange({ ...followUpDraft, dueAt: value })}
            dateAriaLabel="Fälligkeitsdatum"
            invalid={Boolean(followUpDueError)}
          />
        </Field>
      </FormPair>
      <Field density="form" label="Notiz" htmlFor="follow-up-note">
        <Textarea
          value={followUpDraft.note}
          onChange={(event) => onDraftChange({ ...followUpDraft, note: event.target.value })}
          maxLength={2000}
        />
      </Field>
    </>
  );
}
