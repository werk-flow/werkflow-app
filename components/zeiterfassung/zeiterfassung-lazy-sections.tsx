'use client';

import dynamic from 'next/dynamic';
import { createContext, useContext, type ReactNode } from 'react';

import { lazySection } from '@/components/shared/lazy-section';
import { Skeleton } from '@/components/ui/skeleton';

// The page supplies the role's skeleton without importing it into the shell. Keep next/dynamic's
// boundary inside lazySection so a failed attempt stays mounted until the page retries it.
export const SectionPlaceholder = createContext<ReactNode>(null);

function LoadingSection() {
  return useContext(SectionPlaceholder);
}

// The sections of the time area that load when they are first shown. The app shell imports this file too;
// its comment there says why.
export const VacationApprovals = lazySection((failed) =>
  dynamic(() => import('./vacation-approvals').then((mod) => mod.VacationApprovals).catch(failed), {
    loading: LoadingSection,
  }),
);

export const PendingApprovals = lazySection((failed) =>
  dynamic(() => import('./pending-approvals').then((mod) => mod.PendingApprovals).catch(failed), {
    loading: LoadingSection,
  }),
);

export const TimeCorrectionRequests = lazySection((failed) =>
  dynamic(
    () => import('./time-correction-requests').then((mod) => mod.TimeCorrectionRequests).catch(failed),
    {
      loading: LoadingSection,
    },
  ),
);

export const EntryHistory = lazySection((failed) =>
  dynamic(() => import('./entry-history').then((mod) => mod.EntryHistory).catch(failed), {
    loading: LoadingSection,
  }),
);

// Only an earlier day shows the timeline, so it loads when it does, not with
// every page that offers „Zeit nachtragen“.
export const CorrectionTimelineSection = lazySection((failed) =>
  dynamic(
    () =>
      import('@/components/zeiterfassung/time-correction-dialog-timeline-section')
        .then((mod) => mod.CorrectionTimelineSection)
        .catch(failed),
    // The box of one activity while the section loads.
    { loading: () => <Skeleton className="h-72 w-full rounded-lg" /> },
  ),
);
