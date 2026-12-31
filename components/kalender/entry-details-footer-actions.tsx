'use client';

import { Check, Pencil, Trash2, X } from 'lucide-react';

import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { Button } from '@/components/ui/button';
import type { EntryDetailsActionId } from './entry-details-commands';
import { ENTRY_DETAILS_FOCUS } from './use-entry-details-focus';

type EntryDetailsActionsProps = {
  isPending: boolean;
  isBusy: (id: EntryDetailsActionId) => boolean;
  canEdit: boolean;
  canApprove: boolean;
  hasPendingEntry: boolean;
  onStartEdit: () => void;
  onReview: (decision: 'approved' | 'rejected') => void;
  /** Answers the failure to show in the confirmation, or null once the block is gone. */
  onDelete: () => Promise<string | null>;
};

/** The deletion stands apart on the left; on a phone the buttons share two columns. */
export function EntryDetailsManageActions({
  isPending,
  isBusy,
  canEdit,
  canApprove,
  hasPendingEntry,
  onStartEdit,
  onReview,
  onDelete,
}: EntryDetailsActionsProps) {
  return (
    <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:justify-end">
      {canEdit && !hasPendingEntry && (
        <ConfirmActionDialog
          trigger={
            <Button
              type="button"
              variant="ghost"
              size="dialog-action"
              disabled={isPending}
              pending={isBusy('delete')}
              className="text-destructive hover:text-destructive sm:mr-auto"
            >
              <Trash2 aria-hidden />
              Löschen
            </Button>
          }
          title="Arbeitsblock löschen?"
          description="Diese Aktion kann nicht rückgängig gemacht werden. Alle zu diesem Arbeitsblock gehörenden Zeit-Einträge, inklusive eventueller Pausen, werden gelöscht."
          confirmLabel="Löschen"
          variant="destructive"
          onConfirm={onDelete}
        />
      )}
      {canApprove && (
        <>
          <Button
            pending={isBusy('reject')}
            type="button"
            variant="outline"
            size="dialog-action"
            onClick={() => onReview('rejected')}
            disabled={isPending}
          >
            <X aria-hidden />
            Ablehnen
          </Button>
          <Button
            pending={isBusy('approve')}
            type="button"
            variant="outline"
            size="dialog-action"
            onClick={() => onReview('approved')}
            disabled={isPending}
          >
            <Check aria-hidden />
            Genehmigen
          </Button>
        </>
      )}
      {canEdit && (
        <Button
          id={ENTRY_DETAILS_FOCUS.edit}
          type="button"
          variant="outline"
          size="dialog-action"
          onClick={onStartEdit}
          disabled={isPending}
          className="last:odd:col-span-2"
        >
          <Pencil aria-hidden />
          Bearbeiten
        </Button>
      )}
    </div>
  );
}
