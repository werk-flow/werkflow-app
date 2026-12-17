import { OnCallWeekSwitch } from '@/components/on-call/on-call-week-switch';
import { SERVICE_SUBPAGES } from '@/components/service/service-subpages';
import { ListSubpageSkeleton } from '@/components/shared/list-subpage';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';

/** The office's week: the shift rows below the title row and the week switch that the page renders too. */
export function OnCallWeekSkeleton() {
  return (
    <ListSubpageSkeleton copy={SERVICE_SUBPAGES.onCall}>
      <OnCallWeekSwitch monday={null} />
      <div className="divide-y rounded-lg border">
        <span role="status" className="sr-only">
          Bereitschaft wird geladen.
        </span>
        {[0, 1, 2].map((row) => (
          <ListRow key={row} variant="plain" skeleton className="flex items-start gap-3">
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-5 w-80 max-w-full" />
              <Skeleton className="h-4 w-48" />
            </div>
            <Skeleton className="size-9" />
          </ListRow>
        ))}
      </div>
    </ListSubpageSkeleton>
  );
}
