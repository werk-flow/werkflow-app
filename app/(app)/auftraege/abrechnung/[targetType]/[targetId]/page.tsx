import { redirect } from 'next/navigation';

import { BillingReviewPage } from '@/components/auftraege/billing/billing-review-page';
import { readBillingReview } from '@/lib/orders/billing-reads';

export default async function BillingReviewRoute({
  params,
}: {
  params: Promise<{ targetType: string; targetId: string }>;
}) {
  const { targetType, targetId } = await params;
  const kind = targetType === 'auftrag' ? 'job' : targetType === 'projekt' ? 'project' : null;
  if (!kind) redirect('/auftraege');
  const result = await readBillingReview({ targetType: kind, targetId });
  return <BillingReviewPage result={result} />;
}
