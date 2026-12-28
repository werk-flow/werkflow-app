'use client';

import { EQUIPMENT_LIST, ServiceListSkeleton } from '@/components/service/service-list-frame';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';

export function EquipmentPageSkeleton() {
  return (
    <ServiceListSkeleton
      list={EQUIPMENT_LIST}
      label="Anlagen und Geräte werden geladen."
      filters={<ButtonSkeleton variant="outline">Archivierte anzeigen</ButtonSkeleton>}
    />
  );
}
