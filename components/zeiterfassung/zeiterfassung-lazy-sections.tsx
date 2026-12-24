'use client';

import dynamic from 'next/dynamic';

import { Skeleton } from '@/components/ui/skeleton';

// The sections of the time area that load when they are first shown. The app shell imports this file too;
// its comment there says why.
export const VacationApprovals = dynamic(
  () => import('./vacation-approvals').then((mod) => mod.VacationApprovals),
  {
    loading: () => (
      <div className="space-y-3">
        <Skeleton className="h-24 w-full" />
      </div>
    ),
  },
);

export const PendingApprovals = dynamic(
  () => import('./pending-approvals').then((mod) => mod.PendingApprovals),
  {
    loading: () => (
      <div className="space-y-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    ),
  },
);

export const EntryHistory = dynamic(() => import('./entry-history').then((mod) => mod.EntryHistory), {
  loading: () => (
    <div className="space-y-4">
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  ),
});

// Only an earlier day shows the timeline, so it loads when it does, not with
// every page that offers „Zeit nachtragen“.
export const CorrectionTimelineSection = dynamic(
  () =>
    import('@/components/zeiterfassung/time-correction-dialog-timeline-section').then(
      (mod) => mod.CorrectionTimelineSection,
    ),
  // The box of one activity while the section loads.
  { loading: () => <Skeleton className="h-72 w-full rounded-lg" /> },
);
