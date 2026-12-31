import { memo, useMemo } from 'react';
import { ListFigures } from '@/components/shared/list-figures';
import { PageHeaderActions } from '@/components/shared/page-action';
import { JobListSummary, JobListSummarySkeleton } from './list/job-list-frame';

type WorkListFiguresProps =
  | {
      loading?: never;
      office?: never;
      /** Only the office gets the count of work without a date, and the list to plan it. */
      undated: number | undefined;
      planHref: string | undefined;
      total: number;
      running: number;
      interrupted: number;
      interruptedHref: string;
    }
  | {
      loading: true;
      office: boolean;
      undated?: never;
      planHref?: never;
      total?: never;
      running?: never;
      interrupted?: never;
      interruptedHref?: never;
    };

const CALENDAR_ACTION = { label: 'Im Kalender', href: '/kalender', onIntent: true } as const;

/**
 * The counts cover all active entries, independently of the search and page.
 * Plain values and `memo` keep them still while the list draws again on the way to a job (`lab.field.job-open`).
 */
export const WorkListFigures = memo(function WorkListFigures({
  loading,
  office,
  undated,
  planHref = '',
  total = 0,
  running = 0,
  interrupted = 0,
  interruptedHref = '',
}: WorkListFiguresProps) {
  const plan = useMemo(() => ({ label: 'Planen', href: planHref }), [planHref]);
  const review = useMemo(() => ({ label: 'Ansehen', href: interruptedHref }), [interruptedHref]);
  const first = (loading ? office : undated !== undefined)
    ? [
        {
          label: 'ohne Termin',
          value: undated ?? '–',
          family: 'waiting' as const,
          action: plan,
        },
      ]
    : [];
  return (
    <>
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
            action: review,
          },
          {
            label: 'in Ausführung',
            value: running,
            family: 'running',
            action: CALENDAR_ACTION,
          },
        ]}
      />
    </>
  );
});
