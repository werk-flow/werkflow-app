import { MountFallback } from '@/components/shared/mount-boundary';
import { PurchaseOrderPageSkeleton } from '@/components/loading-states/purchase-order-page-skeleton';

export default function PurchaseOrderLoading(): React.JSX.Element {
  return <MountFallback source="route">{<PurchaseOrderPageSkeleton />}</MountFallback>;
}
