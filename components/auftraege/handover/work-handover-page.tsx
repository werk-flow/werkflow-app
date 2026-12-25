import type { ReactElement } from 'react';
import { redirect } from 'next/navigation';

import { phoneHref } from '@/components/on-call/on-call-labels';
import { RecordPage } from '@/components/shared/record-page';
import type { ActionFailure } from '@/lib/action-result';
import { jobDetailHref, projectDetailHref } from '@/lib/jobs/routes';
import type { WorkHandoverWorkspace } from '@/lib/work-handover/types';
import { workHandoverFacts } from './work-handover-facts';
import { workHandoverGatesOf } from './work-handover-gates';
import { WorkHandoverNextStep } from './work-handover-next-step';
import { WorkHandoverReviewContent } from './work-handover-review';

// The handover is not there for this caller: a bad route value, a missing target,
// no handover review responsibility, or no session or organization.
const HANDOVER_ABSENT_CODES: ReadonlySet<string> = new Set([
  'invalid_input',
  'work_handover_target_not_found',
  'work_handover_not_authorized',
  'not_authenticated',
  'no_active_org',
]);

/** A handover route: the review, the job list for a missing one, or the failed read with the way back and a retry. */
export function WorkHandoverPage({
  result,
}: {
  result: { success: true; workspace: WorkHandoverWorkspace } | ActionFailure;
}): ReactElement {
  if (!result.success) {
    if (HANDOVER_ABSENT_CODES.has(result.error)) redirect('/auftraege');
    return (
      <RecordPage
        variant="standard"
        back={{ label: 'Aufträge', href: '/auftraege' }}
        number="Übergabe"
        state={{ kind: 'failed', message: 'Die Übergabe konnte nicht geladen werden' }}
      />
    );
  }
  const { workspace } = result;
  const { targetType, targetId, targetSnapshot } = workspace;
  // Built here on the server: the review's client graph stays off the shared route helper.
  const workHref =
    targetType === 'job'
      ? jobDetailHref({ id: targetId, jobNumber: targetSnapshot.number })
      : projectDetailHref({ id: targetId, projectNumber: targetSnapshot.number });
  const { contactPhone, siteAddress } = targetSnapshot;
  return (
    <WorkHandoverReviewContent
      initialWorkspace={workspace}
      gates={workHandoverGatesOf(workspace.gateSnapshot)}
      facts={workHandoverFacts(workspace)}
      nextStep={<WorkHandoverNextStep targetType={targetType} href={workHref} />}
      links={{
        work: workHref,
        call: contactPhone && phoneHref(contactPhone),
        route: siteAddress && `geo:0,0?q=${encodeURIComponent(siteAddress)}`,
      }}
    />
  );
}
