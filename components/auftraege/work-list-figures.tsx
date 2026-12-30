import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';
import { UNDATED_COUNT_FAILED } from './work-list-copy';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { memo } from 'react';
import { ListFigures } from '@/components/shared/list-figures';
import { PageHeaderActions } from '@/components/shared/page-action';
import { JobListSummary, JobListSummarySkeleton } from './list/job-list-frame';

export type OfficeList = {
  organizationId: string;
  undated: number | 'load_failed';
  planHref: string;
};

function UndatedCount({ office }: { office: OfficeList }) {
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
    </>
  );
}

type WorkListFiguresProps =
  | {
      loading?: never;
      office?: OfficeList | undefined;
      total: number;
      running: number;
      interrupted: number;
      interruptedHref: string;
    }
  | {
      loading: true;
      office: boolean;
      total?: never;
      running?: never;
      interrupted?: never;
      interruptedHref?: never;
    };

/**
 * The counts cover all active entries, independently of the search and page.
 * Plain values and `memo` keep them still while the list draws again on the way to a job (`lab.field.job-open`).
 */
export const WorkListFigures = memo(function WorkListFigures({
  loading,
  office,
  total = 0,
  running = 0,
  interrupted = 0,
  interruptedHref = '',
}: WorkListFiguresProps) {
  const undated = !loading && typeof office?.undated === 'number' ? office.undated : undefined;
  const first = (loading ? office : undated !== undefined)
    ? [
        {
          label: 'ohne Termin',
          value: undated ?? '–',
          family: 'waiting' as const,
          action: { label: 'Planen', href: loading ? '' : (office?.planHref ?? '') },
        },
      ]
    : [];
  return (
    <>
      {!loading && office && <UndatedCount office={office} />}
      <PageHeaderActions>
        {loading ? (
          <JobListSummarySkeleton />
        ) : (
          <JobListSummary
            total={total === 1 ? '1 Eintrag' : `${total} Einträge`}
            running={running}
            undated={undated}
          />
        )}
      </PageHeaderActions>
      <ListFigures
        loading={!!loading}
        items={[
          ...first,
          {
            label: 'unterbrochen',
            value: interrupted,
            family: 'waiting',
            action: { label: 'Ansehen', href: interruptedHref },
          },
          {
            label: 'in Ausführung',
            value: running,
            family: 'running',
            action: { label: 'Im Kalender', href: '/kalender', onIntent: true },
          },
        ]}
      />
    </>
  );
});
