'use client';

import { memo, useCallback, useState, type ReactElement } from 'react';

import { useBusinessDayRefresh } from '@/hooks/use-business-day-refresh';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { useOnline } from '@/lib/field-sync/device/shown-clock';
import { ListDayParts } from '@/components/shared/list-day';
import { currentAssignment, type StartClock } from './worker-start-rows';
import { WorkerStartCurrent } from './worker-start-current';
import { workerStartClockView } from './worker-start-clock';
import { useWorkerStartDay } from './worker-start-day';
import {
  clockLines,
  taskCount,
  WorkerStartClock,
  WorkerStartEinsaetze,
  WorkerStartTasks,
} from './worker-start-sections';

/**
 * The shell state the start page follows, read through hooks the page part hands in
 * (worker-start.tsx). This lazily loaded part imports no shell context module: a lazy chunk that
 * does makes Turbopack split the (app) layout's start-up code into one more script, which every
 * field cold start loads (werk-flow/werkflow-planning#489).
 */
export type WorkerStartSources = {
  useClock: () => StartClock;
  useActionableCount: () => number;
  useUserId: () => string | null;
  /** The active organization while the person works in it as `employee`, else null. */
  useEmployeeOrgId: () => string | null;
};

type SourcesProps = { sources: WorkerStartSources };

/** The only component that follows the attention counts. */
function TaskCount({ sources }: SourcesProps): ReactElement | null {
  return taskCount(sources.useActionableCount());
}

/** The clock identifies the current job. Only the scoped device snapshot supplies its details. */
export const WorkerStartContent = memo(function WorkerStartContent({ sources }: SourcesProps): ReactElement {
  const day = useWorkerStartDay(sources.useUserId(), sources.useEmployeeOrgId());
  const online = useOnline();
  const clock = sources.useClock();
  const [today, setToday] = useState(getBusinessTodayIso);
  useBusinessDayRefresh(useCallback(() => setToday(getBusinessTodayIso()), []));
  const current =
    online && day.stored && !day.failure ? currentAssignment(clock, day.stored.snapshot, today) : null;
  return (
    <div className="contents" data-testid="worker-start">
      <ListDayParts
        now={
          <>
            <WorkerStartClock>{clockLines(workerStartClockView(clock, today))}</WorkerStartClock>
            {current && <WorkerStartCurrent assignment={current} />}
          </>
        }
        schedule={<WorkerStartEinsaetze {...day} online={online} current={current} />}
        personal={
          <WorkerStartTasks>
            <TaskCount sources={sources} />
          </WorkerStartTasks>
        }
      />
    </div>
  );
});
