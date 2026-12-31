'use client';

import { RotateCcw } from 'lucide-react';
import type { ReactNode } from 'react';

import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ListCheckbox } from '@/components/ui/list-checkbox';
import type { OptimisticListItem } from '@/hooks/use-optimistic-list';
import { Field } from '@/components/ui/field';
import { InlinePending } from '@/components/ui/inline-pending';
import { Textarea } from '@/components/ui/textarea';
import {
  TIME_CORRECTION_KIND_LABELS,
  TIME_CORRECTION_STATUS_LABELS,
  type TimeCorrectionRequest,
} from '@/lib/time-corrections/types';
import { cn, formatBerlinDateTime } from '@/lib/utils';
import {
  CorrectionRow,
  RESUBMIT_CORRECTION,
  ReviewButtons,
  WITHDRAW_CORRECTION,
  type ReviewAction,
} from './time-correction-requests-skeleton';

function snapshotFacts(request: TimeCorrectionRequest, state: 'before' | 'proposed') {
  return state === 'before' ? request.revision.beforeSnapshot.facts : request.revision.proposedSnapshot.facts;
}

function summarizeSnapshot(request: TimeCorrectionRequest, state: 'before' | 'proposed'): string {
  const [firstTimestamp, ...laterTimestamps] = snapshotFacts(request, state).map((fact) =>
    formatBerlinDateTime(fact.timestamp),
  );
  if (firstTimestamp === undefined) return state === 'before' ? 'Kein Eintrag' : 'Eintrag entfällt';
  const lastTimestamp = laterTimestamps.at(-1);
  return lastTimestamp === undefined ? firstTimestamp : `${firstTimestamp} bis ${lastTimestamp}`;
}

/** The span of a snapshot, then each of its activities with its times and job: the break and the job a reviewer approves. */
function SnapshotSummary({
  request,
  state,
}: {
  request: TimeCorrectionRequest;
  state: 'before' | 'proposed';
}) {
  return (
    <div className={cn('min-w-0 flex-1 basis-64', state === 'before' && 'text-muted-foreground')}>
      <p className="text-xs text-muted-foreground">
        {state === 'before' ? 'Bisher wirksam' : 'Vorgeschlagen'}
      </p>
      <p className="tabular-nums">{summarizeSnapshot(request, state)}</p>
      <ul className="space-y-1">
        {request.activities[state].map((activity, index) => (
          // Two days can hold the same times, so the position keeps the key unique.
          <li key={`${index}:${activity.times}`} className="flex flex-wrap gap-x-2">
            <span className="tabular-nums">{activity.times}</span>
            <span className="font-semibold">{activity.kind}</span>
            <span className="min-w-0 text-muted-foreground">{activity.job}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

type RowProps = {
  row: OptimisticListItem<TimeCorrectionRequest>;
  busy: boolean;
  selection?: { checked: boolean; toggle: () => void } | undefined;
  answer: string;
  onAnswer: (text: string) => void;
  withdraw: () => void;
  resubmit: () => void;
  review: (action: ReviewAction) => void;
};

export function TimeCorrectionRequestCard({
  row: { item: request, isOptimistic },
  busy,
  selection,
  answer,
  onAnswer,
  review,
  ...requester
}: RowProps) {
  const reason = (
    <div>
      <p>
        <span className="font-medium">Begründung:</span> {request.revision.reason}
      </p>
      {request.decisionComment && (
        <p id={`correction-feedback-${request.id}`}>
          <span className="font-medium">Rückmeldung:</span> {request.decisionComment}
        </p>
      )}
    </div>
  );
  return (
    <CorrectionRow
      id={request.id}
      selected={selection?.checked}
      unconfirmed={isOptimistic}
      heading={
        <>
          {selection && (
            <ListCheckbox
              aria-label={`${request.subjectName} auswählen`}
              checked={selection.checked}
              onCheckedChange={selection.toggle}
            />
          )}
          <span className="min-w-0 flex-1 font-semibold">{TIME_CORRECTION_KIND_LABELS[request.kind]}</span>
          <InlinePending active={busy} />
          <StatusPill domain="timeCorrection" state={request.status} size="sm">
            {TIME_CORRECTION_STATUS_LABELS[request.status]}
          </StatusPill>
        </>
      }
      person={
        <p className="text-action text-muted-foreground">
          {request.subjectName} · {formatBerlinDateTime(request.createdAt)} · Version{' '}
          {request.currentRevision}
        </p>
      }
      question={
        request.canResubmit && (
          <>
            {reason}
            <Field label="Antwort" htmlFor={`correction-comment-${request.id}`}>
              <Textarea
                aria-describedby={request.decisionComment ? `correction-feedback-${request.id}` : undefined}
                // Tab can leave half of a partly visible field hidden once the caret is in view.
                onFocus={(event) => event.currentTarget.scrollIntoView({ block: 'nearest' })}
                value={answer}
                onChange={(event) => onAnswer(event.target.value)}
                placeholder="Ergänze die angeforderten Angaben"
              />
            </Field>
          </>
        )
      }
      times={
        <>
          <SnapshotSummary request={request} state="before" />
          <SnapshotSummary request={request} state="proposed" />
        </>
      }
    >
      <CorrectionFooter inline={request.canReview && !selection} reason={!request.canResubmit && reason}>
        {(request.canWithdraw || request.canResubmit) && (
          <RequesterActions request={request} busy={busy} {...requester} />
        )}
        {request.canReview && <ReviewButtons review={review} busy={busy} />}
      </CorrectionFooter>
    </CorrectionRow>
  );
}

function CorrectionFooter({
  inline,
  reason,
  children,
}: {
  inline: boolean;
  reason: ReactNode;
  children: ReactNode;
}) {
  return inline ? (
    <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center">
      {reason}
      <div className="grow">{children}</div>
    </div>
  ) : (
    <>
      {reason}
      {children}
    </>
  );
}

function RequesterActions({
  request,
  busy,
  withdraw,
  resubmit,
}: Pick<RowProps, 'busy' | 'withdraw' | 'resubmit'> & {
  request: TimeCorrectionRequest;
}) {
  return (
    <>
      {request.status === 'clarification_required' && request.canWithdraw && !request.canResubmit && (
        <p className="text-action text-muted-foreground">
          Diese Korrektur kannst du nicht erneut einreichen. Zieh sie zurück. Zeit für eine andere Person
          trägt das Büro ein.
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        {request.canWithdraw && (
          <Button size="sm" variant="outline" onClick={withdraw} disabled={busy}>
            {WITHDRAW_CORRECTION}
          </Button>
        )}
        {request.canResubmit && (
          <Button size="sm" variant="outline" onClick={resubmit} disabled={busy}>
            <RotateCcw aria-hidden /> {RESUBMIT_CORRECTION}
          </Button>
        )}
      </div>
    </>
  );
}
