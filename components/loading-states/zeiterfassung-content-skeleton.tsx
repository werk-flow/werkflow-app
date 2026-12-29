'use client';

import { Plus } from 'lucide-react';
import { useSearchParams } from 'next/navigation';

import { useManualEntryCopy } from '@/components/manual-entry-copy';
import { useOrganization } from '@/components/organization/organization-context';
import { useAttentionCounts } from '@/components/realtime/attention-count-provider';
import { PageHeaderActions } from '@/components/shared/page-action';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { PendingApprovalsSkeleton } from '@/components/zeiterfassung/pending-approvals-layout';
import { VacationApprovalsSkeleton } from '@/components/zeiterfassung/vacation-approvals-layout';
import { EntryHistorySkeleton } from '@/components/zeiterfassung/entry-history-skeleton';
import { TimeCorrectionRequestsSkeleton } from '@/components/zeiterfassung/time-correction-requests-skeleton';
import { TimeViewTabs } from '@/components/zeiterfassung/time-view-tabs';
import { TimeViews } from '@/components/zeiterfassung/zeiterfassung-dashboard-layout';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { timeViewOf } from '@/components/zeiterfassung/time-view';
import { ZeiterfassungDashboardSkeleton } from './zeiterfassung-dashboard-skeleton';

function TimeApprovalsSkeleton({ office }: { office: boolean }) {
  return (
    <VacationApprovalsSkeleton plansWork={office}>
      <TimeCorrectionRequestsSkeleton mode="approvals" />
      <PendingApprovalsSkeleton />
    </VacationApprovalsSkeleton>
  );
}

function TimeHistorySkeleton({ office }: { office: boolean }) {
  return (
    <div className="space-y-8">
      <TimeCorrectionRequestsSkeleton mode="history" />
      <div className="space-y-4">
        <Skeleton className="h-6 w-28" />
        <div className="flex flex-col gap-3 sm:flex-row">
          {/* From, to, the office's person, and the state: a label over a field. */}
          {Array.from({ length: office ? 4 : 3 }, (_, index) => (
            <Skeleton key={index} className="h-16 w-full" />
          ))}
        </div>
        <EntryHistorySkeleton layout={office ? 'entries' : 'activities'} />
      </div>
    </div>
  );
}

/** The views while their data loads: the tabs the role gets, and the view the address opens. */
export function ZeiterfassungContentSkeleton() {
  const { activeOrg, switchTarget } = useOrganization();
  const tab = useSearchParams().get('tab');
  const office = activeOrg !== null && canDoOfficeWork(activeOrg.role);
  // The office approves. Whether another person does is read with the page; until then an open approval,
  // which counts only for a person who may decide it, says so. The address grants nothing, and during a
  // switch the count is still the one of the organization being left.
  const { approvalsCount } = useAttentionCounts();
  const approves = office || (switchTarget === null && approvalsCount > 0);
  const view = timeViewOf(tab, approves);
  return (
    <TimeViews>
      <TimeViewTabs loading approves={approves} />
      {view === 'overview' ? (
        <ZeiterfassungDashboardSkeleton />
      ) : view === 'approvals' ? (
        <TimeApprovalsSkeleton office={office} />
      ) : (
        <TimeHistorySkeleton office={office} />
      )}
    </TimeViews>
  );
}

/** The route's content while loading: the page's action in the area header above the views. */
export function ZeiterfassungOverviewSkeleton() {
  const { title } = useManualEntryCopy();
  return (
    <>
      <PageHeaderActions>
        <ButtonSkeleton variant="outline">
          <Plus />
          {title}
        </ButtonSkeleton>
      </PageHeaderActions>
      <PageHeaderActions phone>
        <IconButtonSkeleton />
      </PageHeaderActions>
      <ZeiterfassungContentSkeleton />
    </>
  );
}
