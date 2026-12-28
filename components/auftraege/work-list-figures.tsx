import { ListFigures } from '@/components/shared/list-figures';
import { PageHeaderActions } from '@/components/shared/page-action';
import { Skeleton } from '@/components/ui/skeleton';
import type { JobListPages } from '@/lib/jobs/list-page';

type Figures = {
  counts: JobListPages['active']['statusCounts'];
  interruptedHref: string;
};

/** The counts cover all assigned entries, independently of the search and page. */
export function WorkListFigures({ figures }: { figures: Figures | null }) {
  const counts = figures?.counts;
  return (
    <>
      <PageHeaderActions>
        {counts ? (
          <>
            {counts.alle === 1 ? '1 Eintrag' : `${counts.alle} Einträge`}
            <span className="hidden md:inline"> · {counts.in_progress} in Ausführung</span>
          </>
        ) : (
          <Skeleton className="h-5 w-24" />
        )}
      </PageHeaderActions>
      <ListFigures
        loading={!figures}
        items={[
          {
            label: 'unterbrochen',
            value: counts?.interrupted ?? 0,
            family: 'waiting',
            action: { label: 'Ansehen', href: figures?.interruptedHref ?? '' },
          },
          {
            label: 'in Ausführung',
            value: counts?.in_progress ?? 0,
            family: 'running',
            action: { label: 'Im Kalender', href: '/kalender' },
          },
        ]}
      />
    </>
  );
}
