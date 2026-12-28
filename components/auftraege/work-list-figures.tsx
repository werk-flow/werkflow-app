import type { ComponentProps } from 'react';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { ListFigures } from '@/components/shared/list-figures';
import { PageHeaderActions } from '@/components/shared/page-action';
import { JobListSummary, JobListSummarySkeleton } from './list/job-list-frame';
import type { JobListPages } from '@/lib/jobs/list-page';

export type OfficeList = {
 organizationId:string;
 undated:number|'load_failed';
 planHref:string;
};
type Figures = {
  office?:OfficeList|undefined;
  counts: JobListPages['active']['statusCounts'];
  interruptedHref: string;
};

/** The counts cover all active entries, independently of the search and page. */
export function WorkListFigures({ figures,office=false }: { figures: Figures | null; office?:boolean }) {
  const counts = figures?.counts;
  const undated=figures?.office?.undated;
  const first:ComponentProps<typeof ListFigures>['items']=office ? [{
      label:'ohne Termin',
      value:typeof undated==='number'?undated:'–',
      family:'waiting',
      action:{label:'Planen',href:figures?.office?.planHref??''}
  }]:[];
  return (
    <>
      <PageHeaderActions>
        {counts ? (
          <JobListSummary
            total={counts.alle === 1 ? '1 Eintrag' : `${counts.alle} Einträge`}
            running={counts.in_progress} undated={typeof undated==="number"?undated:undefined}
          />
        ) : (
          <JobListSummarySkeleton />
        )}
      </PageHeaderActions>
      {undated==="load_failed" && <RegionLoadError title="Aufträge ohne Termin konnten nicht gezählt werden" />}
      <ListFigures
        loading={!figures}
        items={[...first,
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
