'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { MoreHorizontal, XCircle, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useBanner } from '@/components/ui/banner';
import { describeFailure } from '@werkflow/copy/action-messages';
import { cancelInvite } from '@/lib/invites/cancel-action';
import { deleteInvite } from '@/lib/invites/delete-action';
import { InviteCancelConfirmDialog, InviteDeleteConfirmDialog } from './invite-actions-menu-dialogs';
import { MANAGE_INVITE_MESSAGES } from './invite-messages';

interface InviteActionsMenuProps {
  inviteId: string;
  inviteEmail: string;
  /** The status the row shows: a pending invitation past its date is `expired`. */
  status: 'pending' | 'accepted' | 'expired' | 'cancelled';
  /**
   * Row-scoped busy state owned by the table (`useBusyIds`): the spinner
   * sits on this row and the other rows stay usable.
   */
  busy: {
    isBusy: boolean;
    run: <Result>(task: () => Promise<Result>) => Promise<Result>;
  };
  /** Resolves when refreshed props land, so the row stays marked until then. */
  waitForChange: () => Promise<void>;
}

export function InviteActionsMenu({
  inviteId,
  inviteEmail,
  status,
  busy,
  waitForChange,
}: InviteActionsMenuProps) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const [showCancelDialog, setShowCancelDialog] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isLoading = busy.isBusy;

  const isPending = status === 'pending';

  const handleCancel = async () => {
    setError(null);
    const result = await busy.run(() => cancelInvite(inviteId));

    if (result.success) {
      setShowCancelDialog(false);
      showBanner({
        variant: 'success',
        message: 'Die Einladung wurde storniert.',
      });
      router.refresh();
      void busy.run(waitForChange);
    } else {
      setError(
        describeFailure(result.error, MANAGE_INVITE_MESSAGES, 'Die Einladung konnte nicht storniert werden.'),
      );
    }
  };

  const handleDelete = async () => {
    setError(null);
    const result = await busy.run(() => deleteInvite(inviteId));

    if (result.success) {
      setShowDeleteDialog(false);
      showBanner({
        variant: 'success',
        message: 'Die Einladung wurde gelöscht.',
      });
      router.refresh();
      void busy.run(waitForChange);
    } else {
      setError(
        describeFailure(result.error, MANAGE_INVITE_MESSAGES, 'Die Einladung konnte nicht gelöscht werden.'),
      );
    }
  };

  return (
    <>
      <InviteActionsDropdown
        isLoading={isLoading}
        isPending={isPending}
        onCancel={() => setShowCancelDialog(true)}
        onDelete={() => setShowDeleteDialog(true)}
      />

      <InviteConfirmDialogs
        inviteEmail={inviteEmail}
        error={error}
        setError={setError}
        isLoading={isLoading}
        showCancelDialog={showCancelDialog}
        setShowCancelDialog={setShowCancelDialog}
        showDeleteDialog={showDeleteDialog}
        setShowDeleteDialog={setShowDeleteDialog}
        onCancel={handleCancel}
        onDelete={handleDelete}
      />
    </>
  );
}

type InviteActionsDropdownProps = {
  isLoading: boolean;
  /** A pending invitation can only be cancelled, every other one only deleted. */
  isPending: boolean;
  onCancel: () => void;
  onDelete: () => void;
};

function InviteActionsDropdown({ isLoading, isPending, onCancel, onDelete }: InviteActionsDropdownProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button pending={isLoading} variant="ghost" size="icon" label="Aktionen öffnen" disabled={isLoading}>
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {isPending ? (
          <DropdownMenuItem onClick={onCancel} className="text-destructive focus:text-destructive">
            <XCircle className="size-4 text-destructive" />
            Stornieren
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem variant="destructive" onClick={onDelete}>
            <Trash2 className="size-4" />
            Löschen
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type InviteConfirmDialogsProps = {
  inviteEmail: string;
  error: string | null;
  setError: (error: string | null) => void;
  isLoading: boolean;
  showCancelDialog: boolean;
  setShowCancelDialog: (open: boolean) => void;
  showDeleteDialog: boolean;
  setShowDeleteDialog: (open: boolean) => void;
  onCancel: () => Promise<void>;
  onDelete: () => Promise<void>;
};

function InviteConfirmDialogs({
  inviteEmail,
  error,
  setError,
  isLoading,
  showCancelDialog,
  setShowCancelDialog,
  showDeleteDialog,
  setShowDeleteDialog,
  onCancel,
  onDelete,
}: InviteConfirmDialogsProps) {
  return (
    <>
      {/* Cancel Confirmation Dialog */}
      <InviteCancelConfirmDialog
        open={showCancelDialog}
        onOpenChange={(open) => {
          setShowCancelDialog(open);
          if (!open) setError(null);
        }}
        inviteEmail={inviteEmail}
        error={error}
        isLoading={isLoading}
        onConfirm={onCancel}
      />

      {/* Delete Confirmation Dialog */}
      <InviteDeleteConfirmDialog
        open={showDeleteDialog}
        onOpenChange={(open) => {
          setShowDeleteDialog(open);
          if (!open) setError(null);
        }}
        inviteEmail={inviteEmail}
        error={error}
        isLoading={isLoading}
        onConfirm={onDelete}
      />
    </>
  );
}
