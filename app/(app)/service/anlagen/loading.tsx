import { MountFallback } from '@/components/shared/mount-boundary';
import { EquipmentPageSkeleton } from '@/components/loading-states/equipment-page-skeleton';

export default function InstalledEquipmentLoading() {
  return <MountFallback source="route">{<EquipmentPageSkeleton />}</MountFallback>;
}
