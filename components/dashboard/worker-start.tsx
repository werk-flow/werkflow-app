'use client';

import { lazy, Suspense, type ComponentType, type ReactElement } from 'react';

import { TodayRefreshOnStart } from '@/components/auftraege/work-pack/today-refresh-on-start';
import { useClockState } from '@/components/clock-state-context';
import { ListDay } from '@/components/shared/list-day';
import { useOrganization } from '@/components/organization/organization-context';
import { OnCallNowCard } from '@/components/on-call/on-call-now-card';
import { useAttentionCounts } from '@/components/realtime/attention-count-provider';
import { SectionError } from '@/components/ui/section-error';
import { useUserProfile } from '@/components/user/user-profile-context';
import { logError } from '@/lib/logging';
import type { WorkerStartSources } from './worker-start-content';
import { WorkerStartSkeleton } from './worker-start-skeleton';

/** The shell state the lazily loaded part follows; fixed, so that part's memo holds. */
const SOURCES: WorkerStartSources = {
  useClock: useClockState,
  useActionableCount: () => useAttentionCounts().actionableCount,
  useUserId: () => useUserProfile().profile?.id ?? null,
  useEmployeeOrgId: () => {
    const { activeOrg } = useOrganization();
    return activeOrg?.role === 'employee' ? activeOrg.orgId : null;
  },
};

/** A start page whose code cannot load (a chunk a deployment removed, a dropped connection). */
function WorkerStartLoadError(): ReactElement {
  return (
    <div className="mx-auto max-w-3xl" style={{ gridColumn: '1 / -1' }}>
      <SectionError
        title="Deine Startseite konnte nicht geladen werden"
        onRetry={() => window.location.reload()}
      />
    </div>
  );
}

// Loads after the page is usable: the server render carries only this reference, and every
// clock action renders the page again. The job page never loads this code.
async function loadWorkerStartContent(): Promise<{
  default: ComponentType<{ sources: WorkerStartSources }>;
}> {
  try {
    const { WorkerStartContent } = await import('./worker-start-content');
    return { default: WorkerStartContent };
  } catch (error) {
    logError('WorkerStart: start page code failed to load', error);
    return { default: WorkerStartLoadError };
  }
}

const WorkerStartContent = lazy(loadWorkerStartContent);

/**
 * The start page of a field worker (`employee`): today, the clock and the own Aufgaben, then
 * „Bereitschaft jetzt“, which every role's dashboard shows (on-call-now-card.tsx). It also mounts
 * E7's refresh of the day the phone keeps, so the page references one client module for the role:
 * the phone tab bar's link prefetches this page's code on every cold start.
 */
export function WorkerStart(): ReactElement {
  return (
    <>
      <TodayRefreshOnStart />
      <ListDay onCall={<OnCallNowCard />}>
        <Suspense fallback={<WorkerStartSkeleton />}>
          <WorkerStartContent sources={SOURCES} />
        </Suspense>
      </ListDay>
    </>
  );
}
