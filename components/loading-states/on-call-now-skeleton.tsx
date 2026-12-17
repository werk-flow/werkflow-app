import { OnCallNowFrame } from '@/components/on-call/on-call-now-frame';
import { Skeleton } from '@/components/ui/skeleton';

// Apart from the week's skeletons, which the shell's organization switch
// loads on every page: the start pages alone render this one.

/** The „Bereitschaft jetzt“ card with one running shift. */
export function OnCallNowSkeleton() {
  return (
    <OnCallNowFrame>
      <div aria-hidden="true" className="space-y-2 rounded-lg border p-3">
        <Skeleton className="h-3 w-48" />
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-5 w-28" />
        </div>
      </div>
    </OnCallNowFrame>
  );
}
