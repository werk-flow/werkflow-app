import { MountFallback } from '@/components/shared/mount-boundary';
import { LeistungenPageSkeleton } from '@/components/angebote/leistungen/leistungen-skeleton';

export default function LeistungenLoading() {
  return <MountFallback source="route">{<LeistungenPageSkeleton />}</MountFallback>;
}
