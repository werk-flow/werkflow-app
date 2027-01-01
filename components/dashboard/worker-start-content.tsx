'use client';

import type { FieldSyncTodayAssignment } from '@werkflow/contracts/today';
import { Component, memo, useLayoutEffect, type ReactElement } from 'react';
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
type ScheduleProps = StartProps & {
  currentHost: HTMLDivElement | null;
  /** The heading stands outside this part. It hears how many visits the day has, none without a day. */
  onCount: (count: string | undefined) => void;
};
export type WorkerStartPart = (StartProps & { part: 'clock' }) | (ScheduleProps & { part: 'schedule' });

function ClockSummary({ sources, today }: StartProps) {
  const clock = sources.useClock();
  // The shell clock can answer before this boundary hydrates. Client revisits already have its value.
  return clockLines(useHydrated() ? workerStartClockView(clock, today) : { kind: 'loading' });
}

type VisitSlotProps = { host: HTMLDivElement | null; assignment: FieldSyncTodayAssignment | null };
type FocusPosition = { body: HTMLElement; target: Element; top: number };

// Measure before React inserts or removes the visit and its dock action, then keep the
// same keyboard target in place before paint. Never scroll back to a control the user left.
class VisitSlot extends Component<VisitSlotProps, unknown, FocusPosition | null> {
  getSnapshotBeforeUpdate(previous: VisitSlotProps): FocusPosition | null {
    const { host, assignment } = this.props;
    const shown = Boolean(host && assignment);
    if (!host || shown === Boolean(previous.host && previous.assignment)) return null;
    const target = document.activeElement;
    if (!target?.matches(':focus-visible')) return null;
    const body = host.closest<HTMLElement>('[data-page-body]');
    if (!body?.contains(target)) return null;
    const bounds = target.getBoundingClientRect();
    const viewport = body.getBoundingClientRect();
    if (bounds.top < viewport.top || bounds.bottom > viewport.bottom) return null;
    return { body, target, top: bounds.top };
  }

  componentDidUpdate(_previous: VisitSlotProps, _state: unknown, position?: FocusPosition | null) {
    if (!position || document.activeElement !== position.target) return;
    const { body, target, top } = position;
    const bounds = target.getBoundingClientRect();
    body.scrollTop += Math.max(bounds.top - top, bounds.bottom - body.getBoundingClientRect().bottom);
  }

  render() {
    const { host, assignment } = this.props;
    return host && assignment && createPortal(<WorkerStartCurrent assignment={assignment} />, host);
  }
}

// One device read supplies both the rows and the matching visit beside the clock.
function WorkerStartSchedule({ sources, today, currentHost, onCount }: ScheduleProps) {
  const day = useWorkerStartDay(sources.useUserId(), sources.useEmployeeOrgId());
  const online = useOnline();
  const clock = sources.useClock();
  const current =
    online && day.stored && !day.failure ? currentAssignment(clock, day.stored.snapshot, today) : null;
  const visits = day.stored?.snapshot.assignments.reduce((total, job) => total + job.visits.length, 0);
  // Before paint, so the count arrives with its rows.
  useLayoutEffect(() => {
    onCount(visits === undefined ? undefined : visits === 1 ? '1 Einsatz' : `${visits} Einsätze`);
  }, [onCount, visits]);
  return (
    <>
      <VisitSlot host={currentHost} assignment={current} />
      <WorkerStartEinsaetze
        stored={day.stored}
        settled={day.settled}
        ended={day.ended}
        waited={day.waited}
        failure={day.failure}
        online={online}
        current={current}
      />
    </>
  );
}

export const WorkerStartContent = memo(function WorkerStartContent(props: WorkerStartPart): ReactElement {
  const { sources, today } = props;
  return props.part === 'clock' ? (
    <ClockSummary sources={sources} today={today} />
  ) : (
    <WorkerStartSchedule
      sources={sources}
      today={today}
      currentHost={props.currentHost}
      onCount={props.onCount}
    />
  );
});
