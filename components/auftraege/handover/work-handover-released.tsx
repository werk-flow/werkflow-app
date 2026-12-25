'use client';

import { RotateCcw } from 'lucide-react';

import { RecordRow } from '@/components/shared/record-rows';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { formatBerlinDateTime as formatDateTime } from '@/lib/utils';
import { WORK_HANDOVER_READINESS_LABELS, type WorkHandoverWorkspace } from '@/lib/work-handover/types';
import type { WorkHandoverParts, WorkHandoverSection } from './work-handover-actions';
import { FeedbackText } from './work-handover-feedback';

const REOPENINGS = {
  withdraw: {
    id: 'ruecknahme',
    title: 'Rücknahme',
    label: 'Grund für die Rücknahme',
    placeholder: 'Was muss in einer neuen Freigabe korrigiert werden?',
    action: 'Übergabe zurücknehmen',
  },
  correction: {
    id: 'korrektur',
    title: 'Korrektur',
    label: 'Ausführung erneut öffnen',
    placeholder: 'Welche Korrektur ist vor Ort erforderlich?',
    action: 'Zur Korrektur in Ausführung geben',
  },
} as const;

/** The reasoned withdrawal of a released package, or the return of a reopened one to the field. */
export function reopenSection(
  operation: keyof typeof REOPENINGS,
  { review, actions }: Omit<WorkHandoverParts, 'initialWorkspace'>,
): WorkHandoverSection {
  const { attempted, reopenReason, setReopenReason, isBusy, anyBusy, reopenFailure } = review;
  const { id, title, label, placeholder, action } = REOPENINGS[operation];
  return {
    id,
    title,
    state: {
      kind: 'ready',
      content: (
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
            type="button"
            variant="outline"
            onClick={() => actions.reopen(operation)}
            disabled={anyBusy}
          >
            <RotateCcw />
            {action}
          </Button>
          <FeedbackText feedback={reopenFailure} />
        </div>
      ),
    },
  };
}

/** Every release, the newest first. */
export function releaseHistorySection(releases: WorkHandoverWorkspace['releases']): WorkHandoverSection {
  return {
    id: 'verlauf',
    title: 'Freigabeverlauf',
    count: releases.length,
    state: {
      kind: 'ready',
      content: (
        <div className="divide-y">
          {releases.map((release) => (
            <RecordRow key={release.id} kind="history" date={formatDateTime(release.reviewed_at)}>
              Freigabe {release.release_number} ·{' '}
              {WORK_HANDOVER_READINESS_LABELS[release.commercial_readiness]}
            </RecordRow>
          ))}
        </div>
      ),
    },
  };
}
