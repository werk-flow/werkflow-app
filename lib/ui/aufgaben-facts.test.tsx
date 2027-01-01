import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ClipboardCheck } from 'lucide-react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { taskHeading, taskLine } from '@/components/aufgaben/aufgaben-facts';
import { TaskEntry, TaskPreview } from '@/components/aufgaben/aufgaben-preview';
import type { AttentionTask } from '@/lib/attention/types';
import { inertRouter } from '@/lib/testing/inert-router';

test('a visit heading separates a job number containing a slash', () => {
  const task: AttentionTask = {
    sourceType: 'job_visit_review',
    sourceId: 'visit',
    jobLabel: 'A/12 · Heizung warten · Bad',
    jobHref: '/auftraege/A%2F12',
    outcome: 'partial',
    detail: 'Ersatzteil fehlt.',
    reporterName: 'Max Mustermann',
    reportedAt: '2026-10-10T09:00:00Z',
    maintenanceHref: null,
  };
  expect(taskHeading(task, task.jobLabel)).toEqual({ title: 'Heizung warten · Bad', number: 'A/12' });
});

test('equally named reports identify their work in the row and preview', () => {
  for (const [sourceId, targetLabel] of [
    ['1', 'Bad'],
    ['2', 'Keller'],
  ] as const) {
    const task: AttentionTask = {
      sourceType: 'work_artifact_review',
      sourceId,
      artifactTitle: 'Montage',
      artifactKind: 'work_report',
      revisionNumber: 1,
      targetLabel,
      targetHref: '/auftraege/A-' + sourceId,
      stateVersion: '1',
    };
    expect(taskLine(task, null)).toContain(targetLabel);
    const section = { key: 'artifact', title: 'Arbeitsnachweise', icon: ClipboardCheck } as const;
    expect(
      renderToStaticMarkup(<TaskPreview task={task} section={section} businessDate={undefined} />),
    ).toContain(`>${targetLabel}</dd>`);
    // The office's table and a field worker's phone draw the line differently.
    for (const desktop of [true, false]) {
      const row = renderToStaticMarkup(
        <AppRouterContext.Provider value={inertRouter}>
          <TaskEntry
            task={task}
            section={section}
            desktop={desktop}
            wrapDetails={!desktop}
            events={{ selected: false, onPreview: () => {}, onHover: () => {}, onLeave: () => {} }}
          />
        </AppRouterContext.Provider>,
      );
      expect(row.replace(/<[^>]*>/g, ' ')).toContain(targetLabel);
    }
  }
});
