'use client';

import { KiOrganizationMemoryFrame } from '@/components/settings/ki-organization-memory-frame';
import { KiNotReleasedSkeleton, useKiReleased } from '@/components/loading-states/ki-release';
import { MEMORY_FORM } from '@/components/ki/memory-form';
import { FormLayout } from '@/components/shared/form-layout';
import { Field } from '@/components/ui/field';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton, skeletonProps } from '@/components/ui/skeleton';
import { AI_NOT_RELEASED_NOTICE } from '@/lib/ai/name';

/** The organization settings frame retains its original editor and version rows. */
function OrganizationNoteSkeleton() {
  const released = useKiReleased();
  if (!released) return <KiNotReleasedSkeleton />;
  return (
    <div className="space-y-6">
      <Skeleton className="h-4 w-full max-w-xl" />
      <div className="space-y-3">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-40 w-full rounded-md" />
        <Skeleton className="ml-auto h-9 w-28 rounded-md" />
      </div>
      <div className="space-y-3">
        <Skeleton className="h-4 w-36" />
        {Array.from({ length: 2 }, (_, index) => (
          <Skeleton key={index} className="h-20 w-full rounded-lg" />
        ))}
      </div>
    </div>
  );
}

export function KiMemoryPageSkeleton() {
  const released = useKiReleased();
  if (!released)
    return (
      <FormLayout
        header={MEMORY_FORM.header}
        state={{ kind: 'notice', message: AI_NOT_RELEASED_NOTICE, loading: true }}
      />
    );
  return (
    <FormLayout
      header={MEMORY_FORM.header}
      cancel={false}
      state={{
        kind: 'loading',
        sections: [
          {
            title: MEMORY_FORM.personal,
            fields: (
              <>
                <Skeleton className="text-sm">
                  <span className="invisible">{MEMORY_FORM.intro}</span>
                </Skeleton>
                <Field label={<span {...skeletonProps('inline-block h-4 w-24')} />}>
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-4 w-48" />
                </Field>
              </>
            ),
          },
          {
            title: MEMORY_FORM.versions,
            fields: (
              <ListRow variant="panel" skeleton>
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-5 w-3/4" />
                  <Skeleton className="h-5 w-full" />
                </div>
              </ListRow>
            ),
          },
        ],
        submit: { label: MEMORY_FORM.submit },
      }}
    />
  );
}

/** Einstellungen → Organisation → „Was WerkFlow KI über den Betrieb weiß“, inside the settings shell. */
export function KiOrganizationMemorySkeleton() {
  return (
    <KiOrganizationMemoryFrame>
      <OrganizationNoteSkeleton />
    </KiOrganizationMemoryFrame>
  );
}
