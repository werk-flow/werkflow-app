'use client';

import { useState } from 'react';
import { PlanningEntryForm } from '@/components/kalender/planning-entry-form';
import { useClientRead } from '@/hooks/use-client-read';
import { readInBackground } from '@/lib/data/background-read-client';
import { calendarRefusalMessage } from '@/lib/calendar/messages';
import { splitEntries } from '@/lib/jobs/unified-list';
import { SectionError } from '@/components/ui/section-error';
import { DialogLoadingShell } from '@/components/shared/dialog-loading-shell';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export function KiPlanningDialog({
  open,
  onOpenChange,
  jobId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  jobId: string;
  onSaved: (jobId: string | null) => void;
}) {
  const [pending, setPending] = useState(false);
  // A saved answer can outlive the job. The planning picker retains even a closed selection.
  const current = useClientRead({
    read: async (signal) => {
      const result = await readInBackground('job-details', { jobId }, signal);
      if (!result.success) return result;
      const { active } = splitEntries([{ type: 'standalone-job', job: result.job }]);
      return active.length
        ? { success: true as const, planned: Boolean(result.job.plannedDate) }
        : { success: false as const, error: 'work_transition_not_allowed' };
    },
    deps: [jobId],
    failureMessage: (code) => calendarRefusalMessage(code) ?? 'Der Auftrag konnte nicht geladen werden.',
  });
  if (!current.data && !current.failure)
    return <DialogLoadingShell open={open} onOpenChange={onOpenChange} />;
  return (
    <Dialog open={open} onOpenChange={onOpenChange} pending={pending}>
      <DialogContent size="2xl">
        <DialogHeader>
          <DialogTitle>Termin planen</DialogTitle>
          {current.data?.planned && (
            <DialogDescription>
              Dieser Auftrag hat schon einen Termin. Du kannst einen weiteren planen.
            </DialogDescription>
          )}
        </DialogHeader>
        {current.failure ? (
          <DialogBody>
            <SectionError failure={current.failure} />
          </DialogBody>
        ) : (
          <PlanningEntryForm defaultJobId={jobId} onPendingChange={setPending} onSuccess={onSaved} />
        )}
      </DialogContent>
    </Dialog>
  );
}
