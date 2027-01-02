'use client';

import type { ReactElement } from 'react';

import { useOrganization } from '@/components/organization/organization-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { contactActions } from '@/components/shared/contact-actions';
import type { RecordGroups } from '@/components/shared/record-groups';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { StatusPill } from '@/components/ui/badge';
import { InlinePending } from '@/components/ui/inline-pending';
import { WORK_HANDOVER_STATE_LABELS, type WorkHandoverWorkspace } from '@/lib/work-handover/types';
import { useWorkHandoverReview } from './use-work-handover-review';
import { createWorkHandoverActions } from './work-handover-actions';
import type { WorkHandoverGates } from './work-handover-gates';
import { HANDOVER_BACK, HANDOVER_FALLBACK } from './work-handover-frame';
import { releaseReviewHints, releaseReviewSections } from './work-handover-release-review';
import { releaseHistory, reopenSections } from './work-handover-released';
import { WorkHandoverSourceSelection, WorkHandoverStaleSources } from './work-handover-source-selection';
import { workHandoverStep } from './work-handover-step';

/**
 * The office's handover review as one record page. It lives apart from the
 * summary and status cards in work-handover-section.tsx, which the job and
 * project pages import, so those pages do not download the review.
 */
export function WorkHandoverSection({
  initialWorkspace,
  gates,
  callHref,
  billingHref,
  facts,
  workLink,
  nextStep,
}: {
  initialWorkspace: WorkHandoverWorkspace;
  gates: WorkHandoverGates;
  /** The finished call link of the contact, or null without a number to dial. */
  callHref: string | null;
  billingHref: string;
  /** `workHandoverFacts` and `WorkHandoverWorkLink`, rendered by the server page. */
  facts: NonNullable<RecordGroups['facts']>;
  workLink: ReactElement;
  /** `WorkHandoverNextStep`, shown while nothing can be handed over. */
  nextStep: ReactElement;
}): ReactElement {
  const { activeOrg } = useOrganization();
  const canReviewBilling = activeOrg !== null && canDoOfficeWork(activeOrg.role);
  const review = useWorkHandoverReview(initialWorkspace, gates);
  const actions = createWorkHandoverActions(initialWorkspace, review);
  const { packageState, staleSourceCount, targetSnapshot } = initialWorkspace;
  const { canEdit } = review;
  const hints = canEdit ? releaseReviewHints(review) : [];

  return (
    <RecordPageFrame
      variant="standard"
      back={HANDOVER_BACK}
      number={targetSnapshot.number || HANDOVER_FALLBACK}
      // Without anything to hand over, the empty selection offers the same link as its next step.
      tools={canEdit && initialWorkspace.availableSources.length === 0 ? null : workLink}
      state={{
        kind: 'ready',
        title: targetSnapshot.title,
        badges: (
          <>
            <StatusPill domain="handover" state={packageState}>
              {WORK_HANDOVER_STATE_LABELS[packageState]}
            </StatusPill>
            <InlinePending active={review.isRefreshing} label="Übergabestand wird aktualisiert" />
          </>
        ),
        customer: targetSnapshot.customerName,
        address: targetSnapshot.siteAddress,
        quick: contactActions({
          person: targetSnapshot.contactName ?? targetSnapshot.title,
          callHref,
          address: targetSnapshot.siteAddress,
        }),
        next: workHandoverStep(initialWorkspace, review, actions, canReviewBilling ? billingHref : null),
        main: [
          ...(staleSourceCount > 0
            ? [{ id: 'veraltet', region: <WorkHandoverStaleSources count={staleSourceCount} /> }]
            : []),
          ...(canEdit
            ? releaseReviewSections(
                { review, actions },
                <WorkHandoverSourceSelection
                  initialWorkspace={initialWorkspace}
                  nextStep={nextStep}
                  review={review}
                  actions={actions}
                />,
              )
            : []),
          ...reopenSections(initialWorkspace, review, actions),
          ...releaseHistory(initialWorkspace),
        ],
        ...(hints.length > 0 && { side: { afterMain: hints } }),
        facts,
      }}
    />
  );
}
