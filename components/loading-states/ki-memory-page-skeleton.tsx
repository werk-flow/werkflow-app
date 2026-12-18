'use client';

import { useKiReleased } from '@/components/loading-states/ki-release';
import { MEMORY_FORM } from '@/components/ki/memory-form';
import { FormLayout } from '@/components/shared/form-layout';
import { Field } from '@/components/ui/field';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton, skeletonProps } from '@/components/ui/skeleton';
import { AI_NOT_RELEASED_NOTICE } from '@/lib/ai/name';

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
