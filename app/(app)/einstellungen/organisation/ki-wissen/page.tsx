import dynamic from 'next/dynamic';

import { KNOWLEDGE } from '@/components/settings/ki-organization-memory-copy';
import { KiOrganizationMemoryFrame } from '@/components/settings/ki-organization-memory-frame';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { readOrganizationMemoryPage } from '@/lib/ai/memory/organization-memory';
import { AI_NOT_RELEASED_NOTICE } from '@/lib/ai/name';
import { isAiReleasedFor } from '@/lib/ai/release-gate';
import { resolveActionContext } from '@/lib/org/action-context';
import { readSettingsSectionMembership } from '@/lib/settings/section-access';

// The section renders on the server; its own chunk group keeps the chunks every route shares as they
// were (lab.office.cold-start), as the export section does.
const KiOrganizationMemory = dynamic(() =>
  import('@/components/settings/ki-organization-memory').then((mod) => mod.KiOrganizationMemory),
);

// What WerkFlow KI knows about the organization (werk-flow/werkflow-planning#539).
// The Organisation section is open to Admin and Büro only, so an employee is
// sent to their profile; every action checks the role again. A switched-off
// WerkFlow KI still lets them read, change and review it.
async function Content() {
  const auth = await resolveActionContext();
  if (!auth.success) return <RegionLoadError title={KNOWLEDGE.failed} />;
  if (!isAiReleasedFor(auth.context.orgId))
    return <p className="text-sm text-muted-foreground">{AI_NOT_RELEASED_NOTICE}</p>;
  const memory = await readOrganizationMemoryPage(auth.context);
  // A failed read still renders the editors' host, so a refresh that fails keeps the drafts.
  return (
    // Keyed by organization: a switch starts the drafts and the last read anew, never carrying them over.
    <KiOrganizationMemory
      key={auth.context.orgId}
      organizationId={auth.context.orgId}
      memory={memory === 'load_failed' ? null : memory}
    />
  );
}

export default async function KiOrganizationMemoryPage() {
  await readSettingsSectionMembership('organisation');
  return (
    <KiOrganizationMemoryFrame>
      <Content />
    </KiOrganizationMemoryFrame>
  );
}
