'use client';

import { useState } from 'react';
import { EmptyState } from '@/components/ui/empty-state';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import type { VacationRequestListItem } from '@/lib/vacation/actions';
import { formatVacationDays } from '@/lib/vacation/balance';
import { VACATION_PORTION_LABELS, VACATION_STATUS_LABELS } from '@/lib/vacation/types';
import { formatGermanDateRange } from '@/lib/utils';
import { OwnAbsenceList, OwnAbsenceRow } from './own-absence-list';

type OwnVacationRequestListProps = {
  requests: VacationRequestListItem[];
  busy: { isBusy: (id: string) => boolean };
  handleWithdraw: (request: VacationRequestListItem) => Promise<void>;
  listError: string | null;
};

/** The reason a request was refused or cancelled with. */
function decisionNotes(request: VacationRequestListItem): string[] {
  if (request.status === 'rejected' && request.decisionComment) return [`Grund: ${request.decisionComment}`];
  if (request.status === 'cancelled' && request.cancellationReason)
    return [`Storniert: ${request.cancellationReason}`];
  return [];
}

export function OwnVacationRequestList({
  requests,
  busy,
  handleWithdraw,
  listError,
}: OwnVacationRequestListProps) {
  const [expanded, setExpanded] = useState(false);
  if (!requests.length)
    return (
      <EmptyState
        title="Noch keine Urlaubsanträge"
        reason="Hier siehst du, ob dein Urlaub genehmigt ist."
        nextStep="Wähle „Urlaub beantragen“."
      />
    );

  // The read orders by vacation start. Even a recent pending request can be below the preview.
  const hiddenPending = requests.slice(1).filter((request) => request.status === 'pending').length;
  const showAll = `Alle ${requests.length} anzeigen` + (hiddenPending ? ` · ${hiddenPending} offen` : '');
  return (
    <>
      <OwnAbsenceList
        title="Meine Urlaubsanträge"
        toggle={
          requests.length > 1 && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="shrink-0 px-1"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? 'Weniger anzeigen' : showAll}
            </Button>
          )
        }
      >
        {(expanded ? requests : requests.slice(0, 1)).map((request) => {
          const range = formatGermanDateRange(request.startDate, request.endDate);
          return (
            <OwnAbsenceRow
              key={request.id}
              range={range}
              status={
                <StatusPill domain="vacation" state={request.status} size="sm">
                  {VACATION_STATUS_LABELS[request.status]}
                </StatusPill>
              }
              pending={busy.isBusy(request.id)}
              notes={decisionNotes(request)}
              actions={
                request.status === 'pending' && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void handleWithdraw(request)}
                    disabled={busy.isBusy(request.id)}
                    aria-label={`Urlaubsantrag vom ${range} zurückziehen`}
                  >
                    Zurückziehen
                  </Button>
                )
              }
            >
              {VACATION_PORTION_LABELS[request.dayPortion]}
              {` · ${formatVacationDays(request.totalDays)}`}
              {request.status === 'pending' && ' (vorläufig)'}
            </OwnAbsenceRow>
          );
        })}
      </OwnAbsenceList>
      <ErrorText className="mt-2">{listError}</ErrorText>
    </>
  );
}
