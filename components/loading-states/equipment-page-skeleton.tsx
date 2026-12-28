'use client';

import { EQUIPMENT_LIST, ServiceListSkeleton } from '@/components/service/service-list-frame';
import { SERVICE_SUBPAGES } from '@/components/service/service-subpages';
import { ListSubpageSkeleton } from '@/components/shared/list-subpage';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';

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
