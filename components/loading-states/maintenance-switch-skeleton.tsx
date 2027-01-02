'use client';

import { useSearchParams } from 'next/navigation';

import { MaintenanceVisitsSection } from '@/components/service/maintenance-page-parts';
import {
  MaintenanceRowsSkeleton,
  PAGER_LINE,
  TWO_LINES,
  type MaintenanceColumn,
} from '@/components/service/maintenance-rows';
import { MAINTENANCE_PLAN_ACTION, SERVICE_NAV_ITEMS } from '@/components/service/service-navigation';
import { ServiceReportListSkeleton } from '@/components/service/service-report-list-skeleton';
import { ListFilterSheetSkeleton } from '@/components/shared/list-filter-buttons';
import { ListEndControl } from '@/components/shared/list-result-frame';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { TabStripSkeleton } from '@/components/ui/tab-strip-skeleton';
import { MAINTENANCE_DUE_FILTER_PARAM } from '@/lib/maintenance/workspace-page';

// The Wartung page while the organization switches. It draws the parts of `MaintenancePageSkeleton` without
// the list frame: a second on-demand loader of that frame makes the bundler split it, and a field worker's
// start then fetches one more script. „an organization switch draws the parts of the loading page in their
// places“ (tests/ui-contracts/maintenance-page.spec.ts) keeps the two alike.

const CREATE_VISIT = (
  <ButtonSkeleton size="sm" variant="outline">
    Auftrag anlegen
  </ButtonSkeleton>
);

const COLUMNS: readonly MaintenanceColumn[] = [
  {
    id: 'due',
    header: 'Fälligkeit',
    className: 'max-w-0',
    width: '10rem',
    // The date with the status pill below it.
    skeleton: <Skeleton className="mb-1.5 h-11 w-24" />,
  },
  { id: 'plan', header: 'Plan & Anlage', className: 'max-w-0', skeleton: TWO_LINES },
  { id: 'client', header: 'Kunde & Auftrag', className: 'max-w-0', skeleton: TWO_LINES },
  { id: 'action', header: 'Aktion', className: 'max-w-0', width: '17.5rem', skeleton: CREATE_VISIT },
];

const CREATE_PLAN = (
  <>
    <svg />
    {MAINTENANCE_PLAN_ACTION}
  </>
);

function FiguresPlaceholder() {
  return (
    <div
      data-pattern-region="figures"
      className="mb-4.5 grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-border sm:mb-6 md:flex"
    >
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="flex-1 bg-panel px-3.5 py-3 text-action leading-normal md:px-4">
          <Skeleton className="h-8 w-8" />
          <Skeleton className="mt-0.5 w-16">&nbsp;</Skeleton>
          <Skeleton className="mt-1.5 w-16">&nbsp;</Skeleton>
        </div>
      ))}
    </div>
  );
}

/** The search with the phone's filter button, the tabs, and the wider page's filters. */
function ToolbarPlaceholder({ narrowed }: { narrowed: boolean }) {
  return (
    <>
      <div className="list-tools mb-1 flex flex-col gap-1 sm:mb-3 sm:items-end sm:gap-6 xl:flex-row">
        <div data-pattern-region="tools" className="flex items-center gap-2">
          <Skeleton className="h-11 flex-1 sm:h-9 sm:w-70 sm:flex-none" />
          <div className="md:hidden">
            <ListFilterSheetSkeleton count={narrowed ? 1 : 0} />
          </div>
        </div>
        <div data-pattern-region="tabs" className="w-full min-w-0 sm:order-first sm:flex-1">
          <TabStripSkeleton count={4} />
        </div>
      </div>
      <div data-pattern-region="filters" className="mb-3.5 hidden gap-1 md:flex">
        <ButtonSkeleton size="sm">Alle</ButtonSkeleton>
        <ButtonSkeleton size="sm">Überfällig</ButtonSkeleton>
      </div>
      {narrowed && (
        <div className="my-3 md:hidden">
          <ButtonSkeleton size="sm">Fälligkeit: Überfällig</ButtonSkeleton>
        </div>
      )}
    </>
  );
}

export function MaintenanceSwitchSkeleton() {
  const narrowed = useSearchParams().has(MAINTENANCE_DUE_FILTER_PARAM);
  return (
    <PageShell pattern="list-page">
      <PageHeader
        pattern="list-page"
        title="Service"
        nav={<TabStripSkeleton count={SERVICE_NAV_ITEMS.length} />}
        subtitle={
          <div className="flex items-center justify-between">
            <Skeleton className="h-5 w-24" />
            <div className="flex h-5 items-center md:hidden">
              <ListEndControl>
                <IconButtonSkeleton />
              </ListEndControl>
            </div>
          </div>
        }
        actions={
          <>
            <IconButtonSkeleton />
            <div
              data-pattern-region="primary"
              className="-m-1 overflow-hidden p-1 sm:[scrollbar-gutter:stable]"
            >
              <ButtonSkeleton>{CREATE_PLAN}</ButtonSkeleton>
            </div>
          </>
        }
      />
      <PageBody>
        <div className="list-split">
          <div className="min-w-0 2xl:pr-7">
            <FiguresPlaceholder />
            <ToolbarPlaceholder narrowed={narrowed} />
            <div data-pattern-region="results">
              <span role="status" className="sr-only">
                Wartung wird geladen.
              </span>
              <div aria-hidden="true">
                <MaintenanceRowsSkeleton columns={COLUMNS} rows={6} action={CREATE_VISIT} />
              </div>
              {PAGER_LINE}
            </div>
          </div>
          <aside data-pattern-region="detail" className="hidden self-start border-l pt-1 pl-9 2xl:block">
            <Skeleton className="h-87 w-full" />
          </aside>
        </div>
        <MaintenanceVisitsSection>
          <ServiceReportListSkeleton />
        </MaintenanceVisitsSection>
      </PageBody>
      <div data-pattern-region="primary" className="shrink-0 border-t px-4 py-2.5 pb-3 md:hidden">
        <ButtonSkeleton size="form-submit" className="w-full">
          {CREATE_PLAN}
        </ButtonSkeleton>
      </div>
    </PageShell>
  );
}
