import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';
import { UNDATED_COUNT_FAILED } from './work-list-copy';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { ListFigures } from '@/components/shared/list-figures';
import { PageHeaderActions } from '@/components/shared/page-action';
import { JobListSummary, JobListSummarySkeleton } from './list/job-list-frame';
import type { JobListPages } from '@/lib/jobs/list-page';

export type OfficeList = {
  organizationId: string;
  undated: number | 'load_failed';
  planHref: string;
};
type Figures = {
  office?: OfficeList | undefined;
  counts: JobListPages['active']['statusCounts'];
  interruptedHref: string;
};

type Display = { figures: Figures; office?: never } | { figures: null; office: boolean };

export function WorkListFigures({ figures, office }: Display) {
  if (figures?.office) return <OfficeFigures figures={figures} office={figures.office} />;
  return <FigureStrip figures={figures} showUndated={Boolean(office)} />;
}

function OfficeFigures({ figures, office }: { figures: Figures; office: OfficeList }) {
  const { shown, stale } = useGroupRead(
    typeof office.undated === 'number' ? office.undated : null,
    office.organizationId,
  );
  return (
    <>
      {shown === null && <RegionLoadError title={UNDATED_COUNT_FAILED} />}
      {stale.stale && (
        <StaleRegion stale onRetry={stale.onRetry}>
          {shown} ohne Termin
        </StaleRegion>
      )}
      <FigureStrip figures={figures} showUndated={typeof office.undated === 'number'} />
    </>
  );
}

/** The counts cover all active entries, independently of the search and page. */
function FigureStrip({ figures, showUndated }: { figures: Figures | null; showUndated: boolean }) {
  const counts = figures?.counts;
  const current = figures?.office?.undated;
  const undated = typeof current === 'number' ? current : undefined;
  const first = showUndated
    ? [
        {
          label: 'ohne Termin',
          value: undated ?? '–',
          family: 'waiting' as const,
          action: { label: 'Planen', href: figures?.office?.planHref ?? '' },
        },
      ]
    : [];
  return (
    <>
      <PageHeaderActions>
        {counts ? (
          <JobListSummary
            total={counts.alle === 1 ? '1 Eintrag' : `${counts.alle} Einträge`}
            running={counts.in_progress}
            undated={undated}
          />
        ) : (
          <JobListSummarySkeleton />
        )}
      </PageHeaderActions>
      <ListFigures
        loading={!figures}
        items={[
          ...first,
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
