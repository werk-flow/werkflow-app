'use client';

import { EQUIPMENT_ACTION } from '@/components/service/service-navigation';
import {
  EQUIPMENT_LIST,
  ServiceListSkeleton,
  serviceSwitchSkeleton,
} from '@/components/service/service-list-frame';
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

export const EquipmentSwitchSkeleton = serviceSwitchSkeleton(EQUIPMENT_ACTION, EquipmentPageSkeleton);
