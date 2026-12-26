import { formatBerlinDateTime } from '@/lib/utils';
import type { RefusedPhoneTask } from './use-refused-phone-settlement';

/** When the phone says the work was captured. The device's clock can be wrong, so the time is the phone's. */
function capturedText({ capturedAt }: RefusedPhoneTask): string {
  return `Laut Handy am ${formatBerlinDateTime(capturedAt)}`;
}

/** Where an entry comes from, as one text: when the work was captured, and its job. */
export function refusedPhoneOrigin(task: RefusedPhoneTask): string {
  return [capturedText(task), task.jobNumber, task.jobTitle].filter(Boolean).join(' · ');
}

/** The same on screen, where the job number never breaks at its hyphens. */
export function RefusedPhoneOrigin({ task }: { task: RefusedPhoneTask }) {
  return (
    <>
      {capturedText(task)}
      {task.jobNumber && (
        <>
          {' · '}
          <span className="whitespace-nowrap">{task.jobNumber}</span>
        </>
      )}
      {task.jobTitle && ` · ${task.jobTitle}`}
    </>
  );
}
