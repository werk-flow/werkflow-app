'use client';

import dynamic from 'next/dynamic';

import { lazySection } from '@/components/shared/lazy-section';
import { VacationApprovalsSkeleton } from './vacation-approvals-layout';
import { Skeleton } from '@/components/ui/skeleton';

// The sections of the time area that load when they are first shown. The app shell imports this file too;
// its comment there says why.
export const VacationApprovals = lazySection((failed) =>
  dynamic(() => import('./vacation-approvals').then((mod) => mod.VacationApprovals).catch(failed), {
    loading: () => <VacationApprovalsSkeleton />,
  }),
);

export const PendingApprovals = lazySection((failed) =>
  dynamic(() => import('./pending-approvals').then((mod) => mod.PendingApprovals).catch(failed), {
    loading: () => (
      <div className="space-y-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    ),
  }),
);

export const EntryHistory = lazySection((failed) =>
  dynamic(() => import('./entry-history').then((mod) => mod.EntryHistory).catch(failed), {
    loading: () => (
      <div className="space-y-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    ),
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
