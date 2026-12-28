'use client';

import dynamic from 'next/dynamic';
import { memo } from 'react';

import { downloadWorkBillingPartiesSection } from './work-billing-parties-download';
import type { WorkBillingPartiesSectionProps } from './work-billing-parties-section';
import { WorkBillingPartiesSkeleton } from './work-billing-parties-skeleton';

// The job, project and Servicefall pages load the office-only section in its
// own chunk group, in the browser only. A page's entry chunks hold every
// client module the page reaches, and the field worker's job list prefetches
// the job route's, so a static import put billing code into every field cold
// start (audit:lab:field). Rendered on the server, the page could not hydrate
// before the chunk arrived, and a press right after the page showed was lost
// (audit:wave-2:p1-19); the job page hands in its parties read, so the section
// opens without a read of its own once its chunk is there. The office's job
// list downloads the chunk on intent (work-billing-parties-download.ts).
// The section reads and refreshes its own parties, so a render of the page
// that hands it the same props leaves it alone (lab.office.job-open). Until
// the chunk is there, its skeleton holds the place and the busy signal: the
// framed one here, so the section without a card has a loader of its own
// (work-billing-parties-bare-loader.tsx).
export const WorkBillingPartiesSection = memo(
  dynamic<Omit<WorkBillingPartiesSectionProps, 'bare'>>(downloadWorkBillingPartiesSection, {
    ssr: false,
    loading: () => <WorkBillingPartiesSkeleton />,
  }),
);
