import { useEffect, useState } from 'react';
import { KiOrganizationMemorySkeleton } from '@/components/loading-states/ki-memory-skeleton';
import { KiOrganizationMemoryFrame } from '@/components/settings/ki-organization-memory-frame';
import { KiOrganizationMemory } from '@/components/settings/ki-organization-memory';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';

function readKnowledge() {
  return window.failKnowledgeRead ? null : window.knowledgeRead;
}

export function KnowledgeFixture({ organizationId, loading }: { organizationId: string; loading: boolean }) {
  const [memory, setMemory] = useState(readKnowledge);
  useEffect(() => {
    const refresh = () => setMemory(readKnowledge());
    window.addEventListener(ROUTE_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, refresh);
  }, []);
  if (loading) return <KiOrganizationMemorySkeleton />;
  return (
    <KiOrganizationMemoryFrame>
      <KiOrganizationMemory organizationId={organizationId} memory={memory} />
    </KiOrganizationMemoryFrame>
  );
}
