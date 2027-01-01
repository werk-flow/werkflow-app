'use client';

import dynamic from 'next/dynamic';
import { memo } from 'react';

import { downloadWorkBillingPartiesSection } from './work-billing-parties-download';
import type { WorkBillingPartiesSectionProps } from './work-billing-parties-section';
import { WorkBillingPartiesSkeleton } from './work-billing-parties-skeleton';

// Keep billing code off the field worker's cold start. Server rendering waits on this chunk
// before hydration and loses early presses, so the office list preloads it on intent instead.
// Memo keeps the section's own live read independent of the page (lab.office.job-open).
export const BareWorkBillingPartiesSection = memo(
  dynamic<WorkBillingPartiesSectionProps & { bare: true }>(downloadWorkBillingPartiesSection, {
    ssr: false,
    loading: () => <WorkBillingPartiesSkeleton bare />,
  }),
);
