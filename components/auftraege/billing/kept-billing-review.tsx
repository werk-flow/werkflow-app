'use client';

import { useState } from 'react';

import { RecordPage } from '@/components/shared/record-page';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import type { InvoicedBillingReview } from '@/lib/invoices/billing-step-lines';
import { BillingReviewContent } from './billing-review-content';

/**
 * The page over its refreshes. `review` is null when the route's read failed: a first read shows the
 * failure with a retry; after a loaded one, the last review stays with what the office typed.
 */
export function KeptBillingReview({ review }: { review: InvoicedBillingReview | null }) {
  const [shown, setShown] = useState(review);
  if (review && review !== shown) setShown(review);
  const { refresh } = useRouterRefresh();
  if (shown)
    return <BillingReviewContent review={shown} read={{ stale: !review, onRetry: async () => refresh() }} />;
  return (
    <RecordPage
      variant="standard"
      back={{ label: 'Aufträge', href: '/auftraege' }}
      number="Abrechnung prüfen"
      state={{ kind: 'failed', message: 'Die Abrechnung konnte nicht geladen werden' }}
    />
  );
}
