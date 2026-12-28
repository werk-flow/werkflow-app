'use client';

import dynamic from 'next/dynamic';
import { memo } from 'react';

import { downloadWorkBillingPartiesSection } from './work-billing-parties-download';
import type { WorkBillingPartiesSectionProps } from './work-billing-parties-section';
import { WorkBillingPartiesSkeleton } from './work-billing-parties-skeleton';

/** The billing parties as one group of a record (work-billing-parties-loaders.tsx): no card, loading or loaded. */
export const BareWorkBillingPartiesSection = memo(
  dynamic<WorkBillingPartiesSectionProps & { bare: true }>(downloadWorkBillingPartiesSection, {
    ssr: false,
    loading: () => <WorkBillingPartiesSkeleton bare />,
  }),
);
