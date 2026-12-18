import { KiMemorySkeleton } from '@/components/loading-states/ki-memory-skeleton';
import { KiOrganizationMemoryFrame } from '@/components/settings/ki-organization-memory-frame';

export default function KiOrganizationMemoryLoading() {
  return (
    <KiOrganizationMemoryFrame>
      <KiMemorySkeleton />
    </KiOrganizationMemoryFrame>
  );
}
