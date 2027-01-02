import type { ReactElement } from 'react';
import { redirect } from 'next/navigation';

import { RecordPageFrame } from '@/components/shared/record-page-frame';
import type { ActionFailure } from '@/lib/action-result';
import { jobDetailHref, projectDetailHref } from '@/lib/jobs/routes';
import { contactTelHref } from '@/lib/clients/contact-phone';
import { billingReviewHref } from '@/lib/orders/billing-types';
import type { WorkHandoverWorkspace } from '@/lib/work-handover/types';
import { HANDOVER_BACK, HANDOVER_FALLBACK } from './work-handover-frame';
import { workHandoverGatesOf } from './work-handover-gates';
import { WorkHandoverNextStep } from './work-handover-next-step';
import { WorkHandoverRead } from './work-handover-read';
import { WorkHandoverArea, workHandoverFacts, WorkHandoverWorkLink } from './work-handover-record';
import { WorkHandoverSection } from './work-handover-review';

// The handover is not there for this caller: a bad route value, a missing target,
// no handover review responsibility, or no session or organization.
const HANDOVER_ABSENT_CODES: ReadonlySet<string> = new Set([
  'invalid_input',
  'work_handover_target_not_found',
  'work_handover_not_authorized',
  'not_authenticated',
  'no_active_org',
]);

/** A handover route: the workspace, the job list for a missing handover, or the failed read with retry. */
export function WorkHandoverPage({
  result,
}: {
  result: { success: true; workspace: WorkHandoverWorkspace } | ActionFailure;
}): ReactElement {
  if (!result.success) {
    if (HANDOVER_ABSENT_CODES.has(result.error)) redirect('/auftraege');
    const failure = (
      <RecordPageFrame
        variant="standard"
        back={HANDOVER_BACK}
        fallback={HANDOVER_FALLBACK}
        state={{ kind: 'failed', message: 'Die Übergabe konnte nicht geladen werden' }}
      />
    );
    return <WorkHandoverRead review={null} failure={failure} />;
  }
  const { workspace } = result;
  const { targetType, targetId, targetSnapshot } = workspace;
  // Build links on the server so prefetching the review skips the route helpers and billing schemas.
  const workHref =
    targetType === 'job'
      ? jobDetailHref({ id: targetId, jobNumber: targetSnapshot.number })
      : projectDetailHref({ id: targetId, projectNumber: targetSnapshot.number });
  const callHref = contactTelHref(targetSnapshot.contactPhone ?? '');
  const review = (
    <WorkHandoverArea>
      <WorkHandoverSection
        initialWorkspace={workspace}
        gates={workHandoverGatesOf(workspace.gateSnapshot)}
        callHref={callHref}
        billingHref={billingReviewHref(workspace)}
        facts={workHandoverFacts(workspace, callHref)}
        workLink={<WorkHandoverWorkLink targetType={targetType} href={workHref} />}
        nextStep={<WorkHandoverNextStep targetType={targetType} href={workHref} />}
      />
    </WorkHandoverArea>
  );
  return <WorkHandoverRead review={review} />;
}
