import { useEffect, useState } from 'react';
import { StaleRegion } from '@/components/shared/stale-region';
import { PendingApprovalsHeader } from '@/components/zeiterfassung/pending-approvals-header';
import {
  PendingApprovalsSkeleton,
  SubmissionNotes,
} from '@/components/zeiterfassung/pending-approvals-layout';
import { readInBackground } from '@/lib/data/background-read-client';
import type { PendingSession } from '@/lib/time-tracking/types';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

declare global {
  interface Window {
    /** The submissions the heading counts, apart from the few the fixture holds. */
    submissionCount?: number;
  }
}

/** The time submissions down to their explanation. A long queue's heading needs its count, not its rows. */
function CountedSubmissions() {
  const [sessions, setSessions] = useState<PendingSession[] | null>(null);
  const read = async () => {
    const result = await readInBackground('pending-sessions', { organizationId: 'contract-organization' });
    if (result.success) setSessions(result.sessions);
  };
  useEffect(() => {
    window.holdApprovalDownloads?.push(() => void read());
  }, []);
  return (
    <div data-testid="pending-approvals-panel" data-loaded={sessions !== null}>
      {!sessions ? (
        <PendingApprovalsSkeleton />
      ) : (
        <StaleRegion stale={false} onRetry={read} className="space-y-3">
          <PendingApprovalsHeader
            itemCount={window.submissionCount ?? sessions.length}
            sessions={sessions}
            approveAllSessions={() => Promise.resolve(null)}
            onRefresh={read}
          />
          <SubmissionNotes />
        </StaleRegion>
      )}
    </div>
  );
}

mountFixture(
  <ContractPage>
    <CountedSubmissions />
  </ContractPage>,
);
