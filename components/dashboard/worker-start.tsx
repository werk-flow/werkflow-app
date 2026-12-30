'use client';

import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { lazy, Suspense, useCallback, useState, type ComponentType, type ReactElement } from 'react';

import { TodayRefreshOnStart } from '@/components/auftraege/work-pack/today-refresh-on-start';
import { useClockState } from '@/components/clock-state-context';
import { FieldActionSlot } from '@/components/shared/field-record-slots';
import { PageBody } from '@/components/shared/page-shell';
import { SectionTitle } from '@/components/shared/section-title';
import { useBusinessDayRefresh } from '@/hooks/use-business-day-refresh';
import { useMountedWallClockTick } from '@/hooks/use-wall-clock-tick';
import { greeting } from '@/lib/ui/greeting';
import { cn, formatBerlin } from '@/lib/utils';
import { ListDay, ListDayParts } from '@/components/shared/list-day';
import { useOrganization } from '@/components/organization/organization-context';
import { OnCallNowCard } from '@/components/on-call/on-call-now-card';
import { useAttentionCounts } from '@/components/realtime/attention-count-provider';
import { SectionError } from '@/components/ui/section-error';
import { useUserProfile } from '@/components/user/user-profile-context';
import { logError } from '@/lib/logging';
import type { WorkerStartSources, WorkerStartPart } from './worker-start-content';
import { WorkerStartClock, WorkerStartTasks } from './worker-start-sections';
import {
  GREETING_CLASS,
  GreetingSkeleton,
  ClockPlaceholder,
  SchedulePlaceholder,
} from './worker-start-skeleton';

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

/** Only the greeting follows the hour. The recorded time and saved day have their own refresh rules. */
function WorkerGreeting() {
  const { profile } = useUserProfile();
  const instant = useMountedWallClockTick(60 * 60 * 1000);
  if (instant === null) return <GreetingSkeleton />;
  const now = new Date(instant);
  const [weekday] = formatBerlin(now, 'longWeekdayDate').split(',');
  const date = formatBerlin(now, 'longDate').replace(/\s+\d{4}$/, '');
  return (
    <div className="mb-6">
      <SectionTitle as="h2" className={cn(GREETING_CLASS, 'text-foreground wrap-anywhere')}>
        {greeting(now, profile?.firstName ?? null)}
      </SectionTitle>
      <p className="mt-1 text-action text-muted-foreground">
        {weekday}, {date}
      </p>
    </div>
  );
}

function PersonalTasks() {
  return <WorkerStartTasks count={useAttentionCounts().actionableCount} />;
}

/** Keep the action outside the scroller, above the room the shell reserves for the clock. */
export function WorkerStart(): ReactElement {
  const [today, setToday] = useState(getBusinessTodayIso);
  useBusinessDayRefresh(useCallback(() => setToday(getBusinessTodayIso()), []));
  const [currentHost, setCurrentHost] = useState<HTMLDivElement | null>(null);
  const [dock, setDock] = useState<HTMLDivElement | null>(null);
  return (
    <>
      <TodayRefreshOnStart />
      <PageBody className="pt-3 md:px-8 md:pt-7 2xl:px-10 2xl:pt-8">
        <WorkerGreeting />
        <div data-pattern-region="results">
          <ListDay onCall={<OnCallNowCard />}>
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
        </div>
      </PageBody>
      <div
        ref={setDock}
        data-pattern-region="primary"
        className="shrink-0 border-t px-4 py-2.5 pb-3 empty:hidden md:hidden"
      />
    </>
  );
}
