import { ListFigures } from '@/components/shared/list-figures';
import { PageHeaderActions } from '@/components/shared/page-action';
import { Skeleton } from '@/components/ui/skeleton';
import type { JobListPages } from '@/lib/jobs/list-page';

type Figures = {
  active: JobListPages['active'];
  undated: number;
  planHref: string;
  interruptedHref: string;
};

export function WorkListFigures({ figures }: { figures: Figures | null }) {
  const counts = figures?.active.statusCounts;
  return (
    <>
      <PageHeaderActions>
        {figures ? (
          <>
            {figures.active.sectionTotal} Aufträge und Projekte
            <span className="hidden md:inline">
              {' '}
              · {figures.undated} ohne Termin · {counts?.in_progress} in Ausführung
            </span>
          </>
        ) : (
          <Skeleton className="h-5 w-24" />
        )}
      </PageHeaderActions>
      <div data-pattern-region="figures" className="mb-4.5 sm:mb-6">
        <ListFigures
          loading={!figures}
          items={[
            {
              label: 'ohne Termin',
              value: figures?.undated ?? 0,
              family: 'waiting',
              action: { label: 'Planen', href: figures?.planHref ?? '' },
            },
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
      </div>
    </>
  );
}
