import { MountFallback } from '@/components/shared/mount-boundary';
import { BillingReviewSkeleton } from '@/components/loading-states/billing-review-skeleton';

export default function BillingReviewLoading() {
  return <MountFallback source="route">{<BillingReviewSkeleton />}</MountFallback>;
}
