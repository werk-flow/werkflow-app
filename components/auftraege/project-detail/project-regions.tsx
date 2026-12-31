import { RegionLoadError } from '@/components/shared/region-load-error';
import { StaleRegion } from '@/components/shared/stale-region';
import { ContextualDocumentsSection } from '@/components/dokumente/contextual-documents-section';
import type { OrganizationDocument, ProjectJobDocumentGroup } from '@/lib/documents/types';
import { WorkArtifactsSection } from '../artifacts/work-artifacts-section';
import { ProjectDetailTimeSummaryCard } from './project-detail-time-summary-card';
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

export function ProjectFiles({
  state,
  office,
  pageStale = false,
}: ProjectRegionProps & {
  /** The whole page shows its last read, so its files are outdated too. */
  pageStale?: boolean;
}) {
  const { liveProject } = state;
  const { documents, documentGroups } = state.reads;
  if (!documents.shown) return <RegionLoadError title="Dokumente konnten nicht geladen werden" />;
  return (
    <StaleRegion {...documents.stale}>
      <ContextualDocumentsSection
        showCount={office}
        groupPhotos={office}
        bare
        title="Dokumente"
        {...(!office && { description: 'Projektdateien und verknüpfte Auftragsdokumente an einem Ort.' })}
        documents={documents.shown}
        jobDocumentGroups={documentGroups.shown ?? NO_DOCUMENT_GROUPS}
        documentTarget={{ kind: 'project', projectId: liveProject.id }}
        contextLabel={liveProject.name}
        emphasizeUpload={false}
        canUpload={office}
        canManage={office}
        // An open dialog stands outside the inert region, so it holds its own write back.
        retryStale={
          pageStale || documents.stale.stale
            ? async () => {
                await documents.stale.onRetry();
              }
            : undefined
        }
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
