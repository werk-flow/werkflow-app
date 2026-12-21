'use client';

import { ContextualDocumentsSkeleton } from '@/components/dokumente/contextual-documents-layout';
import { EQUIPMENT_COLUMNS } from '@/components/service/equipment-list-content';
import { EquipmentListBar } from '@/components/service/service-list-bars';
import { SERVICE_SUBPAGES } from '@/components/service/service-subpages';
import { DetailColumns } from '@/components/shared/detail-columns';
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

export function EquipmentDetailSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Anlage wird geladen">
      <span className="sr-only">Anlage wird geladen.</span>
      <div className="space-y-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-7 w-72 max-w-full" />
        <Skeleton className="h-4 w-56 max-w-full" />
      </div>
      <DetailColumns layout="main-and-wide-aside">
        <div className="min-w-0 space-y-6">
          <Skeleton className="h-72 rounded-lg" />
          <ContextualDocumentsSkeleton
            description="Dokumente werden aus der zentralen Dokumentenablage verknüpft. Es entsteht keine Dateikopie."
            canUpload
            canAttach
          />
          <Skeleton className="h-64 rounded-lg" />
        </div>
        <div className="space-y-6">
          <Skeleton className="h-48 rounded-lg" />
          <Skeleton className="h-56 rounded-lg" />
        </div>
      </DetailColumns>
    </div>
  );
}
