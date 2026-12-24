'use client';

import { usePathname } from 'next/navigation';
import type { ReactElement } from 'react';

import { BillingStepSkeleton, FactSkeleton } from '@/components/auftraege/billing/billing-step-skeleton';
import { RecordPage } from '@/components/shared/record-page';

/**
 * Route loading state of „Abrechnung prüfen“: the frame, facts and step of `BillingReviewContent`.
 * The saved steps follow below the form, and work without a billing basis has none, so none load here.
 */
export function BillingReviewSkeleton(): ReactElement {
  // A loading file receives no params; its path tells the job from the project.
  const work = /\/abrechnung\/projekt\//.test(usePathname()) ? 'Projekt' : 'Auftrag';
  return (
    <RecordPage
      variant="standard"
      back={{ label: 'Aufträge', href: '/auftraege' }}
      number="Abrechnung prüfen"
      state={{
        kind: 'loading',
        customer: true,
        facts: [
          {
            id: 'kunde',
            title: 'Kunde',
            state: { kind: 'loading', skeleton: <FactSkeleton line="name" /> },
          },
          {
            id: 'arbeit',
            title: work,
            state: { kind: 'loading', skeleton: <FactSkeleton line="work" /> },
          },
        ],
        main: [
          {
            id: 'schritt',
            state: { kind: 'loading', skeleton: <BillingStepSkeleton /> },
          },
        ],
      }}
    />
  );
}
