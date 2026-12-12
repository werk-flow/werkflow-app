import { MountFallback } from '@/components/shared/mount-boundary';
import { EquipmentDetailSkeleton } from '@/components/loading-states/equipment-page-skeleton';

export default function InstalledEquipmentDetailLoading() {
  return <MountFallback source="route">{<EquipmentDetailSkeleton />}</MountFallback>;
}
