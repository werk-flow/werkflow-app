import type { ReactElement } from 'react';
import { redirect } from 'next/navigation';

import { DetailPageHeader } from '@/components/shared/detail-page-header';
import { LiveRouteRefresh } from '@/components/shared/live-route-refresh';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { EmptyState } from '@/components/ui/empty-state';
import { TextLink } from '@/components/ui/text-link';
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

/** „Abrechnung prüfen“ of a job or project: the review, the note for work without an order, or the failed read. */
export function BillingReviewPage({
  result,
}: {
  result: { success: true; review: BillingReview } | ActionFailure;
}): ReactElement {
  if (!result.success) {
    if (REVIEW_ABSENT_CODES.has(result.error)) redirect('/auftraege');
    return (
      <RegionLoadError title="Die Abrechnung konnte nicht geladen werden">
        Die Abrechnung ist gerade nicht erreichbar. Versuche es in einem Moment erneut.
      </RegionLoadError>
    );
  }
  const { review } = result;
  return (
    <PageShell className="bg-muted/20">
      <DetailPageHeader
        breadcrumbs={[
          { label: 'Aufträge', href: '/auftraege' },
          { label: review.work.number || review.work.title, href: review.work.href },
          { label: 'Abrechnung prüfen' },
        ]}
        title={review.work.title}
        subtitle={review.work.number ? `Abrechnung prüfen · ${review.work.number}` : 'Abrechnung prüfen'}
      />
      <PageBody maxWidth="wide">
        {/* Recorded time and an approved Zeitkorrektur read the approved time again. */}
        {review.orders.length > 0 && (
          <LiveRouteRefresh tables={['time_entries', 'time_segments', 'time_correction_requests']} />
        )}
        {review.orders.length ? (
          <BillingReviewContent review={review} />
        ) : (
          <EmptyState
            title="Noch kein Auftragsumfang"
            description="Abgerechnet wird, was aus einem angenommenen Angebot in Arbeit übernommen ist."
            action={<TextLink href={review.work.href}>Zurück zur Arbeit</TextLink>}
          />
        )}
      </PageBody>
    </PageShell>
  );
}
