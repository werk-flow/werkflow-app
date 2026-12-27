import type { ComponentProps } from 'react';

import type { RecordPage } from '@/components/shared/record-page';
import type { BillingReview } from '@/lib/orders/billing-types';
import { BillingFactLink } from './billing-row';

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
              <BillingFactLink href={`/kunden/${work.customer.id}`} name>
                {work.customer.name}
              </BillingFactLink>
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
          <BillingFactLink href={work.href}>
            {[work.number, work.title].filter(Boolean).join(' · ')}
          </BillingFactLink>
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
