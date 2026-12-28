import { RegionLoadError } from '@/components/shared/region-load-error';
import { ClipboardCheck } from 'lucide-react';
import type { ProjectDetailSectionProps } from './project-detail-content';
import { WorkHandoverSummary, workHandoverActionLabel } from '../handover/work-handover-section';
import { OriginRequestLine } from '../shared/origin-request-line';
import { WorkRequestEntriesSection } from '../shared/work-request-entries-section';
import { WorkLifecycleCard, WorkLifecycleLoadError } from '../lifecycle/work-lifecycle-card';

/** The office record places the lifecycle above the jobs. Employees read it here. */
export function projectOverview({ content, state: { liveProject } }: ProjectDetailSectionProps) {
  const { lifecycleSnapshot, handoverWorkspace, isAdminOrManager, originRequest } = content;
  const workspace = handoverWorkspace === 'not_reviewer' ? null : handoverWorkspace;
  const handover = workspace
    ? {
        id: 'handover',
        icon: ClipboardCheck,
        label: workHandoverActionLabel(workspace),
        href: liveProject.projectNumber
          ? `/auftraege/projekt/${encodeURIComponent(liveProject.projectNumber)}/uebergabe`
          : `/auftraege/uebergaben/projekt/${workspace.targetId}`,
      }
    : null;
  const render = (promoted = false) => (
    <>
      {isAdminOrManager ? <OriginRequestLine originRequest={originRequest} /> : null}
      <div className="mb-6">
        {!isAdminOrManager &&
          (lifecycleSnapshot ? (
            <WorkLifecycleCard
              initialSnapshot={lifecycleSnapshot}
              targetLabel={liveProject.name}
              isManager={isAdminOrManager}
              // An assigned employee reads the project's work state; every project transition is a manager's.
              readOnly={!isAdminOrManager}
            />
          ) : (
            <WorkLifecycleLoadError />
          ))}
        {handoverWorkspace === null && (
          <RegionLoadError title="Die Übergabe konnte nicht geladen werden" className="mt-4" />
        )}
        {handover && workspace && (
          <div className="mt-4">
            <WorkHandoverSummary
              {...(isAdminOrManager && { office: promoted ? 'promoted' : 'secondary' })}
              workspace={workspace}
              href={handover.href}
            />
          </div>
        )}
      </div>
      {isAdminOrManager ? (
        <WorkRequestEntriesSection kind="project" id={liveProject.id} className="mb-6" />
      ) : null}
    </>
  );
  return { handover, render };
}
