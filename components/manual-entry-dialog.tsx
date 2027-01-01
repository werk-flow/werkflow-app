'use client';

import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useManualEntryCopy } from '@/components/manual-entry-copy';
import { ManualEntryFormContent } from '@/components/manual-entry-form-content';
import type { ManualEntrySuccess } from '@/components/use-manual-entry-form-submit';
import type { KeptClockEvent } from '@/lib/time-corrections/timeline';

interface ManualEntryDialogProps {
  onSuccess?: ManualEntrySuccess | undefined;
  preselectedUserId?: string | undefined;
  preselectedDate?: Date | undefined;
  preselectedClockInTime?: string | undefined;
  preselectedClockOutTime?: string | undefined;
  lockEntryMode?: boolean | undefined;
  /** The session the person's phone kept without signal: the form starts from all of it. */
  keptEvents?: readonly KeptClockEvent[] | undefined;
  controlledOpen: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ManualEntryDialog({
  onSuccess,
  preselectedUserId,
  preselectedDate,
  preselectedClockInTime,
  preselectedClockOutTime,
  lockEntryMode,
  keptEvents,
  controlledOpen,
  onOpenChange,
}: ManualEntryDialogProps) {
  const { title, description } = useManualEntryCopy();
  const [isSaving, setIsSaving] = useState(false);

  return (
    <Dialog open={controlledOpen} onOpenChange={onOpenChange} pending={isSaving}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <ManualEntryFormContent
          preselectedUserId={preselectedUserId}
          preselectedDate={preselectedDate}
          preselectedClockInTime={preselectedClockInTime}
          preselectedClockOutTime={preselectedClockOutTime}
          lockEntryMode={lockEntryMode}
          keptEvents={keptEvents}
          onPendingChange={setIsSaving}
          onSuccess={async (entries, filed) => {
            await onSuccess?.(entries, filed);
            // Close-then-banner: the form shows the success banner.
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
