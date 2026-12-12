import { MountFallback } from '@/components/shared/mount-boundary';
import { AufgabenPageSkeleton } from '@/components/loading-states/aufgaben-page-skeleton';

export default function AufgabenLoading() {
  return <MountFallback source="route">{<AufgabenPageSkeleton />}</MountFallback>;
}
