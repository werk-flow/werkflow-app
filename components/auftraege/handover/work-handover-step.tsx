'use client';

import { Download } from 'lucide-react';

import type { RecordStep } from '@/components/shared/record-groups';
import { WORK_HANDOVER_READINESS_LABELS, type WorkHandoverWorkspace } from '@/lib/work-handover/types';
import type { WorkHandoverReview } from './use-work-handover-review';
import type { WorkHandoverActions } from './work-handover-actions';
import { FeedbackText, type HandoverFeedback } from './work-handover-feedback';
import { RELEASE_STEP } from './work-handover-frame';
import { offeredReopen } from './work-handover-released';

/**
 * The answer the step gives. Release, withdrawal and correction change the package state, and the route
 * refresh that follows unmounts the block they were started from, so the step confirms them. A refused
 * draft, withdrawal or correction answers at its own button, until someone else's change removes that
 * button: then the step says why nothing happened. A finished preview asks for the release, so it is said
 * only while the package can be released.
 */
function stepFeedback(
  workspace: WorkHandoverWorkspace,
  { canEdit, feedbackFor }: WorkHandoverReview,
): HandoverFeedback | null {
  const draft = feedbackFor('draft');
  if (draft) return draft.tone === 'error' && !canEdit ? draft : null;
  const reopened = feedbackFor('withdraw', 'correction');
  if (reopened?.tone === 'error' && reopened.operation === offeredReopen(workspace)) return null;
  const previewed = feedbackFor('preview');
  if (previewed?.tone === 'success' && !canEdit) return null;
  return reopened ?? previewed ?? feedbackFor('release', 'document');
}

/** What the page is for in the package's present state: release it, open its document, or wait for the site. */
export function workHandoverStep(
  workspace: WorkHandoverWorkspace,
  review: WorkHandoverReview,
  actions: WorkHandoverActions,
): RecordStep {
  const { activeClocks, preview, packageVersion, canEdit, canPreview, isBusy, anyBusy } = review;
  const feedback = <FeedbackText feedback={stepFeedback(workspace, review)} />;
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
