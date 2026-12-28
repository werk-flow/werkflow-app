import { useEffect, useState } from 'react';

import { AufgabenTaskSection } from '@/components/aufgaben/aufgaben-task-section';
import { toWorkHandoverTasks } from '@/lib/attention/handover-tasks';
import type { AttentionTask } from '@/lib/attention/types';
import type { RefusedPhoneSettlement } from '@/components/aufgaben/use-refused-phone-settlement';

/** Five finished jobs wait for handover review: three show, two wait behind „Alle anzeigen“. */
const HANDOVER_TASKS = toWorkHandoverTasks(
  [1, 2, 3, 4, 5].map((day) => ({
    id: `00000000-0000-4000-8000-00000000000${day}`,
    job_number: `A-2026-00${day}`,
    title: day === 2 ? '' : `Wartung ${day}`,
    execution_version: 1,
    project_id: day === 1 ? 'project-without-number' : null,
    updated_at: `2026-10-0${day}T08:00:00Z`,
    actual_completion_date: `2026-10-0${day}`,
  })),
  [],
  [],
  [],
  [],
);

/** A colleague asked Admin for their account to be deleted. */
const ACCOUNT_DELETION: AttentionTask = {
  sourceType: 'account_deletion_request',
  sourceId: '00000000-0000-4000-8000-000000000011',
  userId: '00000000-0000-4000-8000-000000000012',
  personName: 'Erika Musterfrau',
  requestedAt: '2026-10-05T08:00:00Z',
};

/** No task here is refused phone work; the 'aufgaben' fixture settles one. */
const NO_SETTLEMENT: RefusedPhoneSettlement = { settle: () => Promise.resolve(), failures: new Map() };

export function TaskSectionsContractFixture() {
  return <AufgabenTaskSection tasks={[...HANDOVER_TASKS, ACCOUNT_DELETION]} settlement={NO_SETTLEMENT} />;
}

/**
 * Aufgaben opened at its handover section: the tasks arrive after the page,
 * as the overview read does, below a page of other content.
 */
export function TaskSectionsAnchorContractFixture() {
  const [tasks, setTasks] = useState<typeof HANDOVER_TASKS>([]);
  useEffect(() => {
    const timer = setTimeout(() => setTasks(HANDOVER_TASKS), 300);
    return () => clearTimeout(timer);
  }, []);
  return (
    <>
      <div style={{ height: 3000 }} />
      <AufgabenTaskSection tasks={tasks} settlement={NO_SETTLEMENT} />
    </>
  );
}
