import { redirect } from 'next/navigation';

import { BillingReviewPage } from '@/components/auftraege/billing/billing-review-page';
import { LiveRouteRefresh } from '@/components/shared/live-route-refresh';
import { readInvoicedBillingPositions } from '@/lib/invoices/billing-position-reads';
import { readBillingReview } from '@/lib/orders/billing-reads';

export default async function BillingReviewRoute({
  params,
}: {
  params: Promise<{ targetType: string; targetId: string }>;
}) {
  const { targetType, targetId } = await params;
  const kind = targetType === 'auftrag' ? 'job' : targetType === 'projekt' ? 'project' : null;
  if (!kind) redirect('/auftraege');
  const work = { targetType: kind, targetId } as const;
  const [result, invoiced] = await Promise.all([readBillingReview(work), readInvoicedBillingPositions(work)]);
  return (
    <>
      {/* Material, time, Nachträge, charging bases, offer conversions, the customer, every
          billing step (billing steps and Nachtrag decisions touch billing_review_signals) and the steps'
          invoices refresh the review. */}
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
          'invoices',
        ]}
      />
      <BillingReviewPage result={result} invoiced={invoiced} />
    </>
  );
}
