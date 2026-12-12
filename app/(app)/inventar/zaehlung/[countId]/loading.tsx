import { MountFallback } from '@/components/shared/mount-boundary';
import { StockCountPageSkeleton } from '@/components/loading-states/stock-count-page-skeleton';

export default function StockCountLoading(): React.JSX.Element {
  return <MountFallback source="route">{<StockCountPageSkeleton />}</MountFallback>;
}
