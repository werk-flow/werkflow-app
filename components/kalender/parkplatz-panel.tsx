'use client';

import { useEffect, useRef } from 'react';
import { Briefcase, CalendarPlus, ExternalLink, NotebookPen, Send, X } from 'lucide-react';
import Link from 'next/link';
import { SectionTitle } from '@/components/shared/section-title';
import { Skeleton } from '@/components/ui/skeleton';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { cn } from '@/lib/utils';
import type { CalendarJob } from '@/lib/jobs/types';
import { PARKING_REASON_LABELS, type JobParkingContext } from '@/lib/parking/types';
import { formatRefusalDate } from '@/lib/calendar/messages';
import { useCalendarDrag } from './drag-engine/drag-engine';
import { CALENDAR_LAYER_CLASS } from './surface/layers';
import { jobPriorityMark } from '@/components/auftraege/job-priority';
import { Badge } from '@/components/ui/badge';

interface ParkplatzPanelProps {
  jobs: CalendarJob[];
  loading: boolean;
  error: React.ReactElement | null;
  onClose: () => void;
  memberNames: Record<string, string>;
  /** null until the first successful load, so a missing context stays distinguishable. */
  parkingContexts: ReadonlyMap<string, JobParkingContext> | null;
  onEditContext: (job: CalendarJob) => void;
  onDispatchJob: (job: CalendarJob) => void;
  /** Keyboard alternative to the drag: the schedule dialog for this parked job. */
  onScheduleJob: (job: CalendarJob) => void;
}

/** Who the parked job is assigned to: three names, then the count of the rest. */
function ParkplatzCardAssignees({
  job,
  memberNames,
}: Pick<ParkplatzPanelProps, 'memberNames'> & { job: CalendarJob }): React.JSX.Element | null {
  // Hidden while empty: parked work needs no person yet.
  if (job.assignedUserIds.length === 0) return null;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1">
      {job.assignedUserIds.slice(0, 3).map((userId) => (
        <Badge
          key={userId}
          variant="plain"
          className="block max-w-[100px] truncate border-0 px-1.5 font-normal"
        >
          {memberNames[userId] ?? 'Mitarbeiter'}
        </Badge>
      ))}
      {job.assignedUserIds.length > 3 && (
        <span className="text-xs text-muted-foreground">+{job.assignedUserIds.length - 3}</span>
      )}
    </div>
  );
}

/** Why the job is parked, who owns it and when it comes back; an old row says the context is missing. */
function ParkplatzCardContext({ context }: { context: JobParkingContext | null }): React.JSX.Element {
  return (
    <div className="mt-1.5 space-y-0.5" data-parking-context={context ? 'set' : 'missing'}>
      {context ? (
        <>
          <p className="text-xs text-muted-foreground">
            {PARKING_REASON_LABELS[context.reason]}
            {context.note ? ` · ${context.note}` : ''}
          </p>
          {(context.responsibleName || context.nextReviewDate) && (
            <p className="text-xs tabular-nums text-muted-foreground">
              {context.responsibleName ? `Zuständig: ${context.responsibleName}` : ''}
              {context.responsibleName && context.nextReviewDate ? ' · ' : ''}
              {context.nextReviewDate ? `Wiedervorlage: ${formatRefusalDate(context.nextReviewDate)}` : ''}
            </p>
          )}
        </>
      ) : (
        <p className="text-xs italic text-muted-foreground">Kontext fehlt (Altbestand)</p>
      )}
    </div>
  );
}

type ParkplatzCardActionProps = Pick<
  ParkplatzPanelProps,
  'onEditContext' | 'onDispatchJob' | 'onScheduleJob'
> & {
  job: CalendarJob;
  context: JobParkingContext | null;
};

