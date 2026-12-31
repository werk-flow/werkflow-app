'use client';

import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { lazy, Suspense, useCallback, useState, type ComponentType, type ReactElement } from 'react';

import { TodayRefreshOnStart } from '@/components/auftraege/work-pack/today-refresh-on-start';
import { useClockState } from '@/components/clock-state-context';
import { FieldActionSlot } from '@/components/shared/field-record-slots';
import { useBusinessDayRefresh } from '@/hooks/use-business-day-refresh';
import { ListDay, ListDayParts } from '@/components/shared/list-day';
import { useOrganization } from '@/components/organization/organization-context';
import { OnCallNowCard } from '@/components/on-call/on-call-now-card';
import { useAttentionCounts } from '@/components/realtime/attention-count-provider';
import { SectionError } from '@/components/ui/section-error';
import { useUserProfile } from '@/components/user/user-profile-context';
import { logError } from '@/lib/logging';
import type { WorkerStartSources, WorkerStartPart } from './worker-start-content';
import { WorkerStartClock, WorkerStartTasks } from './worker-start-sections';
import { WorkerStartBody, ClockPlaceholder, SchedulePlaceholder } from './worker-start-skeleton';

/** The shell state the lazily loaded part follows; fixed, so that part's memo holds. */
const SOURCES: WorkerStartSources = {
  useClock: useClockState,
  useUserId: () => useUserProfile().profile?.id ?? null,
  useEmployeeOrgId: () => {
    const { activeOrg } = useOrganization();
    return activeOrg?.role === 'employee' ? activeOrg.orgId : null;
  },
};

/** A start page whose code cannot load (a chunk a deployment removed, a dropped connection). */
function WorkerStartLoadError({ part }: WorkerStartPart): ReactElement {
  if (part === 'clock') return <span>Zeiterfassung öffnen</span>;

  return (
    <div className="mx-auto max-w-3xl">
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
  default: ComponentType<WorkerStartPart>;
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

function PersonalTasks() {
  return <WorkerStartTasks count={useAttentionCounts().actionableCount} />;
}

/** Keep the action outside the scroller, above the room the shell reserves for the clock. */
export function WorkerStart(): ReactElement {
  const { profile } = useUserProfile();
  const [today, setToday] = useState(getBusinessTodayIso);
  useBusinessDayRefresh(useCallback(() => setToday(getBusinessTodayIso()), []));
  const [currentHost, setCurrentHost] = useState<HTMLDivElement | null>(null);
  const [dock, setDock] = useState<HTMLDivElement | null>(null);
  return (
    <>
      <TodayRefreshOnStart />
      <WorkerStartBody firstName={profile?.firstName ?? null}>
        <ListDay onCall={<OnCallNowCard employeeDay />}>
          <div className="contents" data-testid="worker-start">
            <ListDayParts
              now={
                <>
                  {/* Shell updates can replace a pending boundary. Only its text may suspend. */}
                  <WorkerStartClock>
                    <Suspense fallback={<ClockPlaceholder />}>
                      <WorkerStartContent sources={SOURCES} today={today} part="clock" />
                    </Suspense>
                  </WorkerStartClock>
                  <div className="contents" ref={setCurrentHost} />
                </>
              }
              schedule={
                <FieldActionSlot.Provider value={dock}>
                  <Suspense fallback={<SchedulePlaceholder />}>
                    <WorkerStartContent
                      sources={SOURCES}
                      today={today}
                      part="schedule"
                      currentHost={currentHost}
                    />
                  </Suspense>
                </FieldActionSlot.Provider>
              }
              personal={<PersonalTasks />}
            />
          </div>
        </ListDay>
      </WorkerStartBody>
      <div
        ref={setDock}
        data-pattern-region="primary"
        className="shrink-0 border-t px-4 py-2.5 pb-3 empty:hidden md:hidden"
      />
    </>
  );
}
