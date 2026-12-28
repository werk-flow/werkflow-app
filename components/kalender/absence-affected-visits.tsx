'use client';

import { useEffect, useId, useState } from 'react';
import { SectionTitle } from '@/components/shared/section-title';
import { StatusPill } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { SectionError } from '@/components/ui/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import { TextLink } from '@/components/ui/text-link';
import type {
  AbsenceAffectedVisits as AffectedVisits,
  AbsenceAffectedVisitsInput,
} from '@/lib/calendar/absence-visits-types';
import { CALENDAR_DISPATCH_STATE_LABELS } from '@/lib/calendar/board';
import { readInBackground } from '@/lib/data/background-read-client';
import { formatGermanDate } from '@/lib/utils';

type AffectedVisitsRead =
  | { state: 'loading' }
  | { state: 'loaded'; result: AffectedVisits }
  | { state: 'failed' };

/** The affected visits of the absence, read once it is saved, with a retry after a failure. */
function useAffectedVisits(absence: AbsenceAffectedVisitsInput) {
  const { employeeRecordId, startDate, endDate } = absence;
  const [attempt, setAttempt] = useState(0);
  const requestKey = `${employeeRecordId}:${startDate}:${endDate ?? 'offen'}:${attempt}`;
  const [settled, setSettled] = useState<{ key: string; read: AffectedVisitsRead } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void readInBackground(
      'absence-affected-visits',
      { employeeRecordId, startDate, endDate },
      controller.signal,
    ).then((result) => {
      if (controller.signal.aborted) return;
      setSettled({
        key: requestKey,
        read: result.success
          ? { state: 'loaded', result: { visits: result.visits, through: result.through } }
          : { state: 'failed' },
      });
    });
    return () => controller.abort();
  }, [employeeRecordId, startDate, endDate, requestKey]);
  const read: AffectedVisitsRead = settled?.key === requestKey ? settled.read : { state: 'loading' };
  return { read, retry: () => setAttempt((count) => count + 1) };
}

/** „bis 21.11.2026“ for an open end, whose list stops at its lookahead. */
function openEndSuffix(absence: AbsenceAffectedVisitsInput, through: string): string {
  return absence.endDate === null ? ` bis ${formatGermanDate(through)}` : '';
}

/**
 * The planned visits a saved absence takes the person away from, each with
 * its dispatch state and a link to its day on the Plantafel, so the office
 * can rearrange them (walkthrough finding 43). Shown to Admin and Büro only.
 */
export function AbsenceAffectedVisits({
  absence,
}: {
  absence: AbsenceAffectedVisitsInput;
}): React.JSX.Element {
  const headingId = useId();
  const { read, retry } = useAffectedVisits(absence);
  return (
    <section
      aria-labelledby={headingId}
      aria-busy={read.state === 'loading'}
      // A grid child (the dialog body) sizes to its content unless it may shrink.
      className="min-w-0 space-y-2"
      data-absence-affected-visits=""
    >
      <SectionTitle id={headingId} className="text-foreground">
        Betroffene Termine
      </SectionTitle>
      {read.state === 'loading' && (
        <>
          <Skeleton className="h-5 w-3/4" />
          <div className="divide-y">
            {[0, 1].map((key) => (
              <div key={key} className="flex items-start justify-between gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <Skeleton className="h-5 w-1/2" />
                  <Skeleton className="h-5 w-3/4" />
                </div>
                <Skeleton className="h-5 w-24" />
              </div>
            ))}
          </div>
        </>
      )}
      {read.state === 'failed' && (
        <SectionError title="Die betroffenen Termine konnten nicht geladen werden" onRetry={retry}>
          Die Abwesenheit ist gespeichert.
        </SectionError>
      )}
      {read.state === 'loaded' && read.result.visits.length === 0 && (
        <EmptyState
          size="compact"
          title={`Keine geplanten Termine betroffen${openEndSuffix(absence, read.result.through)}.`}
          reason="Die Abwesenheit fällt auf keinen geplanten Termin; niemand muss umplanen."
          done
        />
      )}
      {read.state === 'loaded' && read.result.visits.length > 0 && (
        <>
          <p className="text-sm text-muted-foreground">
            Diese Termine sind geplant{openEndSuffix(absence, read.result.through)}. Plane sie auf der
            Plantafel um.
          </p>
          <ul className="divide-y">
            {read.result.visits.map((visit) => (
              <li key={visit.occurrenceId} className="flex items-start justify-between gap-3 py-2 text-sm">
                <div className="min-w-0">
                  <TextLink href={`/kalender?date=${visit.date}`} className="tabular-nums">
                    {formatGermanDate(visit.date)}
                    {visit.time ? `, ${visit.time} Uhr` : ''}
                  </TextLink>
                  <p className="wrap-anywhere">
                    {visit.title}
                    {visit.jobNumber && <span className="text-muted-foreground"> · {visit.jobNumber}</span>}
                  </p>
                </div>
                <StatusPill domain="calendarDispatch" state={visit.dispatchState}>
                  Einsatz {CALENDAR_DISPATCH_STATE_LABELS[visit.dispatchState]}
                </StatusPill>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
