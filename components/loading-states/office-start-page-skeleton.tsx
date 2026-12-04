import { OfficeStartFrame } from '@/components/dashboard/office-start-frame';
import { KalenderPageSkeleton } from '@/components/loading-states/kalender-page-skeleton';
import { OfficeStartSkeleton } from '@/components/loading-states/office-start-skeleton';
import { PageShell } from '@/components/shared/page-shell';
import { Skeleton } from '@/components/ui/skeleton';

/** The office's start page while it loads: the calendar's skeleton with the task sections' beside it. */
export function OfficeStartPageSkeleton() {
  return (
    <PageShell>
      <OfficeStartFrame
        pane="calendar"
        switcher={<Skeleton className="h-11 w-52 sm:h-9" />}
        calendar={<KalenderPageSkeleton embedded />}
        tasks={<OfficeStartSkeleton />}
      />
    </PageShell>
  );
}
