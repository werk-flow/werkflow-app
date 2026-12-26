import { OnCallWeekFrame, ShiftRowFrame } from '@/components/on-call/on-call-week-frame';
import { OnCallWeekSwitch } from '@/components/on-call/on-call-week-switch';
import { IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';

export function OnCallWeekSkeleton() {
  return (
    <OnCallWeekFrame>
      <div>
        <div className="mb-1 flex flex-col gap-2.5 sm:mb-3 sm:flex-row sm:items-end sm:gap-6">
          <Skeleton className="h-11 sm:h-9 sm:w-70" />
          <div className="min-w-0 sm:order-first sm:flex-1">
            <OnCallWeekSwitch monday={null} />
          </div>
        </div>
        <div className="flex h-5 items-center">
          <Skeleton className="h-3 w-20" />
        </div>
        <span role="status" className="sr-only">
          Bereitschaft wird geladen.
        </span>
        <div className="divide-y">
          {[0, 1, 2].map((row) => (
            <ShiftRowFrame
              key={row}
              span={
                <div className="flex flex-wrap gap-x-1">
                  {[0, 1].map((part) => (
                    <div key={part} className="flex h-5 w-44 items-center">
                      <Skeleton className="h-3 w-full" />
                    </div>
                  ))}
                </div>
              }
              badges={
                <Skeleton
                  style={{ height: 'calc(var(--spacing) * 5.5)', width: 'calc(var(--spacing) * 21)' }}
                />
              }
              members={
                <div className="flex h-5 items-center">
                  <Skeleton className="h-3 w-48 max-w-full" />
                </div>
              }
              note={
                <div className="flex h-5 items-center">
                  <Skeleton className="h-3 w-40 max-w-full" />
                </div>
              }
              actions={
                <>
                  <Skeleton className="h-11 w-24 md:h-7.5" />
                  <IconButtonSkeleton />
                </>
              }
            />
          ))}
        </div>
      </div>
    </OnCallWeekFrame>
  );
}
