import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ClipboardCheck } from 'lucide-react';
import { taskHeading, taskLine } from '@/components/aufgaben/aufgaben-facts';
import { TaskPreview } from '@/components/aufgaben/aufgaben-preview';
import type { AttentionTask } from '@/lib/attention/types';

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
  }
});
