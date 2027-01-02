import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { taskFacts, taskLine } from '@/components/aufgaben/aufgaben-facts';
import { TaskRow } from '@/components/aufgaben/aufgaben-task-row';
import type { AttentionTask } from '@/lib/attention/types';

test('same-day approvals identify the session in the link name, list and preview', () => {
  for (const time of ['09:10–11:40', '12:20–13:30']) {
    const task: AttentionTask = {
      sourceType: 'time_session_approval',
      sourceId: time,
      personName: 'Max Muster',
      date: '2026-12-26',
      time,
      jobTitle: null,
      openSinceDays: 0,
    };
    const row = renderToStaticMarkup(<TaskRow task={task} />);
    expect(row).toContain(`aria-label="Zeitfreigabe von Max Muster öffnen, 26.12.2026, ${time}"`);
    expect(taskLine(task, null)).toContain(time);
    expect(Object.values(taskFacts(task, null))).toContain(time);
  }
});
