import { redirect } from 'next/navigation';

import { BillingReviewPage } from '@/components/auftraege/billing/billing-review-page';
import { LiveRouteRefresh } from '@/components/shared/live-route-refresh';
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
  return (
    <>
      {/* Material, time, Nachträge, charging bases, offer conversions, the customer and every billing
          step (billing steps and Nachtrag decisions touch billing_review_signals) refresh the review. */}
      <LiveRouteRefresh
        tables={[
          'billing_review_signals',
          'job_material_lines',
          'time_entries',
          'time_segments',
          'time_correction_requests',
          'jobs',
          'projects',
          'clients',
          'work_artifacts',
        ]}
      />
      <BillingReviewPage result={result} />
    </>
  );
}
