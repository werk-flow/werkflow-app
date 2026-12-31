'use client';

import { useEffectEvent, useLayoutEffect, useState } from 'react';
import { useBusyIds } from '@/hooks/use-busy-id';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { useBanner } from '@/components/ui/banner';
import { useClosedTimePeriods } from '@/components/zeiterfassung/use-closed-time-periods';
import { useTimeApprovalHolder } from '@/components/zeiterfassung/use-time-approval-holder';
import { ErrorText } from '@/components/ui/error-text';
import type { WorkSession } from '@/lib/time-tracking/types';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import type { OrgRole } from '@/lib/roles';
import {
  deleteEntryDetailsBlock,
  reviewEntryDetailsEntries,
  type EntryDetailsActionId,
  type EntryDetailsCommandContext,
} from './entry-details-commands';
import { EntryDetailsFacts, EntryDetailsFields } from './entry-details-content';
import { EntryDetailsManageActions } from './entry-details-footer-actions';
import { getEntryDetailsDescription } from './entry-details-labels';
import { getEntryDetailsPermissions } from './entry-details-permissions';
import { saveEntryDetailsEdit } from './entry-details-save';
import { useEntryDetailsDisplayedBreaks } from './use-entry-details-displayed-breaks';
import { useEntryDetailsDraft } from './use-entry-details-draft';
import { useEntryDetailsFocus } from './use-entry-details-focus';
import { useEntryDetailsResolvedJob } from './use-entry-details-resolved-job';
import { useEntryDetailsSession } from './use-entry-details-session';

interface EntryDetailsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  session: WorkSession;
  currentUserRole: OrgRole;
  currentUserId?: string | undefined;
  onRefresh: () => void;
  reviewOnCard?: boolean;
  startInEditMode?: boolean | undefined;
  onEditingChange?: (editing: boolean) => void;
  jobName?: string | null | undefined;
  entryUserRole?: OrgRole | undefined;
}

/** The dialog's reads, permissions and draft, and the commands its buttons run. */
function useEntryDetailsDialog({
  open,
  onOpenChange,
  session,
  currentUserRole,
  currentUserId,
  onRefresh,
  reviewOnCard,
  startInEditMode = false,
  jobName,
  entryUserRole,
}: EntryDetailsDialogProps) {
  // One flow per action id so the clicked button carries the spinner while
  // the other footer buttons only lock (feedback canon: edit from a dialog).
  const { run: runAction, isBusy, anyBusy: isPending } = useBusyIds<EntryDetailsActionId>();
  const { showBanner } = useBanner();
  const snapshot = useEntryDetailsSession(session);
  const { resolvedJob, jobDetailUrl } = useEntryDetailsResolvedJob({ open, session, jobName });
  const closedPeriods = useClosedTimePeriods(snapshot.entryOrganizationId, open);
  const approvalHolder = useTimeApprovalHolder(snapshot.entryOrganizationId, open && !reviewOnCard);
  const { canEdit, editsByCorrectionOnly, canApprove, pendingEntries, hasPendingEntry, inClosedPeriod } =
    getEntryDetailsPermissions({
      snapshot,
      currentUserRole,
      currentUserId,
      entryUserRole,
      closedPeriods,
      approvalHolder,
    });
  const draft = useEntryDetailsDraft({ open, startInEditMode: startInEditMode && canEdit, snapshot });
  const breaks = useEntryDetailsDisplayedBreaks(snapshot, draft);
  useEntryDetailsFocus(draft);

  const commandContext: EntryDetailsCommandContext = {
    runAction,
    showBanner,
    setError: draft.setError,
    onOpenChange,
    onRefresh,
  };
  const handleSaveEdit = () =>
    saveEntryDetailsEdit({
      context: commandContext,
      snapshot,
      draft,
      displayedBreaks: breaks.displayedBreaks,
      closedPeriods,
    });
  const handleDelete = () => deleteEntryDetailsBlock(commandContext, snapshot, draft);
  const handleReview = (decision: 'approved' | 'rejected') =>
    reviewEntryDetailsEntries(commandContext, pendingEntries, decision);

  return {
    isBusy,
    isPending,
    snapshot,
    canEdit,
    canApprove: !reviewOnCard && canApprove,
    hasPendingEntry,
    draft,
    handleSaveEdit,
    handleDelete,
    handleReview,
    contentProps: {
      snapshot,
      draft,
      breaks,
      resolvedJob,
      jobDetailUrl,
      canEdit,
      editsByCorrectionOnly,
      inClosedPeriod,
      isPending,
      // Only the office opens a person's page.
      employeeDetailUrl:
        snapshot.entryUserId && canDoOfficeWork(currentUserRole)
          ? `/mitarbeiter/${snapshot.entryUserId}`
          : null,
      onNavigate: () => onOpenChange(false),
    },
  };
}

/** A refresh can split the selected block or leave no selection at all. Only an edit keeps its target. */
function EntryDetailsHost(
  props: Omit<EntryDetailsDialogProps, 'session'> & { session: WorkSession | undefined },
) {
  const [edit, setEdit] = useState<Pick<EntryDetailsDialogProps, 'session' | 'jobName'>>();
  const { session, jobName } = edit ?? props;
  if (!session) return null;
  return (
    <EntryDetailsDialog
      {...props}
      session={session}
      jobName={jobName}
      onEditingChange={(editing) => {
        setEdit(editing ? { session, jobName } : undefined);
        props.onEditingChange?.(editing);
      }}
    />
  );
}

export { EntryDetailsHost as EntryDetailsDialog };

function EntryDetailsDialog(props: EntryDetailsDialogProps) {
  const { open, onOpenChange, session } = props;
  const details = useEntryDetailsDialog(props);
  const { isBusy, isPending, snapshot, canEdit, canApprove, draft } = details;
  const { isEditing, error } = draft;
  const reportEditing = useEffectEvent((editing: boolean) => props.onEditingChange?.(editing));
  useLayoutEffect(() => {
    reportEditing(open && isEditing);
  }, [open, isEditing]);

  const content = { session, ...details.contentProps };
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title="Eintrag Details"
      description={getEntryDetailsDescription(
        session,
        snapshot.isOrphan,
        details.contentProps.breaks.totalWorkMinutes,
      )}
      showDescriptionOnPhone
      state={
        isEditing
          ? {
              kind: 'form',
              // „Abbrechen“ leads back to the facts, so it stays on the phone too: the X closes the dialog.
              cancel: false,
              secondaryAction: { label: 'Abbrechen', onClick: draft.handleCancelEdit, variant: 'ghost' },
              form: {
                kind: 'ready',
                sections: [{ fields: <EntryDetailsFields {...content} /> }],
                onSubmit: details.handleSaveEdit,
                submit: { label: 'Speichern', pending: isPending },
                error,
              },
            }
          : {
              kind: 'ready',
              content: (
                <>
                  <EntryDetailsFacts {...content} />
                  <ErrorText className="mt-4">{error}</ErrorText>
                </>
              ),
              footer:
                canEdit || canApprove
                  ? {
                      pending: isPending,
                      buttons: (
                        <EntryDetailsManageActions
                          isPending={isPending}
                          isBusy={isBusy}
                          canEdit={canEdit}
                          canApprove={canApprove}
                          hasPendingEntry={details.hasPendingEntry}
                          onStartEdit={draft.handleStartEdit}
                          onReview={details.handleReview}
                          onDelete={details.handleDelete}
                        />
                      ),
                    }
                  : undefined,
            }
      }
    />
  );
}
