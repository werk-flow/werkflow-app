import { MountFallback } from '@/components/shared/mount-boundary';
import { TextBlockPageSkeleton } from '@/components/angebote/textbausteine/textbausteine-skeleton';

export default function TextbausteineLoading() {
  return <MountFallback source="route">{<TextBlockPageSkeleton />}</MountFallback>;
}
