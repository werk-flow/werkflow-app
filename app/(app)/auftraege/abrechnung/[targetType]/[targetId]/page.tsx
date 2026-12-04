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
      {/* A use, a return, a step with material elsewhere, recorded time, a decided Zeitkorrektur or a Nachtrag's
          step or Annahme (which touches its Nachweis) reads the review again, also after a failed read. */}
      <LiveRouteRefresh
        tables={[
          'job_material_lines',
          'time_entries',
          'time_segments',
          'time_correction_requests',
          'work_artifacts',
        ]}
      />
      <BillingReviewPage result={result} />
    </>
  );
}
