'use client';

import type { FieldSyncTodayAssignment } from '@werkflow/contracts/today';
import { ListChecks } from 'lucide-react';
import { memo, useEffect, useState, type ReactElement, type ReactNode } from 'react';

import {
  ListDayLink,
  listDayRow,
  ListDaySchedule,
  ListDaySummary,
  listDaySummaryLines,
} from '@/components/shared/list-day';
import { Section } from '@/components/shared/section';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { SectionError } from '@/components/ui/section-error';
import type { ReadFailure } from '@/hooks/use-client-read';
import type { StoredToday } from '@/lib/field-sync/device/today-store';
import { formatDuration } from '@/lib/time-tracking/helpers';
import { formatBerlinTime } from '@/lib/utils';
import type { WorkerStartClockView } from './worker-start-clock';
import { workerStartRow, visitTime } from './worker-start-rows';
import { CALENDAR_ACTION, EinsaetzeSkeleton } from './worker-start-skeleton';

// The three parts of a field worker's start page, from what the page hands
// them; worker-start-content.tsx reads the device, the clock and the counts.
// Links skip the prefetch in view: every clock action refreshes this page, and
// a prefetch in view would read each work pack again after it.

function einsatzRow(assignment: FieldSyncTodayAssignment, current: boolean, now: number): ReactElement {
  const { href, place, nextStep, instructionsDone } = workerStartRow(assignment);
  const { customerName } = assignment;
  const upcoming = assignment.visits.every(
    ({ startAt, endAt }) => startAt && endAt && Date.parse(startAt) > now,
  );
  return listDayRow({
    id: assignment.jobId,
    href,
    title: assignment.title,
    about: (
      <>
        {customerName && <span>{customerName}</span>}
        {customerName && place && ' · '}
        {place && <span>{place}</span>}
      </>
    ),
    next: nextStep
      ? { label: 'Als Nächstes:', step: nextStep }
      : instructionsDone
        ? { label: 'Alle Arbeitsschritte erledigt' }
        : null,
    times: assignment.visits.map(visitTime),
    current,
    status: current ? (
      <StatusPill domain="work" state="in_progress" washed>
        Läuft
      </StatusPill>
    ) : (
      upcoming && (
        <StatusPill domain="planning" state="planned">
          Geplant
        </StatusPill>
      )
    ),
  });
}

/** Starts the app again in this tab: the start page's refresh then fetches the day. */
function reloadAction(label: string): ReactElement {
  return (
    <Button type="button" variant="outline" onClick={() => window.location.reload()}>
      {label}
    </Button>
  );
}

/** The stored day: its Einsätze, or that nothing is planned. */
function Schedule({
  stored,
  current,
}: {
  stored: StoredToday;
  current: FieldSyncTodayAssignment | null;
}): ReactElement {
  const { assignments } = stored.snapshot;
  // A planned label drops at its first start. No ticking clock or refresh of the snapshot.
  const [now, setNow] = useState(Date.now);
  const next = Math.min(
    ...assignments
      .flatMap(({ visits }) => visits.map(({ startAt }) => (startAt ? Date.parse(startAt) : Infinity)))
      .filter((start) => start > now),
  );
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, next - Date.now()));
    return () => window.clearTimeout(timer);
  }, [next]);
  return assignments.length === 0 ? (
    <EmptyState
      title="Keine Einsätze heute"
      reason="Heute ist nichts für dich geplant."
      nextStep="Erwartest du einen Einsatz, frag im Büro nach."
    />
  ) : (
    <ul aria-label="Deine Einsätze heute">
      {assignments.map((assignment) => einsatzRow(assignment, assignment === current, now))}
    </ul>
  );
}

type EinsaetzeProps = {
  current: FieldSyncTodayAssignment | null;
  stored: StoredToday | null;
  settled: boolean;
  /** A day this page showed has ended; only the next start of the app fetches the new one. */
  ended: boolean;
  /** No day arrived while the first refresh had its chance (FIRST_REFRESH_WAIT_MS). */
  waited: boolean;
  failure: ReadFailure | null;
  online: boolean;
};

