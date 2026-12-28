import { Skeleton } from '@/components/ui/skeleton';
export { TimeAccountSkeleton } from '@/components/zeiterfassung/time-account-overview-lists';
import { TimePeriodListSkeleton } from '@/components/zeiterfassung/time-period-list';
import { TimePeriodResultsSkeleton } from '@/components/zeiterfassung/time-period-results';

function SubpageTitle() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-7 w-48" />
      <Skeleton className="h-4 w-80 max-w-full" />
    </div>
  );
}

function SectionTitleSkeleton() {
  return <Skeleton className="h-6 w-40" />;
}

export function TimePeriodsSkeleton() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <SubpageTitle />
      <Skeleton className="h-32 w-full rounded-lg" />
      <TimePeriodListSkeleton />
    </div>
  );
}

export function TimePeriodDetailSkeleton() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <SubpageTitle />
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <Skeleton className="h-24 rounded-lg" />
        <Skeleton className="h-24 rounded-lg" />
        <Skeleton className="h-24 rounded-lg" />
      </div>
      <div className="space-y-3">
        <SectionTitleSkeleton />
        <TimePeriodResultsSkeleton />
      </div>
      <div className="space-y-3">
        <SectionTitleSkeleton />
        <Skeleton className="h-16 w-full rounded-lg" />
        <Skeleton className="h-16 w-full rounded-lg" />
      </div>
      <Skeleton className="h-28 w-full rounded-lg" />
      <Skeleton className="h-28 w-full rounded-lg" />
    </div>
  );
}

export { TimeAccountSettingsSkeleton } from './time-account-settings-skeleton';
