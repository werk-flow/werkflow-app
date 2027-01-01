import type { ReactNode } from 'react';

import { OFFICE_START_SIDE_LABEL, OfficeStartTabs } from '@/components/dashboard/office-start-tabs';
import { KalenderPageSkeleton } from '@/components/loading-states/kalender-page-skeleton';
import { OnCallNowSkeleton } from '@/components/loading-states/on-call-now-skeleton';
import { OfficeStartSkeleton } from '@/components/loading-states/office-start-skeleton';
import { ListPanes } from '@/components/shared/list-panes';
import { Section } from '@/components/shared/section';

const PENDING = { kind: 'loading', skeleton: <OfficeStartSkeleton /> } as const;

/** The office's start page while it loads. Only Admin has `figures`, and with them the open decisions. */
export function OfficeStartPanesSkeleton({ figures }: { figures?: ReactNode }) {
  return (
    <ListPanes
      figures={figures}
      shown="result"
      tabs={<OfficeStartTabs loading />}
      result={<KalenderPageSkeleton embedded />}
      sideLabel={OFFICE_START_SIDE_LABEL}
      side={
        <>
          <OnCallNowSkeleton canPlan />
          {figures && <Section title="Braucht deine Entscheidung" state={PENDING} />}
          <Section title="Was jetzt ansteht" state={PENDING} />
        </>
      }
    />
  );
}
