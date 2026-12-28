'use client';
import { ListPageSkeleton } from '@/components/shared/list-page-frame';
import { ListPageSplit } from '@/components/shared/list-page-split';
import { ListPreview, ListPreviewRow } from '@/components/shared/list-rows';
import { Section } from '@/components/shared/section';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { SkeletonList } from '@/components/ui/skeleton-table';
import { TaskTabs, AreaTabs } from '@/components/aufgaben/aufgaben-tabs';
import { useOrganization } from '@/components/organization/organization-context';
import { useAttentionCounts } from '@/components/realtime/attention-count-provider';
import { useMediaQuery } from '@/hooks/use-media-query';

export function AufgabenListSkeleton({ fieldWorker }: { fieldWorker: boolean }) {
  const desktop = useMediaQuery('(min-width: 80rem)');
  return (
    <ListPageSplit
      tabs={<TaskTabs desktop={desktop} loading />}
      filters={!fieldWorker && <AreaTabs loading />}
      phoneFilter={!fieldWorker && <ButtonSkeleton variant="outline">Bereich: Alle</ButtonSkeleton>}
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
        desktop && (
          <ListPreview
            loading
            heading={null}
            title=""
            meta={!fieldWorker && <ButtonSkeleton size="sm">Zur Prüfung</ButtonSkeleton>}
            facts={<SkeletonList count={1} variant="record" />}
          >
            <ButtonSkeleton>{fieldWorker ? 'Öffnen' : 'Zur Zeiterfassung'}</ButtonSkeleton>
          </ListPreview>
        )
      }
      notes={desktop && <Section title="Benachrichtigungen" count={null} state={{ kind: 'loading' }} />}
    />
  );
}
export function useTaskLayout(count?: number) {
  const { activeOrg, switchTarget } = useOrganization();
  const { approvalsCount } = useAttentionCounts();
  const wide = useMediaQuery('(min-width: 48rem)');
  // During a switch the badge still belongs to the organization being left.
  const pendingCount = switchTarget ? 0 : approvalsCount;
  const fieldWorker = (switchTarget ?? activeOrg)?.role === 'employee';
  const hide = !fieldWorker && !wide && (count ?? pendingCount) === 0;
  const phonePlaceholder = hide ? undefined : fieldWorker ? null : (
    <ButtonSkeleton size="nav">Zur Prüfung</ButtonSkeleton>
  );
  return { fieldWorker, hide, phonePlaceholder };
}

export function AufgabenPageSkeleton() {
  const { fieldWorker, hide, phonePlaceholder } = useTaskLayout();
  return (
    <ListPageSkeleton title="Aufgaben" summary={hide ? undefined : null} phoneSummary={phonePlaceholder}>
      <AufgabenListSkeleton fieldWorker={fieldWorker} />
    </ListPageSkeleton>
  );
}
