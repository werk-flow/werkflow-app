import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { TaskRow } from '@/components/aufgaben/aufgaben-task-row';

// The route by number refuses a job that belongs to a project. lib/attention/handover-tasks.test.ts proves the target.
test('a handover opens its own target, also when the job has a number', () => {
  const row = renderToStaticMarkup(
    <TaskRow
      task={{
        sourceType: 'work_handover_review',
        sourceId: 'j-1',
        targetType: 'job',
        targetNumber: 'A-j-1',
        targetLabel: 'A-j-1 · Auftrag j-1',
        targetHref: '/auftraege/uebergaben/auftrag/j-1',
        packageState: 'missing',
        completedOn: '2026-10-01',
        stateVersion: 'job:1:0',
      }}
    />,
  );
  expect(row).toContain('href="/auftraege/uebergaben/auftrag/j-1"');
});
