'use client';

import type { FieldSyncTodayAssignment } from '@werkflow/contracts/today';
import { Calendar, ChevronRight, ListChecks, WifiOff } from 'lucide-react';
import Link from 'next/link';
import { memo, useEffect, useState, type ReactElement, type ReactNode } from 'react';

import { DAY_TIME_TRACK, dayRowClass } from '@/components/shared/list-day';
import { SectionTitle } from '@/components/shared/section-title';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { SectionError } from '@/components/ui/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import type { ReadFailure } from '@/hooks/use-client-read';
import type { StoredToday } from '@/lib/field-sync/device/today-store';
import { formatDuration } from '@/lib/time-tracking/helpers';
import { cn, formatBerlinTime } from '@/lib/utils';
import type { WorkerStartClockView } from './worker-start-clock';
import { workerStartRow, visitTime } from './worker-start-rows';
import {
  type StartSectionKind,
  startHeadingClass,
  CALENDAR_LABEL,
  CLOCK_LINK,
  EinsaetzeSkeleton,
  TASK_LINK,
} from './worker-start-skeleton';

// The three parts of a field worker's start page, from what the page hands
// them; worker-start-content.tsx reads the device, the clock and the counts.
// Links skip the prefetch in view: every clock action refreshes this page, and
// a prefetch in view would read each work pack again after it.

function StartSection({
  kind,
  title,
  count,
  action,
  children,
}: {
  kind: StartSectionKind;
  title: string;
  count?: string | undefined;
  action?: ReactNode;
  children: ReactNode;
}) {
  const id = `worker-start-${kind}`;
  return (
    <section aria-labelledby={id}>
      <div className={startHeadingClass(kind)}>
        <div className="flex items-baseline gap-2.5">
          <SectionTitle as="h2" id={id} className="text-foreground">
            {title}
          </SectionTitle>
          {count && <span className="text-action tabular-nums text-muted-foreground">{count}</span>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function einsatzRow(assignment: FieldSyncTodayAssignment, current: boolean, now: number): ReactElement {
  const { href, place, nextStep, instructionsDone } = workerStartRow(assignment);
  const secondary = current ? 'text-foreground' : 'text-muted-foreground';
  const upcoming = assignment.visits.every(
    ({ startAt, endAt }) => startAt && endAt && Date.parse(startAt) > now,
  );
  return (
    <li key={assignment.jobId} className={cn(!current && 'border-b last:border-b-0')}>
      <div style={{ marginInline: 'calc(var(--spacing) * -3)' }}>
        <Button asChild size="choice" variant="ghost" className={dayRowClass(current)}>
          <Link href={href} prefetch={false} data-row-id={assignment.jobId}>
            <span className="shrink-0 text-action tabular-nums" style={DAY_TIME_TRACK}>
              {assignment.visits.map((visit, index) => {
                const { start, end } = visitTime(visit);
                return (
                  <span key={index} className="block">
                    {start ? (
                      <>
                        {start}
                        <span className="sr-only"> Uhr</span>
                      </>
                    ) : (
                      'Ganztägig'
                    )}
                    {end && <span className={cn('block text-xs font-normal', secondary)}>bis {end}</span>}
                  </span>
                );
              })}
            </span>
            <span className="min-w-0 flex-1 text-xs font-normal wrap-anywhere">
              <span className="block truncate text-sm font-semibold" title={assignment.title}>
                {assignment.title}
              </span>
              <span className={cn('block', secondary)}>
                {assignment.customerName && <span>{assignment.customerName}</span>}
                {assignment.customerName && place && ' · '}
                {place && <span>{place}</span>}
              </span>
              {nextStep ? (
                <span className="block">
                  <span className={secondary}>Als Nächstes:</span> {nextStep}
                </span>
              ) : (
                instructionsDone && <span className={secondary}>Alle Arbeitsschritte erledigt</span>
              )}
            </span>
            {current ? (
              <StatusPill domain="work" state="in_progress" washed>
                Läuft
              </StatusPill>
            ) : (
              upcoming && (
                <StatusPill domain="planning" state="planned">
                  Geplant
                </StatusPill>
              )
            )}
          </Link>
        </Button>
      </div>
    </li>
  );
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
    <StartSection
      kind="einsaetze"
      title="Dein Tag"
      count={count === undefined ? undefined : count === 1 ? '1 Einsatz' : `${count} Einsätze`}
      action={
        <Button asChild size="sm" variant="ghost" className="ml-auto">
          <Link href="/kalender" prefetch={false}>
            <Calendar aria-hidden />
            {CALENDAR_LABEL}
          </Link>
        </Button>
      }
    >
      <div className="space-y-3">
        {stored && !online && (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <WifiOff className="size-4 shrink-0" aria-hidden="true" />
            Offline · Stand {formatBerlinTime(stored.confirmedAt)}
          </p>
        )}
        {/* A failed re-read keeps the day it read before, with the failure and its retry above it. */}
        {failure && stored && (
          <SectionError title="Deine Einsätze von heute konnten nicht gelesen werden" failure={failure} />
        )}
        {stored ? <Schedule stored={stored} current={props.current} /> : noDayContent(props)}
      </div>
    </StartSection>
  );
});

/**
 * The clock's state and today's working time as plain elements.
 */
export function clockLines(view: WorkerStartClockView): ReactElement {
  let status: ReactNode;
  let hours: ReactNode;
  if (view.kind === 'ready') {
    status = <span className="truncate font-medium">{view.status}</span>;
    hours =
      view.workingMinutes === null ? (
        <span className="text-muted-foreground">Deine Stunden von heute siehst du in der Zeiterfassung.</span>
      ) : (
        <span className="tabular-nums text-muted-foreground">
          {view.asOf ? `Heute bis ${formatBerlinTime(view.asOf)} Uhr gearbeitet: ` : 'Heute gearbeitet: '}
          <span className="text-foreground">{formatDuration(view.workingMinutes)}</span>
        </span>
      );
  } else if (view.kind === 'loading') {
    status = <Skeleton className="h-4 w-36" />;
    hours = <Skeleton className="h-4 w-44" />;
  } else {
    // The clock dock shows the failure and its retry; one failure gets one surface.
    status = <span className="text-muted-foreground">Die Uhr ist gerade nicht erreichbar.</span>;
    hours = <span className="text-muted-foreground">Deine Stunden siehst du in der Zeiterfassung.</span>;
  }
  return (
    <div className="min-w-0 space-y-1 text-sm">
      <div className="flex min-h-5 items-center">{status}</div>
      <div className="flex min-h-5 items-center">{hours}</div>
    </div>
  );
}

/** The clock part, linking to the Zeiterfassung; `children` are its `clockLines`. */
export function WorkerStartClock({ children }: { children: ReactNode }): ReactElement {
  return (
    <StartSection kind="clock" title="Zeiterfassung">
      <Button asChild {...CLOCK_LINK}>
        <Link href="/zeiterfassung" prefetch={false} data-testid="worker-start-clock">
          {children}
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Link>
      </Button>
    </StartSection>
  );
}

export function WorkerStartTasks({ count }: { count: number }): ReactElement {
  return (
    <StartSection kind="tasks" title="Für dich" count={count > 0 ? `${count} offen` : undefined}>
      <div className="border-t">
        <Button asChild {...TASK_LINK}>
          <Link href="/aufgaben" prefetch={false} data-testid="worker-start-tasks">
            <ListChecks className="size-4" aria-hidden="true" />
            <span className="flex-1 text-left">Alle Aufgaben</span>
            <ChevronRight className="size-4" aria-hidden="true" />
          </Link>
        </Button>
      </div>
    </StartSection>
  );
}