/** The card's keyboard path: schedule it, edit its context, send its dispatch. */
function ParkplatzCardActions({
  job,
  context,
  onEditContext,
  onDispatchJob,
  onScheduleJob,
}: ParkplatzCardActionProps): React.JSX.Element {
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {context && (
        <Button
          variant="ghost"
          size="sm"
          aria-label={`${job.title} einplanen`}
          onClick={() => onScheduleJob(job)}
        >
          <CalendarPlus aria-hidden="true" />
          Einplanen am …
        </Button>
      )}
      <Button
        variant="ghost"
        size="sm"
        aria-label={`Parkplatz-Kontext für ${job.title} ${context ? 'bearbeiten' : 'ergänzen'}`}
        onClick={() => onEditContext(job)}
      >
        <NotebookPen aria-hidden="true" />
        {context ? 'Kontext bearbeiten' : 'Kontext ergänzen'}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        aria-label={`Einsatz für ${job.title} senden`}
        onClick={() => onDispatchJob(job)}
      >
        <Send aria-hidden="true" />
        Einsatz senden
      </Button>
    </div>
  );
}

/** One parked job: a drag source whose buttons and link keep their own press. */
function ParkplatzCard({
  job,
  context,
  showContext,
  memberNames,
  startDrag,
  onEditContext,
  onDispatchJob,
  onScheduleJob,
}: ParkplatzCardActionProps &
  Pick<ParkplatzPanelProps, 'memberNames'> & {
    showContext: boolean;
    startDrag: ReturnType<typeof useCalendarDrag>['startDrag'];
  }): React.JSX.Element {
  return (
    <div
      data-parkplatz-card=""
      data-job-id={job.id}
      className="cursor-grab py-3 wrap-anywhere active:cursor-grabbing"
      onPointerDown={(event) => {
        // In read-only mode the engine's lock notice answers the press; the card stays put.
        if (event.target instanceof Element && event.target.closest('a, button')) return;
        const rect = event.currentTarget.getBoundingClientRect();
        startDrag(event, {
          payload: { kind: 'parked', job },
          ghost: {
            label: job.title,
            secondary: job.clientName ?? undefined,
            width: 220,
            height: 40,
          },
          pointerOffset: {
            x: Math.min(event.clientX - rect.left, 220),
            y: Math.min(event.clientY - rect.top, 40),
          },
        });
      }}
    >
      <div className="flex items-start gap-1.5">
        <Briefcase className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{job.title}</p>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {job.jobNumber && <span>{job.jobNumber}</span>}
            {jobPriorityMark(job.priority, { size: 'xs' })}
          </div>
          {job.clientName && <p className="text-xs text-muted-foreground">{job.clientName}</p>}
        </div>
        {job.jobNumber && (
          <Button
            variant="ghost"
            size="icon"
            asChild
            label={`Auftragsdetails für ${job.title} öffnen`}
            title="Auftragsdetails öffnen"
          >
            <Link href={`/auftraege/${job.jobNumber}`}>
              <ExternalLink aria-hidden />
            </Link>
          </Button>
        )}
      </div>
      <ParkplatzCardAssignees job={job} memberNames={memberNames} />
      {showContext && <ParkplatzCardContext context={context} />}
      <ParkplatzCardActions
        job={job}
        context={context}
        onEditContext={onEditContext}
        onDispatchJob={onDispatchJob}
        onScheduleJob={onScheduleJob}
      />
    </div>
  );
}

function ParkingRowsLoading() {
  return [0, 1, 2].map((key) => (
    <div key={key} className="py-3" aria-hidden>
      <div className="flex items-start gap-1.5">
        <Skeleton className="mt-0.5 size-4 shrink-0" />
        <div className="min-w-0 flex-1">
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="my-0.5 h-3 w-1/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
        <IconButtonSkeleton />
      </div>
      <Skeleton className="mt-1.5 h-5 w-20" />
      <Skeleton className="mt-1.5 h-4 w-2/3" />
      <Skeleton className="mt-0.5 h-4 w-full" />
      <div className="mt-2 flex flex-wrap gap-1.5">
        <ButtonSkeleton variant="ghost" size="sm">
          <CalendarPlus />
          Einplanen am …
        </ButtonSkeleton>
        <ButtonSkeleton variant="ghost" size="sm">
          <NotebookPen />
          Kontext bearbeiten
        </ButtonSkeleton>
        <ButtonSkeleton variant="ghost" size="sm">
          <Send />
          Einsatz senden
        </ButtonSkeleton>
      </div>
    </div>
  ));
}

