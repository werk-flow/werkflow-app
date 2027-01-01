import { RegionLoadError } from '@/components/shared/region-load-error';
import { StaleRegion } from '@/components/shared/stale-region';
import { ContextualDocumentsSection } from '@/components/dokumente/contextual-documents-section';
import type { OrganizationDocument, ProjectJobDocumentGroup } from '@/lib/documents/types';
import { WorkArtifactsSection } from '../artifacts/work-artifacts-section';
import { PROJECT_DOCUMENTS } from '../job-detail/job-record-labels';
import { ProjectDetailTimeSummaryCard } from './project-detail-time-summary-card';
import { EMPLOYEE_FILES_NOTE } from './project-detail-status';
import type { ProjectDetailState } from './use-project-detail-state';

const NO_DOCUMENTS: OrganizationDocument[] = [];
const NO_DOCUMENT_GROUPS: ProjectJobDocumentGroup[] = [];
type ProjectRegionProps = { state: ProjectDetailState; office: boolean };

export function ProjectEvidence({
  state,
  office,
  currentUserId,
}: ProjectRegionProps & { currentUserId: string }) {
  const { artifacts, documents, documentsFailure } = state.reads;
  if (!artifacts.shown) return <RegionLoadError title="Arbeitsnachweise konnten nicht geladen werden" />;
  return (
    <StaleRegion {...artifacts.stale}>
      <WorkArtifactsSection
        bare
        targetType="project"
        targetId={state.liveProject.id}
        initialArtifacts={artifacts.shown}
        isManager={office}
        currentUserId={currentUserId}
        documents={documents.shown ?? NO_DOCUMENTS}
        documentsFailure={documentsFailure}
        evidenceRequirements={state.artifactEvidenceRequirements}
        instructionOptions={state.artifactInstructionOptions}
        timeEntryOptions={state.artifactTimeEntryOptions}
      />
    </StaleRegion>
  );
}

export function ProjectFiles({ state, office }: ProjectRegionProps) {
  const { liveProject } = state;
  const { documents, documentGroups, retryStaleFiles } = state.reads;
  if (!documents.shown) return <RegionLoadError title="Dokumente konnten nicht geladen werden" />;
  return (
    <StaleRegion {...documents.stale}>
      <ContextualDocumentsSection
        showCount
        groupPhotos={office}
        bare
        {...PROJECT_DOCUMENTS}
        {...(!office && { description: EMPLOYEE_FILES_NOTE })}
        documents={documents.shown}
        jobDocumentGroups={documentGroups.shown ?? NO_DOCUMENT_GROUPS}
        documentTarget={{ kind: 'project', projectId: liveProject.id }}
        contextLabel={liveProject.name}
        canUpload={office}
        canManage={office}
        retryStale={retryStaleFiles}
      />
    </StaleRegion>
  );
}

export function ProjectTime({ state }: Pick<ProjectRegionProps, 'state'>) {
  const { timeView, isLoadingTime, timeLoadError, projectTimeSummary } = state;
  return (
    <ProjectDetailTimeSummaryCard
      isLoadingTime={isLoadingTime}
      timeLoadError={timeLoadError}
      timeStale={timeView.isStale}
      onRetry={timeView.replace}
      projectTimeSummary={projectTimeSummary}
    />
  );
}
