import { ClipboardCheck } from 'lucide-react';
import type { ComponentProps } from 'react';

import type { Project } from '@/lib/jobs/types';
import type { WorkHandoverWorkspace } from '@/lib/work-handover/types';
import { WorkHandoverSummary, workHandoverActionLabel } from '../handover/work-handover-section';

/** The step to the project's Übergabe; null where the viewer does not review it or its read failed. */
export function projectHandover(
  workspace: WorkHandoverWorkspace | 'not_reviewer' | null,
  { projectNumber }: Pick<Project, 'projectNumber'>,
) {
  if (!workspace || workspace === 'not_reviewer') return null;
  const href = projectNumber
    ? `/auftraege/projekt/${encodeURIComponent(projectNumber)}/uebergabe`
    : `/auftraege/uebergaben/projekt/${workspace.targetId}`;
  return {
    step: { id: 'handover', icon: ClipboardCheck, label: workHandoverActionLabel(workspace), href },
    summary: (office?: ComponentProps<typeof WorkHandoverSummary>['office']) => (
      <WorkHandoverSummary {...(office && { office })} workspace={workspace} href={href} />
    ),
  };
}
