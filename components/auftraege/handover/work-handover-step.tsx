'use client';

import { Download } from 'lucide-react';

import type { RecordStep } from '@/components/shared/record-groups';
import { WORK_HANDOVER_READINESS_LABELS, type WorkHandoverWorkspace } from '@/lib/work-handover/types';
import type { WorkHandoverReview } from './use-work-handover-review';
import type { WorkHandoverActions } from './work-handover-actions';
import { FeedbackText } from './work-handover-feedback';
import { RELEASE_STEP } from './work-handover-frame';

/** What the page is for in the package's present state: release it, open its document, or wait for the site. */
export function workHandoverStep(
  workspace: WorkHandoverWorkspace,
  review: WorkHandoverReview,
  actions: WorkHandoverActions,
): RecordStep {
  const { activeClocks, preview, packageVersion, canEdit, canPreview, isBusy, anyBusy, feedbackFor } = review;
  const reopened = feedbackFor('withdraw', 'correction');
  // Release, withdrawal and correction change the package state, and the route refresh that follows
  // unmounts the block they were started from. The step stays, so it confirms them. A refused
  // withdrawal or correction answers at its own button, far below.
  const feedback = (
    <FeedbackText
      feedback={
        feedbackFor('preview', 'release', 'document') ?? (reopened?.tone === 'success' ? reopened : null)
      }
    />
  );
  if (canEdit)
    return {
      title: RELEASE_STEP.title,
      detail: RELEASE_STEP.detail,
      action: {
        ...RELEASE_STEP.release,
        id: 'freigeben',
        onClick: actions.release,
        pending: isBusy('release'),
        disabled: anyBusy || !preview || preview.packageVersion !== packageVersion || activeClocks > 0,
      },
      secondary: [
        {
          ...RELEASE_STEP.preview,
          id: 'vorschau',
          onClick: actions.createPreview,
          pending: isBusy('preview'),
          disabled: anyBusy || !canPreview || activeClocks > 0,
        },
      ],
      feedback,
    };
  if (workspace.packageState !== 'released')
    return {
      title: RELEASE_STEP.title,
      detail: 'Die Ausführung muss abgeschlossen sein, bevor das Büro die Übergabe prüfen kann.',
      feedback,
    };
  const { currentReleaseDocumentId, currentReleaseNumber, commercialReadiness } = workspace;
  return {
    title: currentReleaseNumber ? `Freigabe ${currentReleaseNumber}` : 'Freigegeben',
    detail: commercialReadiness && WORK_HANDOVER_READINESS_LABELS[commercialReadiness],
    ...(currentReleaseDocumentId && {
      action: {
        label: 'Dokument herunterladen',
        icon: Download,
        id: 'dokument',
        outline: true,
        onClick: () => actions.downloadReleaseDocument(currentReleaseDocumentId),
        pending: isBusy('document'),
        disabled: anyBusy,
      },
    }),
    feedback,
  };
}
