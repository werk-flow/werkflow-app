'use client';

import { useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { StaleRegion } from '@/components/shared/stale-region';
import { Button, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Marker } from '@/components/ui/marker';
import { PlainButton } from '@/components/ui/plain-button';
import { SectionError } from '@/components/ui/section-error';
import { TextLink } from '@/components/ui/text-link';
import { useGroupRead } from '@/hooks/use-group-read';
import { useHydrated } from '@/hooks/use-hydrated';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { jobListHref } from '@/lib/jobs/list-page';
import { cn } from '@/lib/utils';
import {
  PREVIEW_CARD_CONTENT,
  previewCard,
  previewGrid,
  UndatedFrame,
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
      <TextLink className="no-underline" href={allJobs} prefetch={false}>
        {total === 1 ? 'Auftrag ansehen' : `Alle ${total} ansehen`}
      </TextLink>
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
  onPlan: (id: string) => void;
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
            disabled={!hydrated}
            className={cn(previewCard(layout, index), 'text-left hover:bg-hover')}
            aria-label={`Einplanen: ${label}`}
            title={label}
            onFocus={Planning.preload}
            onPointerEnter={Planning.preload}
            onClick={() => onPlan(job.id)}
          >
            <span className={PREVIEW_CARD_CONTENT}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-action font-semibold">{job.title}</span>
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
    </div>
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
  const { shown, stale } = useGroupRead(data ?? null);
  const refresh = useRealtimeRouterRefresh({
    tables: ['jobs', 'clients', 'job_assignments', 'projects', 'work_blockers'],
    enabled: data !== undefined,
  });
  const [jobId, setJobId] = useState<string | null>(null);
  if (!visible || data === undefined) return children;
  return (
    <>
      <UndatedFrame
        layout={layout}
        actions={children}
        heading={
          <>
            <Marker name="undated">Ohne Termin</Marker>
            {data && <span className="text-muted-foreground tabular-nums">{data.total}</span>}
          </>
        }
        link={data && undatedLink(data.total)}
      >
        {shown ? (
          <StaleRegion {...stale}>
            {shown.total ? (
              <UndatedCards jobs={shown.jobs} layout={layout} onPlan={setJobId} />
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
            className={layout === 'row' ? 'items-center py-0 *:gap-1.5 @3xl:[&>div]:flex' : undefined}
            title="Aufträge ohne Termin konnten nicht geladen werden"
            onRetry={stale.onRetry}
          />
        )}
      </UndatedFrame>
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
            refresh();
          }}
        />
      )}
    </>
  );
}