function useParkingPanel(onClose: () => void, error: ParkplatzPanelProps['error']) {
  const panelRef = useRef<HTMLDivElement>(null);
  const { registerDropZone, startDrag } = useCalendarDrag();

  useEffect(() => {
    const element = panelRef.current;
    if (!element || error) return;
    return registerDropZone({ zone: 'parkplatz', element });
  }, [registerDropZone, error]);

  useEffect(() => {
    const toggle = document.querySelector<HTMLButtonElement>('[data-parkplatz-zone]');
    panelRef.current?.focus();
    return () => toggle?.focus();
  }, []);

  useEffect(() => {
    // Escape closes the panel unless a dialog above it owns the key, or its page hides it
    // (the office start's tasks pane).
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !document.querySelector('[role="dialog"]') &&
        panelRef.current?.getClientRects().length
      )
        onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return { panelRef, startDrag };
}

/**
 * The Parkplatz on the shared engine (P1-24a): every card is a drag source
 * whose buttons carry the keyboard path, the panel is a drop zone, and „Einplanen am …"
 * is the keyboard route back onto the calendar. On a desktop the panel sits
 * beside the calendar and narrows it, so every column stays a drop target;
 * on a phone it covers the list.
 */
export function ParkplatzPanel({
  jobs,
  loading,
  error,
  onClose,
  memberNames,
  parkingContexts,
  ...actions
}: ParkplatzPanelProps) {
  const { panelRef, startDrag } = useParkingPanel(onClose, error);
  return (
    <aside
      ref={panelRef}
      data-parkplatz-panel=""
      aria-label="Parkplatz"
      tabIndex={-1}
      className={cn(
        'flex w-96 max-w-full outline-none shrink-0 flex-col border-l bg-background animate-in slide-in-from-right duration-200 max-sm:fixed max-sm:inset-y-0 max-sm:right-0 max-sm:shadow-pop',
        CALENDAR_LAYER_CLASS.panel,
      )}
    >
      <div className="flex h-12 shrink-0 items-center justify-between border-b px-4">
        <div className="flex items-baseline gap-2.5">
          <SectionTitle as="h2" className="text-foreground">
            Parkplatz
          </SectionTitle>
          {loading ? (
            <Skeleton className="h-4 w-12" />
          ) : (
            !error && <span className="text-action tabular-nums text-muted-foreground">{jobs.length}</span>
          )}
        </div>
        <Button variant="ghost" size="icon" label="Parkplatz schließen" onClick={onClose}>
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>

      {error}
      {/* The bottom clearance keeps the last card's actions free of the clock button, which floats over the panel. */}
      <div
        inert={!!error}
        aria-busy={loading}
        className={cn('flex-1 divide-y overflow-y-auto px-4 pb-24', error && 'opacity-60')}
      >
        {loading ? (
          <ParkingRowsLoading />
        ) : !error && jobs.length === 0 ? (
          <EmptyState
            className="pt-4"
            title="Noch keine geparkten Aufträge"
            reason="Geparkt ist, was du bewusst noch nicht einplanst."
            nextStep="Ziehe Aufträge hierher, um sie zu parken."
          />
        ) : (
          jobs.map((job) => (
            <ParkplatzCard
              key={job.id}
              job={job}
              context={parkingContexts?.get(job.jobId ?? job.id) ?? null}
              showContext={Boolean(parkingContexts)}
              memberNames={memberNames}
              startDrag={startDrag}
              {...actions}
            />
          ))
        )}
      </div>
    </aside>
  );
}
