'use client';

import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import {
  lazy,
  Suspense,
  useCallback,
  useLayoutEffect,
  useState,
  type ComponentType,
  type ReactElement,
} from 'react';

import { TodayRefreshOnStart } from '@/components/auftraege/work-pack/today-refresh-on-start';
import { useClockState } from '@/components/clock-state-context';
import { FieldActionSlot } from '@/components/shared/field-record-slots';
import { useBusinessDayRefresh } from '@/hooks/use-business-day-refresh';
import { ListDay, ListDayDock, ListDayParts, listDaySummaryLines } from '@/components/shared/list-day';
import { useOrganization } from '@/components/organization/organization-context';
import { Section } from '@/components/shared/section';
import { OnCallNowCard } from '@/components/on-call/on-call-now-card';
import { useAttentionCounts } from '@/components/realtime/attention-count-provider';
import { SectionError } from '@/components/ui/section-error';
import { useUserProfile } from '@/components/user/user-profile-context';
import { logError } from '@/lib/logging';
import type { WorkerStartSources, WorkerStartPart } from './worker-start-content';
import { WorkerStartClock, WorkerStartTasks } from './worker-start-sections';
import { CALENDAR_ACTION, EinsaetzeSkeleton, WorkerStartBody } from './worker-start-skeleton';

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
function WorkerStartLoadError(props: WorkerStartPart): ReactElement {
  const onCount = props.part === 'schedule' ? props.onCount : undefined;
  useLayoutEffect(() => onCount?.(undefined), [onCount]);
  if (props.part === 'clock') return <span>Zeiterfassung öffnen</span>;

  return (
    <SectionError
      title="Deine Startseite konnte nicht geladen werden"
      onRetry={() => window.location.reload()}
    />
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

/** The heading and its calendar link stand from the first frame, so a late day never takes their focus. */
function DaySchedule({ today, currentHost }: { today: string; currentHost: HTMLDivElement | null }) {
  const [count, setCount] = useState<string | null | undefined>(null);
  return (
    <Section
      title="Dein Tag"
      action={CALENDAR_ACTION}
      count={count}
      state={{
        kind: 'ready',
        content: (
          <Suspense fallback={<EinsaetzeSkeleton />}>
            <WorkerStartContent
              sources={SOURCES}
              today={today}
              part="schedule"
              currentHost={currentHost}
              onCount={setCount}
            />
          </Suspense>
        ),
      }}
    />
  );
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
          <ListDayParts
            now={
              // Shell updates can replace a pending boundary. Only its text may suspend.
              <WorkerStartClock>
                <Suspense fallback={listDaySummaryLines()}>
                  <WorkerStartContent sources={SOURCES} today={today} part="clock" />
                </Suspense>
              </WorkerStartClock>
            }
            visit={setCurrentHost}
            schedule={
              <FieldActionSlot.Provider value={dock}>
                <DaySchedule today={today} currentHost={currentHost} />
              </FieldActionSlot.Provider>
            }
            personal={<PersonalTasks />}
          />
        </ListDay>
      </WorkerStartBody>
      <ListDayDock ref={setDock} />
    </>
  );
}
