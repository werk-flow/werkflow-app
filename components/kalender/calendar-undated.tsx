'use client';

import Link from 'next/link';
import { useRef, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { StaleRegion } from '@/components/shared/stale-region';
import { Button, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Marker } from '@/components/ui/marker';
import { PlainButton } from '@/components/ui/plain-button';
import { SectionError } from '@/components/ui/section-error';
import { useMediaQuery } from '@/hooks/use-media-query';
import { nextPlaces } from '@/lib/calendar/calendar-undated-places';
import type { UndatedJobs } from '@/lib/calendar/calendar-undated-read';
import { jobListHref } from '@/lib/jobs/list-page';
import { cn } from '@/lib/utils';
import {
  PREVIEW_CARD_CONTENT,
  PREVIEW_TITLE,
  previewCard,
  previewGrid,
  UndatedFrame,
  undatedPlaceholder,
  WIDE_QUEUE_ROW,
  type UndatedLayout,
} from './calendar-undated-skeleton';
import type { UndatedQueue } from './use-parking-data';

const Planning = lazyDialog(() =>
  import('@/components/ki/ki-planning-dialog').then((m) => m.KiPlanningDialog),
);
const allJobs = jobListHref({ active: { undated: true, entryType: 'jobs' } });

function undatedLink(total: number) {
  if (!total) return null;
  return (
    <Button variant="link" size="sm" className="px-0" asChild>
      <Link href={allJobs} prefetch={false}>
        {total === 1 ? 'Auftrag ansehen' : `Alle ${total} ansehen`}
      </Link>
    </Button>
  );
}

/** The list's order on every visit. While it stays open, a read moves no job that still shows. */
function usePlaces(jobs: UndatedJobs['jobs'], count: number) {
  const [placed, setPlaced] = useState({ jobs, count, order: jobs, earlier: jobs });
  if (placed.jobs !== jobs || placed.count !== count)
    setPlaced({ jobs, count, ...nextPlaces(placed, jobs, count) });
  return placed.order;
}

function UndatedCards({
  jobs: read,
  layout,
  onPlan,
}: {
  jobs: UndatedJobs['jobs'];
  layout: UndatedLayout;
  onPlan: (id: string) => void;
}) {
  // Below `md` the row hides all but two cards (previewCard).
  const wide = useMediaQuery('(min-width: 48rem)');
  const jobs = usePlaces(read, layout === 'rail' ? 6 : wide ? 4 : 2);
  return (
    <div className={previewGrid(layout)}>
      {jobs.slice(0, layout === 'rail' ? 6 : 4).map((job, index) => {
        const place = [job.customer, job.location].filter(Boolean).join(' · ');
        const label = [job.title, place].filter(Boolean).join(', ');
        return (
          <PlainButton
            key={job.id}
            className={cn(previewCard(layout, index), 'text-left hover:bg-hover')}
            aria-label={`Einplanen: ${label}`}
            title={label}
            onFocus={Planning.preload}
            onPointerEnter={Planning.preload}
            onClick={() => onPlan(job.id)}
          >
            <span className={PREVIEW_CARD_CONTENT}>
              <span className="min-w-0 flex-1">
                <span className={cn('block truncate font-semibold', PREVIEW_TITLE)}>{job.title}</span>
                <span className="block truncate text-xs text-muted-foreground">{place || '—'}</span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground md:hidden" aria-hidden />
              <span className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'max-md:hidden' })}>
                Einplanen
              </span>
            </span>
          </PlainButton>
        );
      })}
      {/* The wide row keeps four equal slots even with fewer jobs. */}
      {layout === 'row' &&
        Array.from({ length: Math.max(0, 4 - jobs.length) }, (_, index) => (
          <span
            key={index}
            aria-hidden
            className="hidden min-w-0 flex-1 px-2.5 border border-transparent @3xl:block"
          />
        ))}
    </div>
  );
}

const LINE_GAP = <span aria-hidden className="ml-1.5 hidden @3xl:block" />;

function UndatedPreview({
  layout,
  queue: { shown, failed, retry: readAgain },
  actions,
  onPlan,
}: {
  layout: UndatedLayout;
  queue: UndatedQueue;
  actions: ReactNode;
  onPlan: (id: string) => void;
}) {
  const current = failed ? null : shown;
  const region = useRef<HTMLElement>(null);
  function retry() {
    // Keep focus in the queue when its retry disappears, including an empty result.
    region.current?.focus({ preventScroll: true });
    return readAgain();
  }
  if (!shown && !failed)
    return <UndatedFrame ref={region} layout={layout} actions={actions} {...undatedPlaceholder(layout)} />;
  return (
    <UndatedFrame
      ref={region}
      layout={layout}
      actions={actions}
      heading={
        <>
          <Marker name="undated">Ohne Termin</Marker>
          {current && <span className="text-muted-foreground tabular-nums">{current.total}</span>}
        </>
      }
      link={current && undatedLink(current.total)}
    >
      {shown ? (
        <StaleRegion
          stale={failed}
          onRetry={retry}
          className={cn(layout === 'row' && shown.total > 0 && WIDE_QUEUE_ROW)}
        >
          {shown.total ? (
            <UndatedCards jobs={shown.jobs} layout={layout} onPlan={onPlan} />
          ) : (
            <EmptyState
              size={layout === 'rail' ? 'compact' : 'region'}
              className="py-0"
              title="Nichts einzuplanen"
              reason="Alle aktuellen Einzelaufträge haben einen Termin."
              done
            />
          )}
        </StaleRegion>
      ) : (
        <SectionError
          className={layout === 'row' ? cn('items-center py-0', WIDE_QUEUE_ROW) : undefined}
          title="Aufträge ohne Termin konnten nicht geladen werden"
          onRetry={retry}
        >
          {/* On one line, the sentence keeps its distance from the title and the retry. */}
          <span className="flex">
            {layout === 'row' && LINE_GAP}
            Alles andere kannst du weiter nutzen.
            {layout === 'row' && LINE_GAP}
          </span>
        </SectionError>
      )}
    </UndatedFrame>
  );
}

/** Keeps both panel controls live before the first answer and on failure. */
export function CalendarUndated({
  queue,
  layout = 'row',
  visible = true,
  onPlanned,
  children,
}: {
  queue: UndatedQueue | undefined;
  layout?: UndatedLayout | undefined;
  visible?: boolean;
  onPlanned: () => void;
  children: ReactNode;
}) {
  const [jobId, setJobId] = useState<string | null>(null);
  if (!queue || !visible) return children;
  return (
    <>
      <UndatedPreview layout={layout} queue={queue} actions={children} onPlan={setJobId} />
      {jobId && (
        <Planning.Dialog
          open
          jobId={jobId}
          onOpenChange={(open) => {
            if (!open) setJobId(null);
          }}
          onSaved={() => {
            setJobId(null);
            onPlanned();
          }}
        />
      )}
    </>
  );
}
