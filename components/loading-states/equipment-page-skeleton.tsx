'use client';

import { EQUIPMENT_COLUMNS } from '@/components/service/equipment-list-content';
import { EquipmentListBar } from '@/components/service/service-list-bars';
import { SERVICE_SUBPAGES } from '@/components/service/service-subpages';
import { ListSubpageSkeleton } from '@/components/shared/list-subpage';
import { Skeleton } from '@/components/ui/skeleton';
import { SkeletonList, SkeletonTable } from '@/components/ui/skeleton-table';

/** Filter strip and rows. Loaded rows are links, so skeleton rows hover too. */
export function EquipmentListSkeleton() {
  return (
    <div className="space-y-4">
      <EquipmentListBar
        search={
          <>
            <span role="status" className="sr-only">
              Anlagen und Geräte werden geladen.
            </span>
            <Skeleton className="h-9 w-full" />
          </>
        }
        category={<Skeleton className="h-9 w-full" />}
        archived={<Skeleton className="h-9 w-full md:w-44" />}
      />
      <SkeletonList interactive className="md:hidden" />
      <SkeletonTable columns={EQUIPMENT_COLUMNS} interactive className="hidden md:block" />
    </div>
  );
}

export function EquipmentPageSkeleton() {
  return (
    <ListSubpageSkeleton copy={SERVICE_SUBPAGES.equipment}>
      <EquipmentListSkeleton />
    </ListSubpageSkeleton>
  );
}
