import {
  OFFICE_START_PANE_LABELS,
  OFFICE_START_SWITCH_CLASS,
  OfficeStartFrame,
} from '@/components/dashboard/office-start-frame';
import { KalenderPageSkeleton } from '@/components/loading-states/kalender-page-skeleton';
import { OnCallNowSkeleton } from '@/components/loading-states/on-call-now-skeleton';
import { OfficeStartSkeleton } from '@/components/loading-states/office-start-skeleton';
import { PageShell } from '@/components/shared/page-shell';
import { TabStripSkeleton } from '@/components/ui/tab-strip-skeleton';

/** The office's start page while it loads: the calendar's skeleton with the task sections' beside it. */
export function OfficeStartPageSkeleton() {
  return (
    <PageShell>
      <OfficeStartFrame
        pane="calendar"
        switcher={
          <TabStripSkeleton
            labels={Object.values(OFFICE_START_PANE_LABELS)}
            className={OFFICE_START_SWITCH_CLASS}
          />
        }
        calendar={<KalenderPageSkeleton embedded />}
        tasks={
          <div className="mx-auto max-w-3xl space-y-6">
            <OnCallNowSkeleton />
            <OfficeStartSkeleton />
          </div>
        }
      />
    </PageShell>
  );
}
