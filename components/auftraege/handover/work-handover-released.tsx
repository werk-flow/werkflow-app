'use client';

import type { ReactElement } from 'react';
import { RotateCcw } from 'lucide-react';

import { section, type RecordGroups } from '@/components/shared/record-groups';
import { RecordRow } from '@/components/shared/record-rows';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { formatBerlinTime, formatGermanDate } from '@/lib/utils';
import { WORK_HANDOVER_READINESS_LABELS, type WorkHandoverWorkspace } from '@/lib/work-handover/types';
import type { WorkHandoverReview } from './use-work-handover-review';
import type { WorkHandoverActions } from './work-handover-actions';
import { FeedbackText } from './work-handover-feedback';
import { RELEASE_WITHDRAWN } from './work-handover-frame';

const REOPEN = {
  withdraw: {
    label: 'Grund für die Rücknahme',
    placeholder: 'Was muss in einer neuen Freigabe korrigiert werden?',
    button: 'Übergabe zurücknehmen',
  },
  correction: {
    label: 'Ausführung erneut öffnen',
    placeholder: 'Welche Korrektur ist vor Ort erforderlich?',
    button: 'Zur Korrektur in Ausführung geben',
  },
} as const;

/** The reasoned way back: from the release to a draft, or from a reopened package to the site. */
function WorkHandoverReopen({
  operation,
  review,
  actions,
}: {
  operation: keyof typeof REOPEN;
  review: WorkHandoverReview;
  actions: WorkHandoverActions;
}): ReactElement {
  const { attempted, reopenReason, setReopenReason, isBusy, anyBusy, feedbackFor } = review;
  const { label, placeholder, button } = REOPEN[operation];
  const feedback = feedbackFor(operation);
  return (
    <div className="space-y-4">
      <Field
        label={label}
        htmlFor={`handover-${operation}-reason`}
        required
        error={attempted === operation ? actions.reopenReasonError : undefined}
      >
        <Textarea
          value={reopenReason}
          onChange={(event) => setReopenReason(event.target.value)}
          placeholder={placeholder}
        />
      </Field>
      <Button
        pending={isBusy(operation)}
        size="choice"
        type="button"
        variant="outline"
        onClick={() => actions.reopen(operation)}
        disabled={anyBusy}
      >
        <RotateCcw />
        {button}
      </Button>
      {/* A refusal stays at the click. The success outlives this block, so the next step confirms it. */}
      <FeedbackText feedback={feedback?.tone === 'error' ? feedback : null} />
    </div>
  );
}

/** The way back the package offers now: a release can be withdrawn, a withdrawn one returned to the site. */
export function offeredReopen({
  packageState,
  executionState,
}: WorkHandoverWorkspace): keyof typeof REOPEN | null {
  if (packageState === 'released') return 'withdraw';
  return packageState === 'reopened' && executionState === 'execution_complete' ? 'correction' : null;
}

/** The withdrawal of a release, or the way back to the site once it was withdrawn. */
export function reopenSections(
  workspace: WorkHandoverWorkspace,
  review: WorkHandoverReview,
  actions: WorkHandoverActions,
): NonNullable<RecordGroups['main']> {
  const operation = offeredReopen(workspace);
  if (operation === 'withdraw')
    return [
      {
        id: 'ruecknahme',
        region: <WorkHandoverReopen operation={operation} review={review} actions={actions} />,
      },
    ];
  if (operation === 'correction')
    return [
      section(
        'korrektur',
        'Korrektur',
        <WorkHandoverReopen operation={operation} review={review} actions={actions} />,
      ),
    ];
  return [];
}

/** Every release, the newest first, and which of them were taken back. */
export function releaseHistory({
  releases,
  currentReleaseId,
  packageState,
}: WorkHandoverWorkspace): NonNullable<RecordGroups['main']> {
  if (releases.length === 0) return [];
  return [
    section(
      'freigabeverlauf',
      'Freigabeverlauf',
      <div className="divide-y">
        {releases.map((release) => (
          <RecordRow
            key={release.id}
            kind="history"
            date={formatGermanDate(release.reviewed_at)}
            time={formatBerlinTime(release.reviewed_at)}
            dateTime={release.reviewed_at}
          >
            Freigabe {release.release_number} ·{' '}
            {packageState === 'released' && release.id === currentReleaseId
              ? WORK_HANDOVER_READINESS_LABELS[release.commercial_readiness]
              : RELEASE_WITHDRAWN}
          </RecordRow>
        ))}
      </div>,
      { count: releases.length },
    ),
  ];
}
