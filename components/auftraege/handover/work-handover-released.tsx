'use client';

import { Download, RotateCcw } from 'lucide-react';

import { RecordRow } from '@/components/shared/record-rows';
import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { formatBerlinTime, formatGermanDate } from '@/lib/utils';
import { WORK_HANDOVER_READINESS_LABELS, type WorkHandoverWorkspace } from '@/lib/work-handover/types';
import type { WorkHandoverReview } from './use-work-handover-review';
import type { WorkHandoverActions } from './work-handover-actions';
import { FeedbackText } from './work-handover-feedback';

type WorkHandoverReleasedProps = {
  initialWorkspace: WorkHandoverWorkspace;
  review: WorkHandoverReview;
  actions: WorkHandoverActions;
};

/** The released package: its document and the reasoned withdrawal. */
export function WorkHandoverReleasedActions({
  initialWorkspace,
  review,
  actions,
}: WorkHandoverReleasedProps) {
  const { attempted, reopenReason, setReopenReason, isBusy, anyBusy, feedbackFor } = review;
  const { reopenReasonError, reopen, downloadReleaseDocument } = actions;
  const { currentReleaseDocumentId, currentReleaseNumber } = initialWorkspace;
  return (
    <Section
      title={currentReleaseNumber ? `Freigabe ${currentReleaseNumber}` : 'Freigegeben'}
      {...(currentReleaseDocumentId && {
        action: {
          label: 'Dokument herunterladen',
          icon: Download,
          outline: true as const,
          onClick: () => downloadReleaseDocument(currentReleaseDocumentId),
          pending: isBusy('document'),
          disabled: anyBusy,
        },
      })}
      state={{
        kind: 'ready',
        content: (
          <div className="space-y-4">
            <FeedbackText feedback={feedbackFor('document')} />
            <Field
              label="Grund für die Rücknahme"
              htmlFor="handover-withdraw-reason"
              required
              error={attempted === 'withdraw' ? reopenReasonError : undefined}
            >
              <Textarea
                value={reopenReason}
                onChange={(event) => setReopenReason(event.target.value)}
                placeholder="Was muss in einer neuen Freigabe korrigiert werden?"
              />
            </Field>
            <Button
              pending={isBusy('withdraw')}
              type="button"
              variant="outline"
              onClick={() => reopen('withdraw')}
              disabled={anyBusy}
            >
              <RotateCcw />
              Übergabe zurücknehmen
            </Button>
          </div>
        ),
      }}
    />
  );
}

/** Returns a reopened package's execution to the field for correction. */
export function WorkHandoverCorrectionRequest({
  review,
  actions,
}: Pick<WorkHandoverReleasedProps, 'review' | 'actions'>) {
  const { attempted, reopenReason, setReopenReason, isBusy, anyBusy } = review;
  const { reopenReasonError, reopen } = actions;
  return (
    <Section
      title="Korrektur"
      state={{
        kind: 'ready',
        content: (
          <div className="space-y-4">
            <Field
              label="Ausführung erneut öffnen"
              htmlFor="handover-correction-reason"
              required
              error={attempted === 'correction' ? reopenReasonError : undefined}
            >
              <Textarea
                value={reopenReason}
                onChange={(event) => setReopenReason(event.target.value)}
                placeholder="Welche Korrektur ist vor Ort erforderlich?"
              />
            </Field>
            <Button
              pending={isBusy('correction')}
              size="choice"
              type="button"
              variant="outline"
              onClick={() => reopen('correction')}
              disabled={anyBusy}
            >
              <RotateCcw />
              Zur Korrektur in Ausführung geben
            </Button>
          </div>
        ),
      }}
    />
  );
}

/** Every release, the newest first. */
export function WorkHandoverReleaseHistory({
  initialWorkspace,
}: Pick<WorkHandoverReleasedProps, 'initialWorkspace'>) {
  const { releases } = initialWorkspace;
  return (
    <Section
      title="Freigabeverlauf"
      count={releases.length}
      state={{
        kind: 'ready',
        content: (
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
                {WORK_HANDOVER_READINESS_LABELS[release.commercial_readiness]}
              </RecordRow>
            ))}
          </div>
        ),
      }}
    />
  );
}
