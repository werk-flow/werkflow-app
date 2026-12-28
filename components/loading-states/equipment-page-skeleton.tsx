'use client';

import { ContextualDocumentsSkeleton } from '@/components/dokumente/contextual-documents-layout';
import { EQUIPMENT_LIST, ServiceListSkeleton } from '@/components/service/service-list-frame';
import { SERVICE_SUBPAGES } from '@/components/service/service-subpages';
import { DetailColumns } from '@/components/shared/detail-columns';
import { ListSubpageSkeleton } from '@/components/shared/list-subpage';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';

export function EquipmentListSkeleton() {
  return (
    <ServiceListSkeleton
      list={EQUIPMENT_LIST}
      label="Anlagen und Geräte werden geladen."
      filters={<ButtonSkeleton variant="outline">Archivierte anzeigen</ButtonSkeleton>}
    />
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
