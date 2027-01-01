'use client';

import { useState } from 'react';
import { Check } from 'lucide-react';
import { APPROVE_ALL, SubmissionHeading } from './pending-approvals-layout';
import { Button, buttonVariants } from '@/components/ui/button';
import { RefreshButton } from '@/components/ui/refresh-button';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import {
  seenEntries,
  submittedEntries,
  type PendingSession,
  type SeenEntry,
} from '@/lib/time-tracking/types';
import { cn } from '@/lib/utils';

/** The sessions the person confirmed for „Alle genehmigen“, as they saw them when the dialog opened. */
export type ConfirmedSessions = { count: number; entries: SeenEntry[] };

type PendingApprovalsHeaderProps = {
  itemCount: number | null;
  sessions: readonly PendingSession[];
  /** Approves exactly the confirmed entries; answers the refusal the confirmation shows, or null when it closes. */
  approveAllSessions: (confirmed: ConfirmedSessions) => Promise<string | null>;
  onRefresh: () => Promise<void>;
};

export function PendingApprovalsHeader({
  itemCount,
  sessions,
  approveAllSessions,
  onRefresh,
}: PendingApprovalsHeaderProps) {
  // What the person confirms, taken when the dialog opens. A retry after a refusal sends the same
  // entries even when the list read again meanwhile: it never approves a session nobody confirmed.
  const [confirmed, setConfirmed] = useState<ConfirmedSessions | null>(null);
  return (
    <>
      {itemCount !== 0 && (
        <SubmissionHeading count={itemCount}>
          {sessions.length > 1 ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                setConfirmed({
                  count: sessions.length,
                  entries: seenEntries(sessions.flatMap(submittedEntries)),
                })
              }
            >
              <Check aria-hidden /> {APPROVE_ALL}
            </Button>
          ) : (
            // Keep the loading row's wrap point without mounting a bulk action.
            <span
              aria-hidden
              className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'invisible px-2.5 md:hidden')}
            >
              <span className="size-4" />
              {APPROVE_ALL}
            </span>
          )}
          <RefreshButton onRefresh={onRefresh} label="Anträge aktualisieren" />
        </SubmissionHeading>
      )}
      {/* Even the last session can leave while the original confirmation is open. */}
      {confirmed && (
        <ConfirmActionDialog
          open
          onOpenChange={(open) => !open && setConfirmed(null)}
          title="Alle Zeiteinträge genehmigen?"
          description={`${confirmed.count} ausstehende Zeiteinträge werden genehmigt. Änderungsanträge bleiben unberührt.`}
          confirmLabel="Genehmigen"
          onConfirm={() => approveAllSessions(confirmed)}
        />
      )}
    </>
  );
}
