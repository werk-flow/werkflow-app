import { Suspense } from 'react';
import { KiMemory } from '@/components/ki/ki-memory';
import { MEMORY_FORM } from '@/components/ki/memory-form';
import { KiMemoryPageSkeleton } from '@/components/loading-states/ki-memory-page-skeleton';
import { FormLayout } from '@/components/shared/form-layout';
import { readOwnPersonMemory } from '@/lib/ai/memory/person-memory';
import { AI_NOT_RELEASED_NOTICE } from '@/lib/ai/name';
import { isAiReleasedFor } from '@/lib/ai/release-gate';
import { resolveActionContext } from '@/lib/org/action-context';

// Turning off a released assistant leaves the person's memory available.
async function KiMemoryData() {
  const auth = await resolveActionContext();
  if (!auth.success) return <FormLayout header={MEMORY_FORM.header} state={MEMORY_FORM.failed} />;
  if (!isAiReleasedFor(auth.context.orgId))
    return (
      <FormLayout header={MEMORY_FORM.header} state={{ kind: 'notice', message: AI_NOT_RELEASED_NOTICE }} />
    );
  const note = await readOwnPersonMemory(auth.context);
  // A failed refresh still renders the editor's host, so the person's draft survives.
  return (
    <KiMemory
      key={auth.context.orgId}
      organizationId={auth.context.orgId}
      note={note === 'load_failed' ? null : note}
    />
  );
}

export default function KiMemoryPage() {
  return (
    <Suspense fallback={<KiMemoryPageSkeleton />}>
      <KiMemoryData />
    </Suspense>
  );
}
