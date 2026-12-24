import Link from 'next/link';
import type { ComponentProps } from 'react';

import type { RecordPage } from '@/components/shared/record-page';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import type { BillingReview } from '@/lib/orders/billing-types';
import { cn } from '@/lib/utils';

type Facts = NonNullable<
  Extract<
    Extract<ComponentProps<typeof RecordPage>, { variant: 'standard' }>['state'],
    { kind: 'ready' }
  >['facts']
>;

/** How the work without an order is reviewed, by its newest Abrechnungsgrundlage version. */
function chargingBasisNote(basis: NonNullable<BillingReview['chargingBasis']>): string {
  return basis.kind === 'festpreis'
    ? `Fassung ${basis.version}: Festpreis. Arbeitszeit, Fahrtzeit und Material sind als „Im Festpreis enthalten“ vorbelegt. Du kannst sie auch abrechnen.`
    : `Fassung ${basis.version}: nach Aufwand. Arbeitszeit, Fahrtzeit und Material sind zu den vereinbarten Sätzen vorbelegt.`;
}

/** Whom the step bills, for which work, and by which Abrechnungsgrundlage. */
export function reviewFacts({ work, chargingBasis }: BillingReview): Facts {
  const workLabel = work.targetType === 'job' ? 'Auftrag' : 'Projekt';
  return [
    {
      id: 'kunde',
      title: 'Kunde',
      state: work.customer
        ? {
            kind: 'ready',
            content: (
              <Link
                href={`/kunden/${work.customer.id}`}
                // Rarely the next step from here: opening the review does not load the customer's page.
                prefetch={false}
                // „Wohnungseigentümergemeinschaft“ is wider than the facts beside the step.
                style={{ hyphens: 'auto' }}
                className={cn(
                  'text-base font-semibold text-primary-text underline-offset-4 hover:underline',
                  PRESS_FEEDBACK_CLASS,
                )}
              >
                {work.customer.name}
              </Link>
            ),
          }
        : {
            kind: 'empty',
            empty: {
              size: 'compact',
              title: 'Kein Kunde zugewiesen',
              reason: `Im ${workLabel} ist keiner eingetragen.`,
              nextStep: 'Dort kannst du ihn zuweisen.',
            },
          },
    },
    {
      id: 'arbeit',
      title: workLabel,
      state: {
        kind: 'ready',
        content: (
          <Link
            href={work.href}
            className={cn(
              'text-action font-medium text-primary-text underline-offset-4 hover:underline',
              PRESS_FEEDBACK_CLASS,
            )}
          >
            {[work.number, work.title].filter(Boolean).join(' · ')}
          </Link>
        ),
      },
    },
    ...(chargingBasis
      ? [
          {
            id: 'abrechnungsgrundlage',
            title: 'Abrechnungsgrundlage',
            state: {
              kind: 'ready' as const,
              content: <p className="text-action">{chargingBasisNote(chargingBasis)}</p>,
            },
          },
        ]
      : []),
  ];
}
