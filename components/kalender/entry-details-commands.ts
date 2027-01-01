// Delete and review commands of the calendar entry details dialog, and the
// context every dialog command (including the save in entry-details-save.ts)
// reports through.

import type { useBanner } from '@/components/ui/banner';
import { describeBatchRefusal } from '@werkflow/copy/action-messages';
import { deleteEntry } from '@/lib/time-tracking/entry-block-actions';
import { reviewEntries } from '@/lib/time-tracking/review-actions';
import { seenEntries, type TimeEntry } from '@/lib/time-tracking/types';
import { isUuid } from '@/lib/validation/uuid';
import { formatActionError } from './entry-details-labels';
import type { EntryDetailsDraft } from './use-entry-details-draft';
import type { EntryDetailsSnapshot } from './use-entry-details-session';

export type EntryDetailsActionId = 'save' | 'delete' | 'approve' | 'reject';

export type EntryDetailsCommandContext = {
  runAction: <Result>(id: EntryDetailsActionId, task: () => Promise<Result>) => Promise<Result>;
  showBanner: ReturnType<typeof useBanner>['showBanner'];
  setError: (error: string | null) => void;
  onOpenChange: (open: boolean) => void;
  onRefresh: () => void;
};

/** Deletes the block as the dialog opened or last restarted it: one that changed since is refused. */
export function deleteEntryDetailsBlock(
  { runAction, showBanner, onOpenChange, onRefresh }: EntryDetailsCommandContext,
  { entryOrganizationId, entryUserId }: EntryDetailsSnapshot,
  { readOpenedEntries }: Pick<EntryDetailsDraft, 'readOpenedEntries'>,
): Promise<string | null> {
  return runAction('delete', async (): Promise<string | null> => {
    if (!entryOrganizationId || !entryUserId) return formatActionError('invalid_input');
    try {
      const result = await deleteEntry({
        organizationId: entryOrganizationId,
        userId: entryUserId,
        // The calendar closes a block nobody clocked out of with an end of its own, which is no recorded entry.
        entries: seenEntries(readOpenedEntries().filter(({ id }) => isUuid(id))),
      });
      if (!result.success) return describeBatchRefusal(result.error, formatActionError(result));
      onOpenChange(false);
      showBanner({ variant: 'success', message: 'Arbeitsblock wurde gelöscht.' });
      onRefresh();
      return null;
    } catch {
      return 'Der Arbeitsblock konnte nicht gelöscht werden. Bitte versuche es erneut.';
    }
  });
}

export function reviewEntryDetailsEntries(
  { runAction, showBanner, setError, onOpenChange, onRefresh }: EntryDetailsCommandContext,
  pendingEntries: TimeEntry[],
  decision: 'approved' | 'rejected',
): void {
  setError(null);
  const isApproval = decision === 'approved';
  void runAction(isApproval ? 'approve' : 'reject', async () => {
    try {
      const result = await reviewEntries(seenEntries(pendingEntries), decision);
      if (!result.success) {
        const refusal = describeBatchRefusal(result.error, formatActionError(result.error));
        if (result.error !== 'stale_version') {
          setError(refusal);
          return;
        }
        // The dialog keeps the block it opened with, so a retry in it would be refused for good. The
        // calendar shows the current times, and the block opens again with them.
        onOpenChange(false);
        showBanner({ variant: 'error', message: refusal });
        onRefresh();
        return;
      }

      showBanner({
        variant: 'success',
        message: isApproval ? 'Eintrag wurde genehmigt.' : 'Eintrag wurde abgelehnt.',
      });
      onRefresh();
    } catch {
      setError(
        isApproval
          ? 'Die Genehmigung konnte nicht gespeichert werden. Bitte versuche es erneut.'
          : 'Die Ablehnung konnte nicht gespeichert werden. Bitte versuche es erneut.',
      );
    }
  });
}
