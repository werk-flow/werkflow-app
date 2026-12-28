'use client';

import type { ReactNode } from 'react';
import { FieldNext } from '@/components/shared/field-record-slots';
import { CalendarCheck, MessageSquare } from 'lucide-react';

import { Button, BUTTON_TEXT_CLASS, BUTTON_VARIANTS } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { InlinePending } from '@/components/ui/inline-pending';
import { skeletonProps } from '@/components/ui/skeleton';
import { DISPATCH_RECIPIENT_STATE_LABELS } from '@/lib/dispatch/types';
import { cn, formatBerlin, formatBerlinTime } from '@/lib/utils';
import type { JobDispatchDetails } from './job-dispatch-details';

const UNSCHEDULED_LABEL = 'Ohne festen Termin – bitte Rücksprache mit dem Büro.';
const ACKNOWLEDGE_LABEL = 'Einsatz bestätigen';
const CHALLENGE_LABEL = 'Rückfrage stellen';

function formatCardSchedule(card: JobDispatchDetails): string {
  if (card.startAt) {
    const dateText = formatBerlin(card.startAt, 'weekdayDate');
    const timeText = formatBerlinTime(card.startAt);
    const endText = card.endAt ? formatBerlinTime(card.endAt) : null;
    return `${dateText}, ${timeText}${endText ? `–${endText}` : ''} Uhr`;
  }
  if (card.startDate) {
    const [year, month, day] = card.startDate.split('-');
    return `Ab ${day}.${month}.${year} (ganztägig)`;
  }
  return UNSCHEDULED_LABEL;
}

type JobDispatchCardProps = {
  card: JobDispatchDetails;
  primaryPendingDispatchId: string | undefined;
  /** The primary confirm button stands in the page's dock or header instead of on its card. */
  docked: boolean;
  readOnly: boolean;
  isCardBusy: (dispatchId: string) => boolean;
  actionError: { dispatchId: string; message: string } | null;
  handleAcknowledge: (card: JobDispatchDetails) => Promise<void>;
  onChallenge: () => void;
};

/** One visit of the list, set apart by a rule. */
function dispatchCardFrame(children: ReactNode, card?: JobDispatchDetails) {
  return (
    <div
      className="border-b py-3 last:border-b-0"
      data-dispatch-id={card?.dispatchId}
      data-dispatch-state={card?.myState}
    >
      {children}
    </div>
  );
}

/** Static placeholders use the registry recipe and the settled card's own frame. */
export const JOB_DISPATCH_CARD_SKELETON = dispatchCardFrame(
  <>
    <div {...skeletonProps('text-sm font-medium tabular-nums')}>
      <span className="invisible">{UNSCHEDULED_LABEL}</span>
    </div>
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <div
        {...skeletonProps(
          cn(BUTTON_TEXT_CLASS, BUTTON_VARIANTS.size['form-submit'], 'flex items-center justify-center'),
        )}
      >
        <span className="invisible whitespace-nowrap">{ACKNOWLEDGE_LABEL}</span>
      </div>
      <div {...skeletonProps(cn(BUTTON_TEXT_CLASS, BUTTON_VARIANTS.size.default, 'flex items-center gap-2'))}>
        <span className="invisible size-4" />
        <span className="invisible whitespace-nowrap">{CHALLENGE_LABEL}</span>
      </div>
    </div>
  </>,
);

export function JobDispatchCard({
  card,
  primaryPendingDispatchId,
  docked,
  readOnly,
  isCardBusy,
  actionError,
  handleAcknowledge,
  onChallenge,
}: JobDispatchCardProps) {
  return dispatchCardFrame(
    <>
      <p className="text-sm font-medium tabular-nums">{formatCardSchedule(card)}</p>
      {card.locationText && <p className="mt-0.5 text-sm text-muted-foreground">{card.locationText}</p>}
      {card.note && (
        <p className="mt-1.5 text-sm">
          <span className="text-muted-foreground">Hinweis: </span>
          {card.note}
        </p>
      )}
      {card.committedToCustomer && (
        <p className="mt-1.5 flex items-center gap-1.5 text-sm text-muted-foreground">
          <CalendarCheck className="size-4 shrink-0" aria-hidden="true" />
          Dem Kunden zugesagt
          {card.committedWindowText ? `: ${card.committedWindowText}` : ''}
        </p>
      )}
      <ErrorText className="mt-2">
        {actionError?.dispatchId === card.dispatchId ? actionError.message : null}
      </ErrorText>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {card.myState === 'ausstehend' && !readOnly ? (
          <>
            <FieldNext active={docked && card.dispatchId === primaryPendingDispatchId}>
              <Button
                data-testid={
                  card.dispatchId === primaryPendingDispatchId ? 'field-primary-next-action' : undefined
                }
                variant={card.dispatchId === primaryPendingDispatchId ? 'default' : 'outline'}
                size={card.dispatchId === primaryPendingDispatchId ? 'form-submit' : 'default'}
                disabled={isCardBusy(card.dispatchId)}
                onClick={() => void handleAcknowledge(card)}
              >
                {ACKNOWLEDGE_LABEL}
              </Button>
            </FieldNext>
            <Button variant="outline" disabled={isCardBusy(card.dispatchId)} onClick={() => onChallenge()}>
              <MessageSquare />
              {CHALLENGE_LABEL}
            </Button>
            <InlinePending active={isCardBusy(card.dispatchId)} label="Einsatz wird bestätigt" />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            {DISPATCH_RECIPIENT_STATE_LABELS[card.myState]}
            {card.myState === 'rueckfrage' && card.myOpenChallengeReason
              ? ` – „${card.myOpenChallengeReason}“ (das Büro meldet sich)`
              : ''}
          </p>
        )}
      </div>
    </>,
    card,
  );
}
