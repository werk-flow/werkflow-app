'use client';
import { ListPageSkeleton } from '@/components/shared/list-page-frame';
import { ListPageSplit } from '@/components/shared/list-page-split';
import { ListPreview, ListPreviewRow } from '@/components/shared/list-rows';
import { Section } from '@/components/shared/section';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { SkeletonList } from '@/components/ui/skeleton-table';
import { TaskTabs, AreaTabs } from '@/components/aufgaben/aufgaben-tabs';
import { useMediaQuery } from '@/hooks/use-media-query';

export function AufgabenListSkeleton() {
  const desktop = useMediaQuery('(min-width: 80rem)');
  return (
    <ListPageSplit
      tabs={<TaskTabs desktop={desktop} loading />}
      filters={<AreaTabs loading />}
      phoneFilter={<ButtonSkeleton variant="outline">Bereich: Alle</ButtonSkeleton>}
      results={{
        kind: 'loading',
        skeleton: (
          <>
            {Array.from({ length: 6 }, (_, index) => (
              <ListPreviewRow key={index} loading />
            ))}
          </>
        ),
      }}
      detail={
        <ListPreview
          loading
          heading={null}
          title=""
          meta={<ButtonSkeleton size="sm">Zur Prüfung</ButtonSkeleton>}
          facts={<SkeletonList count={1} variant="record" />}
        >
          <ButtonSkeleton>Zur Zeiterfassung</ButtonSkeleton>
        </ListPreview>
      }
      notes={<Section title="Benachrichtigungen" count={null} state={{ kind: 'loading' }} />}
    />
  );
}
export function AufgabenPageSkeleton() {
  return (
    <ListPageSkeleton title="Aufgaben" summary={null} phoneSummary={null}>
      <AufgabenListSkeleton />
    </ListPageSkeleton>
  );
}
