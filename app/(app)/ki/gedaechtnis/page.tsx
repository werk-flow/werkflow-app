import { Suspense } from 'react';

import { KiMemory } from '@/components/ki/ki-memory';
import { KiMemorySkeleton } from '@/components/loading-states/ki-memory-skeleton';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { readOwnPersonMemory } from '@/lib/ai/memory/person-memory';
import { AI_MEMORY_PAGE_TITLE, AI_PRODUCT_NAME } from '@/lib/ai/name';
import { readAiOrganizationSwitch } from '@/lib/ai/settings';
import { resolveActionContext } from '@/lib/org/action-context';

const loadError = (
  <RegionLoadError title="Die Notiz konnte nicht geladen werden">
    Sie ist gerade nicht erreichbar. Versuch es in einem Moment noch einmal.
  </RegionLoadError>
);

// The person's own note for WerkFlow KI in the active organization
// (werk-flow/werkflow-planning#538). A switched-off WerkFlow KI still lets the
// person read, change and clear what it holds about them.
async function KiMemoryData() {
  const auth = await resolveActionContext();
  if (!auth.success) return loadError;
  const access = await readAiOrganizationSwitch(auth.context.orgId);
  if (access === 'load_failed') return loadError;
  if (!access.released)
    return (
      <p className="text-sm text-muted-foreground">
        {AI_PRODUCT_NAME} ist für deinen Betrieb noch nicht freigeschaltet.
      </p>
    );
  const note = await readOwnPersonMemory(auth.context);
  if (note === 'load_failed') return loadError;
  return <KiMemory organizationId={auth.context.orgId} note={note} />;
}

export default function KiMemoryPage() {
  return (
    <PageShell>
      <PageHeader title={AI_MEMORY_PAGE_TITLE} breadcrumbs={[{ label: AI_PRODUCT_NAME, href: '/ki' }]} />
      <PageBody maxWidth="content">
        <Suspense fallback={<KiMemorySkeleton />}>
          <KiMemoryData />
        </Suspense>
      </PageBody>
    </PageShell>
  );
}
