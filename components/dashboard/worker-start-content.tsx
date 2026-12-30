'use client';

import { memo, type ReactElement } from 'react';
import { createPortal } from 'react-dom';

import { useHydrated } from '@/hooks/use-hydrated';
import { useOnline } from '@/lib/field-sync/device/shown-clock';
import { currentAssignment, type StartClock } from './worker-start-rows';
import { WorkerStartCurrent } from './worker-start-current';
import { workerStartClockView } from './worker-start-clock';
import { useWorkerStartDay } from './worker-start-day';
import { clockLines, WorkerStartEinsaetze } from './worker-start-sections';

/**
 * The shell state the start page follows, read through hooks the page part hands in
 * (worker-start.tsx). This lazily loaded part imports no shell context module: a lazy chunk that
 * does makes Turbopack split the (app) layout's start-up code into one more script, which every
 * field cold start loads (werk-flow/werkflow-planning#489).
 */
export type WorkerStartSources = {
  useClock: () => StartClock;
  useUserId: () => string | null;
  /** The active organization while the person works in it as `employee`, else null. */
  useEmployeeOrgId: () => string | null;
};

type StartProps = { sources: WorkerStartSources; today: string };
export type WorkerStartPart = StartProps &
  ({ part: 'clock' } | { part: 'schedule'; currentHost: HTMLDivElement | null });

function ClockSummary({ sources, today }: StartProps) {
  const clock = sources.useClock();
  // The shell clock can answer before this boundary hydrates. Client revisits already have its value.
  return clockLines(useHydrated() ? workerStartClockView(clock, today) : { kind: 'loading' });
}

// One device read supplies both the rows and the matching visit beside the clock.
function Schedule({ sources, today, currentHost }: Extract<WorkerStartPart, { part: 'schedule' }>) {
  const day = useWorkerStartDay(sources.useUserId(), sources.useEmployeeOrgId());
  const online = useOnline();
  const clock = sources.useClock();
  const current =
    online && day.stored && !day.failure ? currentAssignment(clock, day.stored.snapshot, today) : null;
  return (
    <>
      {current && currentHost && createPortal(<WorkerStartCurrent assignment={current} />, currentHost)}
      <WorkerStartEinsaetze {...day} online={online} current={current} />
    </>
  );
}

export const WorkerStartContent = memo(function WorkerStartContent(props: WorkerStartPart): ReactElement {
  if (props.part === 'schedule') return <Schedule {...props} />;
  return <ClockSummary {...props} />;
});
