import { Suspense } from 'react';
import { notFound } from 'next/navigation';

import { ProblemReportSignalsLive } from '@/components/problem-reports/problem-report-signals-live';
import { ListPage } from '@/components/shared/list-page';
import { ListRange } from '@/components/shared/list-pagination';
import {
  SUPPORT_AREA,
  SUPPORT_QUEUE_SUBTITLE,
  SUPPORT_QUEUE_TITLE,
} from '@/components/support/report-labels';
import { SupportQueue } from '@/components/support/support-queue';
import { SUPPORT_QUEUE_PRIMARY, SupportQueueSkeleton } from '@/components/support/support-queue-columns';
import { listSupportProblemReports } from '@/lib/problem-reports/support-actions';
import { isSupportRefusal } from '@/lib/problem-reports/support-messages';
import { parseSupportQueueQuery } from '@/lib/problem-reports/support-queue-query';
import { lastListPage } from '@/lib/ui/list-pagination';

type QueueSearchParams = Promise<Record<string, string | string[] | undefined>>;

// The queue reads per request through its action, which admits the caller as
// support itself.
async function readRequestedReports(searchParams: QueueSearchParams) {
  const query = parseSupportQueueQuery(await searchParams);
  return { query, result: await listSupportProblemReports(query) };
}

type Queue = ReturnType<typeof readRequestedReports>;

/** The count of a queue that fits on one page; the pager names it on every other. */
async function QueueRange({ queue }: { queue: Queue }) {
  const { query, result } = await queue;
  if (!result.success || result.page.total === 0) return null;
  if (query.page > 1 || lastListPage(result.page.total) > 1) return null;
  return <ListRange total={result.page.total} />;
}

async function QueueData({ queue }: { queue: Queue }) {
  const { query, result } = await queue;
  if (!result.success && isSupportRefusal(result.error)) notFound();
  return <SupportQueue page={result.success ? result.page : null} query={query} />;
}

export default function SupportQueuePage({ searchParams }: { searchParams: QueueSearchParams }) {
  const queue = readRequestedReports(searchParams);
  return (
    <ListPage
      eyebrow={SUPPORT_AREA}
      title={SUPPORT_QUEUE_TITLE}
      summary={
        <>
          {SUPPORT_QUEUE_SUBTITLE}{' '}
          <Suspense fallback={null}>
            <QueueRange queue={queue} />
          </Suspense>
        </>
      }
      primary={{ ...SUPPORT_QUEUE_PRIMARY, kind: 'link', href: '/support/aufnehmen' }}
    >
      {/* Outside the queue's read, so a later signal still reads a failed queue again. */}
      <ProblemReportSignalsLive />
      <Suspense fallback={<SupportQueueSkeleton />}>
        <QueueData queue={queue} />
      </Suspense>
    </ListPage>
  );
}
