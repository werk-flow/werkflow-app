import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import { createActivitySelection } from '@werkflow/domain/activity-selection';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { needsReview } from '@/clock/clock';

/** The clock's one step on an Einsatz. The end has no selection. */
type VisitClockStep =
  | { readonly kind: 'start' | 'switch'; readonly selection: TimeActivitySelection }
  | { readonly kind: 'end'; readonly selection: null };

/**
 * What the clock does on the job a screen shows, as on the web's work pack
 * (components/auftraege/work-pack/field-work-pack-time-section.tsx): it ends the time that runs on the
 * job, brings time that runs elsewhere over to it, or starts. Null for a session only the web can settle.
 */
export function visitClockStep(
  jobId: string,
  assignedToday: boolean,
  clock: LiveClockState,
): VisitClockStep | null {
  if (needsReview(clock)) return null;
  if (clock.isClockedIn && clock.activeJobId === jobId) return { kind: 'end', selection: null };
  if (!assignedToday) return null;
  return { kind: clock.isClockedIn ? 'switch' : 'start', selection: createActivitySelection('work', jobId) };
}
