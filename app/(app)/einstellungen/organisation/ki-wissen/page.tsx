import { MountFallback } from '@/components/shared/mount-boundary';
import dynamic from 'next/dynamic';

import { RegionLoadError } from '@/components/shared/region-load-error';
import { SectionTitle } from '@/components/shared/section-title';
import { TextLink } from '@/components/ui/text-link';
import { readOrganizationMemoryPage } from '@/lib/ai/memory/organization-memory';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import { isAiReleasedFor } from '@/lib/ai/release-gate';
import { resolveActionContext } from '@/lib/org/action-context';
import { getSettingsHref } from '@/lib/settings/sections';
import { readSettingsSectionMembership } from '@/lib/settings/section-access';

// The section renders on the server; its own chunk group keeps the chunks every route shares as they
// were (lab.office.cold-start), as the export section does.
const KiOrganizationMemory = dynamic(
  () => import('@/components/settings/ki-organization-memory').then((mod) => mod.KiOrganizationMemory),
  { loading: () => <MountFallback source="code">{null}</MountFallback> },
);

// What WerkFlow KI knows about the organization (werk-flow/werkflow-planning#539).
// The Organisation section is open to Admin and Büro only, so an employee is
// sent to their profile; every action checks the role again. A switched-off
// WerkFlow KI still lets them read, change and review it.
async function Content() {
  const auth = await resolveActionContext();
  if (!auth.success)
    return (
      <RegionLoadError title="Das Wissen des Betriebs konnte nicht geladen werden">
        Es ist gerade nicht erreichbar. Versuch es in einem Moment noch einmal.
      </RegionLoadError>
    );
  if (!isAiReleasedFor(auth.context.orgId))
    return (
      <p className="text-sm text-muted-foreground">
        {AI_PRODUCT_NAME} ist für deinen Betrieb noch nicht freigeschaltet.
      </p>
    );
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
    <div className="space-y-6">
      <div className="space-y-1">
        <TextLink href={getSettingsHref('organisation')}>Zurück zu Organisation</TextLink>
        <SectionTitle as="h2">Was {AI_PRODUCT_NAME} über den Betrieb weiß</SectionTitle>
      </div>
      <Content />
    </div>
  );
}