/** What stands without a stored day: its failure, why it is missing, or the box it loads into. */
function noDayContent({ settled, ended, waited, failure, online }: EinsaetzeProps): ReactElement {
  if (failure)
    return <SectionError title="Deine Einsätze von heute konnten nicht gelesen werden" failure={failure} />;
  if (ended)
    return (
      <EmptyState
        title="Keine Einsätze mehr auf diesem Gerät"
        reason="Der Tag, den dein Gerät gespeichert hatte, ist vorbei."
        action={reloadAction('Neu laden')}
      />
    );
  if (settled && !online)
    return (
      <EmptyState
        title="Keine Einsätze auf diesem Gerät"
        reason="Du bist offline, und dein Gerät hat den heutigen Tag noch nicht gespeichert."
        nextStep="Sobald du wieder Netz hast, erscheinen deine Einsätze hier."
      />
    );
  if (settled && waited)
    return (
      <EmptyState
        title="Keine Einsätze auf diesem Gerät"
        reason="Deine Einsätze von heute konnten noch nicht auf dein Gerät geladen werden."
        action={reloadAction('Für offline neu laden')}
      />
    );
  // Until the start page's first refresh saved the day; a day it cannot store shows E7's banner above.
  return <EinsaetzeSkeleton />;
}

/**
 * Today's Einsätze from the phone's snapshot. Without signal the same list stands under
 * „Offline · Stand“. A device that cannot be read shows its failure, never an empty day.
 */
export const WorkerStartEinsaetze = memo(function WorkerStartEinsaetze(props: EinsaetzeProps): ReactElement {
  const { stored, failure, online } = props;
  const count = stored?.snapshot.assignments.reduce((total, job) => total + job.visits.length, 0);
  return (
    <Section
      title="Dein Tag"
      action={CALENDAR_ACTION}
      count={count === undefined ? undefined : count === 1 ? '1 Einsatz' : `${count} Einsätze`}
      state={{
        kind: 'ready',
        content: (
          <ListDaySchedule
            offlineSince={stored && !online ? formatBerlinTime(stored.confirmedAt) : null}
            // A failed re-read keeps the day it read before, with the failure and its retry above it.
            failure={
              failure &&
              stored && (
                <SectionError
                  title="Deine Einsätze von heute konnten nicht gelesen werden"
                  failure={failure}
                />
              )
            }
          >
            {stored ? <Schedule stored={stored} current={props.current} /> : noDayContent(props)}
          </ListDaySchedule>
        ),
      }}
    />
  );
});

/**
 * The clock's state and today's working time as plain elements.
 */
export function clockLines(view: WorkerStartClockView): ReactElement {
  let status: ReactNode;
  let hours: ReactNode;
  if (view.kind === 'ready') {
    status = <span className="font-semibold text-balance">{view.status}</span>;
    hours =
      view.workingMinutes === null ? (
        <span className="text-muted-foreground">Deine Stunden von heute siehst du in der Zeiterfassung.</span>
      ) : (
        <span className="tabular-nums text-muted-foreground">
          {view.asOf ? `Heute bis ${formatBerlinTime(view.asOf)} Uhr gearbeitet: ` : 'Heute gearbeitet: '}
          <span className="whitespace-nowrap text-foreground">{formatDuration(view.workingMinutes)}</span>
        </span>
      );
  } else if (view.kind === 'loading') {
    return listDaySummaryLines();
  } else {
    // The clock dock shows the failure and its retry; one failure gets one surface.
    status = <span className="text-muted-foreground">Die Uhr ist gerade nicht erreichbar.</span>;
    hours = <span className="text-muted-foreground">Deine Stunden siehst du in der Zeiterfassung.</span>;
  }
  return listDaySummaryLines(status, hours);
}

/** The clock part, linking to the Zeiterfassung; `children` are its `clockLines`. */
export function WorkerStartClock({ children }: { children: ReactNode }): ReactElement {
  return (
    <Section
      title="Zeiterfassung"
      state={{
        kind: 'ready',
        content: (
          <ListDaySummary href="/zeiterfassung" testId="worker-start-clock">
            {children}
          </ListDaySummary>
        ),
      }}
    />
  );
}

export function WorkerStartTasks({ count }: { count: number }): ReactElement {
  return (
    <Section
      title="Für dich"
      count={count > 0 ? `${count} offen` : undefined}
      state={{
        kind: 'ready',
        content: (
          <ListDayLink href="/aufgaben" testId="worker-start-tasks" icon={ListChecks} label="Alle Aufgaben" />
        ),
      }}
    />
  );
}
