import type { ReactElement } from 'react';
import { redirect } from 'next/navigation';

import { RecordPage } from '@/components/shared/record-page';
import type { ActionFailure } from '@/lib/action-result';
import type { BillingReview } from '@/lib/orders/billing-types';
import { BillingReviewContent } from './billing-review-content';

// The review is not there for this caller: a bad route value, a missing work,
// a role below Büro, or no session or organization.
const REVIEW_ABSENT_CODES: ReadonlySet<string> = new Set([
  'invalid_input',
  'work_not_found',
  'not_authorized',
  'not_authenticated',
  'no_active_org',
]);

/** „Abrechnung prüfen“ of a job or project, or its failed read with the way back and a retry. */
export function BillingReviewPage({
  result,
}: {
  result: { success: true; review: BillingReview } | ActionFailure;
}): ReactElement {
  if (result.success) return <BillingReviewContent review={result.review} />;
  if (REVIEW_ABSENT_CODES.has(result.error)) redirect('/auftraege');
  return (
    <RecordPage
      variant="standard"
      back={{ label: 'Aufträge', href: '/auftraege' }}
      number="Abrechnung prüfen"
      state={{ kind: 'failed', message: 'Die Abrechnung konnte nicht geladen werden' }}
    />
  );
}
