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
import { useGroupRead } from '@/hooks/use-group-read';
import { useHydrated } from '@/hooks/use-hydrated';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { jobListHref } from '@/lib/jobs/list-page';
import { cn } from '@/lib/utils';
import {
  CalendarPanelSkeleton,
  PREVIEW_CARD_CONTENT,
  PREVIEW_TITLE,
  previewCard,
  previewGrid,
  UndatedFrame,
  WIDE_QUEUE_ROW,
  type UndatedLayout,
} from './calendar-undated-skeleton';

const Planning = lazyDialog(() =>
  import('@/components/ki/ki-planning-dialog').then((m) => m.KiPlanningDialog),
);
const allJobs = jobListHref({ active: { undated: true, entryType: 'jobs' } });

export type UndatedJobs = {
  total: number;
  jobs: { id: string; title: string; customer: string | null; location: string | null }[];
};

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

function UndatedCards({
  jobs,
  layout,
  onPlan,
}: {
  jobs: UndatedJobs['jobs'];
  layout: UndatedLayout;
  onPlan?: ((id: string) => void) | undefined;
}) {
  const hydrated = useHydrated();
  return (
    <div className={previewGrid(layout)}>
      {jobs.slice(0, layout === 'rail' ? 6 : 4).map((job, index) => {
        const place = [job.customer, job.location].filter(Boolean).join(' · ');
        const label = [job.title, place].filter(Boolean).join(', ');
        return (
          <PlainButton
            key={job.id}
            disabled={!hydrated || !onPlan}
            className={cn(previewCard(layout, index), 'text-left hover:bg-hover')}
            aria-label={`Einplanen: ${label}`}
            title={label}
            onFocus={Planning.preload}
            onPointerEnter={Planning.preload}
            onClick={() => onPlan?.(job.id)}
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

/** The server can show the jobs in each responsive slot before the pane is measured.
 * Only the live queue owns a realtime subscription, planning actions and a dialog. */
export function UndatedPreview({
  layout,
  data,
  actions = <CalendarPanelSkeleton />,
  visible = true,
  onPlan,
}: {
  layout: UndatedLayout;
  data: UndatedJobs | null;
  actions?: ReactNode;
  visible?: boolean;
  onPlan?: ((id: string) => void) | undefined;
}) {
  const { shown, stale } = useGroupRead(data);
  const region = useRef<HTMLElement>(null);
  if (!visible) return actions;
  function retry() {
    // Keep focus in the queue when its retry disappears, including an empty result.
    region.current?.focus({ preventScroll: true });
    return stale.onRetry();
  }
  return (
    <UndatedFrame
      ref={region}
      layout={layout}
      actions={actions}
      heading={
        <>
          <Marker name="undated">Ohne Termin</Marker>
          {data && <span className="text-muted-foreground tabular-nums">{data.total}</span>}
        </>
      }
      link={data && undatedLink(data.total)}
    >
      {shown ? (
        <StaleRegion
          stale={stale.stale}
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
          className={layout === 'row' ? cn('items-center py-0 *:gap-1.5', WIDE_QUEUE_ROW) : undefined}
          title="Aufträge ohne Termin konnten nicht geladen werden"
          onRetry={retry}
        />
      )}
    </UndatedFrame>
  );
}

/** Mounted inside the calendar keyed by organization, user and role. Keep both panel controls live on failure. */
export function CalendarUndated({
  data,
  layout = 'row',
  visible = true,
  onPlanned,
  children,
}: {
  data: UndatedJobs | null | undefined;
  layout?: UndatedLayout | undefined;
  visible?: boolean;
  onPlanned: () => void;
  children: ReactNode;
}) {
  const refresh = useRealtimeRouterRefresh({
    tables: ['jobs', 'clients', 'job_assignments', 'projects', 'work_blockers'],
    enabled: data !== undefined,
  });
  const [jobId, setJobId] = useState<string | null>(null);
  if (data === undefined) return children;
  return (
    <>
      <UndatedPreview visible={visible} layout={layout} data={data} actions={children} onPlan={setJobId} />
      {visible && jobId && (
        <Planning.Dialog
          open
          jobId={jobId}
          onOpenChange={(open) => {
            if (!open) setJobId(null);
          }}
          onSaved={() => {
            setJobId(null);
            onPlanned();
            refresh();
          }}
        />
      )}
    </>
  );
}
