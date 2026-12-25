'use client';

import type { ReactElement } from 'react';
import { ExternalLink, Navigation, Phone } from 'lucide-react';

import { RecordPage } from '@/components/shared/record-page';
import { StatusPill } from '@/components/ui/badge';
import { InlinePending } from '@/components/ui/inline-pending';
import { WORK_HANDOVER_STATE_LABELS, type WorkHandoverWorkspace } from '@/lib/work-handover/types';
import { useWorkHandoverReview } from './use-work-handover-review';
import { createWorkHandoverActions } from './work-handover-actions';
import type { WorkHandoverFacts } from './work-handover-facts';
import type { WorkHandoverGates } from './work-handover-gates';
import { handoverNextStep } from './work-handover-next';
import { gateSection, hintSection, noteSection, overrideSection } from './work-handover-release-review';
import { releaseHistorySection, reopenSection } from './work-handover-released';
import { sourceSection } from './work-handover-source-selection';

/**
 * The office's handover review of a job or project. It lives apart from the
 * summary and status cards in work-handover-section.tsx, which the job and
 * project pages import, so those pages do not download the review.
 */
export function WorkHandoverReviewContent({
  initialWorkspace,
  gates,
  facts,
  nextStep,
  links,
}: {
  initialWorkspace: WorkHandoverWorkspace;
  gates: WorkHandoverGates;
  facts: WorkHandoverFacts;
  /** `WorkHandoverNextStep`, shown while nothing can be handed over. */
  nextStep: ReactElement;
  /** The job or project page, and the phone's shortcuts to the contact and the site. */
  links: { work: string; call: string | null; route: string | null };
}): ReactElement {
  const review = useWorkHandoverReview(initialWorkspace, gates);
  const actions = createWorkHandoverActions(initialWorkspace, review);
  const { packageState, targetType, targetSnapshot, availableSources, releases } = initialWorkspace;
  const { isRefreshing, canEdit, canCorrect } = review;
  const props = { initialWorkspace, review, actions };
  // Without a content the empty selection already offers the way to the work.
  const offersWork = canEdit && availableSources.length === 0;

  return (
    <RecordPage
      variant="standard"
      back={{ label: 'Aufträge', href: '/auftraege' }}
      number={targetSnapshot.number ? `Übergabe ${targetSnapshot.number}` : 'Übergabe'}
      phoneNumber={targetSnapshot.number ?? undefined}
      state={{
        kind: 'ready',
        title: targetSnapshot.title,
        badges: (
          <>
            <StatusPill domain="handover" state={packageState}>
              {WORK_HANDOVER_STATE_LABELS[packageState]}
            </StatusPill>
            <InlinePending active={isRefreshing} label="Übergabestand wird aktualisiert" />
          </>
        ),
        customer: targetSnapshot.customerName,
        address: targetSnapshot.siteAddress,
        ...(!offersWork && {
          action: {
            id: 'work',
            label: targetType === 'job' ? 'Auftrag öffnen' : 'Projekt öffnen',
            icon: ExternalLink,
            href: links.work,
          },
        }),
        quick: [
          ...(links.call ? [{ id: 'call', label: 'Anrufen', icon: Phone, href: links.call }] : []),
          ...(links.route ? [{ id: 'route', label: 'Route', icon: Navigation, href: links.route }] : []),
        ],
        next: handoverNextStep(props),
        facts,
        main: [
          ...(canEdit
            ? [
                gateSection(review),
                sourceSection({ ...props, nextStep }),
                ...(review.overrideable.length > 0 ? [overrideSection(props)] : []),
                noteSection(props),
              ]
            : []),
          ...(packageState === 'released' ? [reopenSection('withdraw', props)] : []),
          ...(canCorrect ? [reopenSection('correction', props)] : []),
        ],
        // Hidden while empty: a review without a hint has nothing to point out.
        side: {
          afterMain:
            canEdit && review.warnings.length + review.unassessed.length > 0 ? [hintSection(review)] : [],
        },
        history: releases.length > 0 ? [releaseHistorySection(releases)] : [],
      }}
    />
  );
}
