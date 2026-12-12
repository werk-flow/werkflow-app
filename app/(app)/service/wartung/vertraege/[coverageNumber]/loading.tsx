import { MountFallback } from '@/components/shared/mount-boundary';
import { MaintenanceContractSkeleton } from '@/components/loading-states/maintenance-contract-skeleton';

export default function MaintenanceContractLoading() {
  return <MountFallback source="route">{<MaintenanceContractSkeleton />}</MountFallback>;
}
