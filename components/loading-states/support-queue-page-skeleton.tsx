import { ListPageSkeleton } from '@/components/shared/list-page-frame';
import { SUPPORT_AREA, SUPPORT_QUEUE_TITLE } from '@/components/support/report-labels';
import {
  SUPPORT_QUEUE_PRIMARY,
  SupportQueueSkeleton,
  SupportQueueSummary,
} from '@/components/support/support-queue-columns';

/** Mirrors the queue page: its header, its primary action and the list's own skeleton. */
export function SupportQueuePageSkeleton() {
  return (
    <ListPageSkeleton
      eyebrow={SUPPORT_AREA}
      title={SUPPORT_QUEUE_TITLE}
      summary={<SupportQueueSummary />}
      primary={SUPPORT_QUEUE_PRIMARY}
    >
      <SupportQueueSkeleton />
    </ListPageSkeleton>
  );
}
