import type { ReactElement } from 'react';
import { redirect } from 'next/navigation';

import type { ActionFailure } from '@/lib/action-result';
import type { BillingReview } from '@/lib/orders/billing-types';
import { KeptBillingReview } from './kept-billing-review';

// The review is not there for this caller: a bad route value, a missing work,
// a role below Büro, or no session or organization.
const REVIEW_ABSENT_CODES: ReadonlySet<string> = new Set([
  'invalid_input',
  'work_not_found',
  'not_authorized',
  'not_authenticated',
  'no_active_org',
]);

/**
 * „Abrechnung prüfen“ of a job or project. A refresh that fails renders the same content without a
 * review, so the loaded page and what the office typed stay; a lost right leaves the page.
 */
export function BillingReviewPage({
  result,
}: {
  result: { success: true; review: BillingReview } | ActionFailure;
}): ReactElement {
  if (!result.success && REVIEW_ABSENT_CODES.has(result.error)) redirect('/auftraege');
  return <KeptBillingReview review={result.success ? result.review : null} />;
}
