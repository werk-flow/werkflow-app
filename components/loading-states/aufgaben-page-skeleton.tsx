'use client';
import { ListPageSkeleton } from '@/components/shared/list-page-frame';
import { ListPageSplit } from '@/components/shared/list-page-split';
import { ListPreview, ListPreviewRow } from '@/components/shared/list-rows';
import { Section } from '@/components/shared/section';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { SkeletonList } from '@/components/ui/skeleton-table';
import { TaskTabs, AreaTabs } from '@/components/aufgaben/aufgaben-tabs';
import { useOrganization } from '@/components/organization/organization-context';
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
export function useHideTaskSummary(count?: number) {
  const { activeOrg, switchTarget } = useOrganization();
  const wide = useMediaQuery('(min-width: 48rem)');
  return !wide && (count === 0 || (count === undefined && (switchTarget ?? activeOrg)?.role === 'employee'));
}

export function PhoneSummarySkeleton() {
  return <ButtonSkeleton size="nav">Zur Prüfung</ButtonSkeleton>;
}

export function AufgabenPageSkeleton() {
  const hide = useHideTaskSummary();
  return (
    <ListPageSkeleton
      title="Aufgaben"
      summary={hide ? undefined : null}
      phoneSummary={hide ? undefined : <PhoneSummarySkeleton />}
    >
      <AufgabenListSkeleton />
    </ListPageSkeleton>
  );
}
