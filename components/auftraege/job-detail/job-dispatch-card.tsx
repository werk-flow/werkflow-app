'use client';

import type { ReactNode } from 'react';
import { CalendarCheck, MessageSquare } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { InlinePending } from '@/components/ui/inline-pending';
import { Skeleton } from '@/components/ui/skeleton';
import { DISPATCH_RECIPIENT_STATE_LABELS, type EmployeeDispatchCard } from '@/lib/dispatch/types';
import { formatBerlin, formatBerlinTime } from '@/lib/utils';

const UNSCHEDULED_LABEL = 'Ohne festen Termin – bitte Rücksprache mit dem Büro.';
const ACKNOWLEDGE_LABEL = 'Einsatz bestätigen';
const CHALLENGE_LABEL = 'Rückfrage stellen';

function formatCardSchedule(card: EmployeeDispatchCard): string {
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
  card: EmployeeDispatchCard;
  primaryPendingDispatchId: string | undefined;
  readOnly: boolean;
  isCardBusy: (dispatchId: string) => boolean;
  actionError: { dispatchId: string; message: string } | null;
  handleAcknowledge: (card: EmployeeDispatchCard) => Promise<void>;
  onChallenge: () => void;
};

function DispatchCardFrame({ children, card }: { children: ReactNode; card?: EmployeeDispatchCard }) {
  return (
    <div
      className="rounded-md border px-4 py-3"
      data-dispatch-id={card?.dispatchId}
      data-dispatch-state={card?.myState}
    >
      {children}
    </div>
  );
}

/** Reserve the same summary and wrapping action row as the pending card. */
export function JobDispatchCardSkeleton() {
  return (
    <DispatchCardFrame>
      <Skeleton className="text-sm font-medium tabular-nums">
        <span className="invisible">{UNSCHEDULED_LABEL}</span>
      </Skeleton>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Skeleton className="flex min-h-11 flex-1 items-center justify-center px-4 text-sm font-medium sm:flex-none">
          <span className="invisible whitespace-nowrap">{ACKNOWLEDGE_LABEL}</span>
        </Skeleton>
        <Skeleton className="flex min-h-11 items-center gap-2 px-4 text-sm font-medium">
          <MessageSquare className="invisible size-4" />
          <span className="invisible whitespace-nowrap">{CHALLENGE_LABEL}</span>
        </Skeleton>
      </div>
    </DispatchCardFrame>
  );
}

export function JobDispatchCard({
  card,
  primaryPendingDispatchId,
  readOnly,
  isCardBusy,
  actionError,
  handleAcknowledge,
  onChallenge,
}: JobDispatchCardProps) {
  return (
    <DispatchCardFrame card={card}>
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
            <Button
              data-testid={
                card.dispatchId === primaryPendingDispatchId ? 'field-primary-next-action' : undefined
              }
              variant={card.dispatchId === primaryPendingDispatchId ? 'default' : 'outline'}
              className="min-h-11 flex-1 sm:flex-none"
              disabled={isCardBusy(card.dispatchId)}
              onClick={() => void handleAcknowledge(card)}
            >
              {ACKNOWLEDGE_LABEL}
            </Button>
            <Button
              variant="outline"
              className="min-h-11"
              disabled={isCardBusy(card.dispatchId)}
              onClick={() => onChallenge()}
            >
              <MessageSquare className="size-4" />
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
    </DispatchCardFrame>
  );
}
