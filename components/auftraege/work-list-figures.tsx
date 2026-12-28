import { memo } from 'react';
import { ListFigures } from '@/components/shared/list-figures';
import { PageHeaderActions } from '@/components/shared/page-action';
import { JobListSummary, JobListSummarySkeleton } from './list/job-list-frame';

type WorkListFiguresProps =
  | { loading?: never; total: number; running: number; interrupted: number; interruptedHref: string }
  | { loading: true; total?: never; running?: never; interrupted?: never; interruptedHref?: never };

/**
 * The counts cover all assigned entries, independently of the search and page.
 * Plain values and `memo` keep them still while the list draws again on the way to a job (`lab.field.job-open`).
 */
export const WorkListFigures = memo(function WorkListFigures({
  loading,
  total = 0,
  running = 0,
  interrupted = 0,
  interruptedHref = '',
}: WorkListFiguresProps) {
  return (
    <>
      <PageHeaderActions>
        {loading ? (
          <JobListSummarySkeleton />
        ) : (
          <JobListSummary total={total === 1 ? '1 Eintrag' : `${total} Einträge`} running={running} />
        )}
      </PageHeaderActions>
      <ListFigures
        loading={!!loading}
        items={[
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
