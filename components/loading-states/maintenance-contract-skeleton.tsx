import { SubpageHeader } from '@/components/shared/subpage-header';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';

export function MaintenanceContractSkeleton() {
  return (
    <div aria-hidden="true" className="space-y-6">
      <SubpageHeader
        title={<Skeleton className="h-7 w-72 max-w-full" />}
        description={<Skeleton className="h-5 w-16" />}
        actions={<ButtonSkeleton variant="outline">Zur Wartung</ButtonSkeleton>}
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 11 }, (_, i) => (
          <div key={i} className={i > 8 ? 'space-y-2 sm:col-span-2 lg:col-span-3' : 'space-y-2'}>
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-5 w-48 max-w-full" />
          </div>
        ))}
      </div>
      <div className="space-y-4 border-t pt-4">
        <h3 className="font-semibold">Wartungspläne</h3>
        <MaintenanceContractPlansSkeleton />
      </div>
    </div>
  );
}

export function MaintenanceContractPlansSkeleton() {
  return (
    <div aria-hidden="true" className="space-y-4">
      {[0, 1].map((i) => (
        <div key={i} className="space-y-2">
          <Skeleton className="h-5 w-32" />
          <div className="space-y-2 rounded-lg border p-4">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-5 w-60 max-w-full" />
            <Skeleton className="h-5 w-72 max-w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}
