'use client';

import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useClockState } from '@/components/clock-state-context';
import { useManualEntryCopy } from '@/components/manual-entry-copy';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { Button } from '@/components/ui/button';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { MANUAL_ENTRY_CREATED_EVENT, queueManualEntryBridge } from '@/lib/time-tracking/manual-entry-bridge';

type OverviewEntryDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: (entries: TimeEntry[]) => Promise<void>;
};

// The form downloads on the button's intent. Imported directly, it came along with every page that
// prepares the link to /zeiterfassung, such as the task list (`lab.admin.tasks-open`).
const lazyManualEntryDialog = lazyDialog<OverviewEntryDialogProps>(() =>
  import('@/components/manual-entry-dialog').then(({ ManualEntryDialog }) => {
    function OverviewEntryDialog({ open, ...props }: OverviewEntryDialogProps) {
      return <ManualEntryDialog controlledOpen={open} {...props} />;
    }
    return OverviewEntryDialog;
  }),
);

/** The overview's toolbar action: opens the manual entry dialog („Zeit nachtragen“ for an employee). */
export function ManualEntryButton({ currentUserId }: { currentUserId: string }) {
  const onSuccess = useManualEntryCreated(currentUserId);
  const { title } = useManualEntryCopy();
  const [open, setOpen] = useState(false);
  const waiting = lazyManualEntryDialog.useWaiting(open);

  return (
    <>
      <Button
        variant="outline"
        size="default"
        className="gap-2"
        aria-haspopup="dialog"
        aria-expanded={open}
        onPointerEnter={lazyManualEntryDialog.preload}
        onPointerDown={lazyManualEntryDialog.preload}
        onFocus={lazyManualEntryDialog.preload}
        onClick={() => setOpen(true)}
        pending={waiting}
      >
        <Plus className="size-4" />
        <span>{title}</span>
      </Button>
      <lazyManualEntryDialog.Dialog open={open} onOpenChange={setOpen} onSuccess={onSuccess} />
    </>
  );
}

/** After a save: hands the new entries to the calendar and refreshes the live clock. */
function useManualEntryCreated(currentUserId: string): (entries: TimeEntry[]) => Promise<void> {
  const { refresh } = useClockState();
  return async (entries) => {
    if (typeof window !== 'undefined') {
      queueManualEntryBridge(currentUserId, entries);
      window.dispatchEvent(
        new CustomEvent(MANUAL_ENTRY_CREATED_EVENT, {
          detail: { entries },
        }),
      );
    }
    // addManualEntry revalidates, so its response already renders the route.
    await refresh();
  };
}
