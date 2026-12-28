import { cn } from '@/lib/utils';
import { scheduleLampColor, type ScheduleState } from '../status-classes';

export const PROJECT_FACTS_GRID = 'mt-3 grid gap-2.5 gap-x-5 lg:grid-cols-3';
export const PROJECT_READINESS =
  'Projektweite Einsatzbereitschaft wird aus den einzelnen Aufträgen beurteilt.';
export const SCHEDULE_LABELS: Record<ScheduleState, string> = {
  green: 'Im Zeitplan',
  yellow: 'Leicht verzögert',
  red: 'Stark verzögert',
};

export function TrafficLight({ status }: { status: ScheduleState }) {
  const label = SCHEDULE_LABELS[status];
  return (
    <div
      role="img"
      aria-label={label}
      title={label}
      className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-1.5 py-0.5"
    >
      {(['red', 'yellow', 'green'] as const).map((lamp) => (
        <span
          key={lamp}
          aria-hidden="true"
          className={cn('size-2.5 rounded-full shrink-0 transition-colors', scheduleLampColor(lamp, status))}
        />
      ))}
    </div>
  );
}
