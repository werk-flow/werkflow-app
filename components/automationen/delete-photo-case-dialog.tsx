'use client';

import { useState } from 'react';

import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { useServerAction } from '@/hooks/use-server-action';
import { deletePhotoCase } from '@/lib/photo-cases/actions';
import type { SentPhotoCase } from '@/lib/photo-cases/case-page';
import type { PhotoCaseListEntry } from '@/lib/photo-cases/list-page';
import { PHOTO_CASE_DELETE_FAILED, PHOTO_CASE_REFUSALS } from '@/lib/photo-cases/messages';
import { describeFailure } from '@werkflow/copy/action-messages';

type DeletedCase = Pick<PhotoCaseListEntry, 'id' | 'customerName' | 'unsentPhotos'>;

type DeletedContent = Pick<SentPhotoCase, 'client' | 'answers' | 'missing'>;

/** What goes with the case. It never sounds like deleting the customer. */
function deletionEffect({ unsentPhotos }: DeletedCase, sent: DeletedContent | null): string {
  if (!sent)
    return unsentPhotos > 0
      ? 'Der Link funktioniert dann nicht mehr, und die Fotos werden mitgelöscht.'
      : 'Der Link funktioniert dann nicht mehr.';
  return [
    'Die Angaben und Fotos werden mitgelöscht.',
    sent.missing && 'Der Link funktioniert dann nicht mehr.',
    sent.client && 'Der Kunde bleibt in WerkFlow.',
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * Deletes a case as the office saw it when it opened the confirmation: `sent` takes the Anfrage and its photos along.
 * A refresh that ends while it is open changes neither its words nor what it deletes.
 */
export function DeletePhotoCaseDialog({
  organizationId,
  open,
  onOpenChange,
  onDeleted,
  ...current
}: {
  organizationId: string;
  photoCase: DeletedCase;
  sent: DeletedContent | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void | Promise<never>;
}) {
  const [{ photoCase, sent }] = useState(current);
  const { run } = useServerAction(deletePhotoCase);
  return (
    <ConfirmActionDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`${sent ? 'Anfrage von' : 'Link für'} „${photoCase.customerName}“ löschen?`}
      description={`${deletionEffect(photoCase, sent)} Das lässt sich nicht rückgängig machen.`}
      confirmLabel="Endgültig löschen"
      variant="destructive"
      onConfirm={async () => {
        const result = await run({
          organizationId,
          caseId: photoCase.id,
          withRequest: sent !== null,
          answers: sent?.answers.length ?? 0,
        });
        // Someone else deleted the case first: that is what this press wanted.
        if (!result.success && result.error !== 'photo_case_not_found')
          return describeFailure(result.error, PHOTO_CASE_REFUSALS, PHOTO_CASE_DELETE_FAILED);
        await onDeleted();
        return null;
      }}
    />
  );
}
