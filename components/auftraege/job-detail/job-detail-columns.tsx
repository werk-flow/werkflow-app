'use client';

import { useMemo, type ReactNode } from 'react';
import { JOB_DOCUMENTS } from './job-record-labels';
import { JobRelations, JobProjectFact } from './job-record-facts';

import { MetadataFieldEditor } from '@/components/shared/metadata-field-editor';
import { MetadataSection, type MetadataField } from '@/components/shared/metadata-section';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { Section } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { ContextualDocumentsSection } from '@/components/dokumente/contextual-documents-section';
import { OfficeMaterialsSection } from '@/components/inventar/office-materials-section';
import { ApplyWorkTemplateCard } from '@/components/arbeitsvorlagen/apply-work-template-card';
import type { WorkBillingParties } from '@/lib/billing-parties/types';
// Static here: the office job page is a daily journey, and its own chunk group
// would cost a request and the section's script on every open (lab.office.job-open).
import { BareWorkBillingPartiesSection } from '../shared/work-billing-parties-bare-loader';
import { resolveChildState } from '@/lib/work-handover/project-state';
import { isTerminalWorkExecutionState } from '@/lib/work-lifecycle/types';
import type { JobInstructionItemWithDetails, JobWithDetails } from '@/lib/jobs/types';
import type { OrganizationDocument } from '@/lib/documents/types';
import { JobInstructionItemsCard } from '../instructions/job-instruction-items-card';
import { JobQualificationSection } from './job-qualification-section';
import { JobDispatchSection } from './job-dispatch-section';
import { JobDetailAssigneesCard } from './job-detail-assignees-card';
import { JobEvidenceSection, JobTimeSection } from './job-recorded-time';
import type { JobReads } from './use-job-reads';
import type { IdsWaitingBasketLink } from '@/lib/ids/basket-schemas';

type JobDetailMainColumnProps = {
  liveJob: JobWithDetails;
  currentUserId: string;
  reads: Pick<JobReads, 'instructions' | 'artifacts' | 'documents' | 'documentsFailure' | 'members'>;
  metadataFields: MetadataField[];
  setShowClientDialog: (open: boolean) => void;
  billingParties: WorkBillingParties | undefined;
  ordersSection: ReactNode;
  openAssignDialog: () => void;
  isUnassigning: (userId: string) => boolean;
  handleUnassign: (userId: string) => Promise<void>;
};

type JobDetailMainColumnOptionsInput = Pick<JobDetailMainColumnProps, 'liveJob' | 'currentUserId'> & {
  members: JobReads['members'];
  instructionItems: JobInstructionItemWithDetails[] | null;
};

/** The acting user and the instruction and evidence options the work evidence section offers. */
function useJobDetailMainColumnOptions({
  liveJob,
  currentUserId,
  members,
  instructionItems,
}: JobDetailMainColumnOptionsInput) {
  const currentUserActor = useMemo(() => {
    const currentMember = members.find((member) => member.userId === currentUserId);

    if (currentMember) {
      return {
        userId: currentMember.userId,
        firstName: currentMember.firstName || null,
        lastName: currentMember.lastName || null,
        email: null,
        avatarPath: null,
      };
    }

    const currentAssignment = liveJob.assignments.find((assignment) => assignment.userId === currentUserId);

    if (!currentAssignment) return null;

    return {
      userId: currentAssignment.userId,
      firstName: currentAssignment.firstName,
      lastName: currentAssignment.lastName,
      email: currentAssignment.email,
      avatarPath: currentAssignment.avatarPath,
    };
  }, [currentUserId, liveJob.assignments, members]);
  const artifactEvidenceRequirements = useMemo(
    () => (instructionItems ?? []).flatMap((item) => item.evidenceRequirements),
    [instructionItems],
  );
  const artifactInstructionOptions = useMemo(
    () => (instructionItems ?? []).map((item) => ({ id: item.id, label: item.content })),
    [instructionItems],
  );

  return {
    currentUserActor,
    artifactEvidenceRequirements,
    artifactInstructionOptions,
  };
}

/** The office's Auftraggeber and Rechnungsempfänger, with the site and customer the job already holds. */
function jobBillingSection(liveJob: JobWithDetails, billingParties: WorkBillingParties | undefined) {
  return (
    <BareWorkBillingPartiesSection
      bare
      kind="job"
      id={liveJob.id}
      initialParties={billingParties}
      site={liveJob.site ?? null}
      workClient={liveJob.client}
      workClientId={liveJob.client?.id ?? null}
    />
  );
}

const NO_DOCUMENTS: OrganizationDocument[] = [];

export function useJobMainParts({
  liveJob,
  currentUserId,
  reads,
  metadataFields,
  setShowClientDialog,
  billingParties,
  ordersSection,
  openAssignDialog,
  isUnassigning,
  handleUnassign,
}: JobDetailMainColumnProps) {
  const { instructions, artifacts, documents, members } = reads;
  const instructionItems = instructions.shown;
  const { currentUserActor, artifactEvidenceRequirements, artifactInstructionOptions } =
    useJobDetailMainColumnOptions({ liveJob, currentUserId, members, instructionItems });

  const work = (
    <>
      {instructionItems ? (
        <StaleRegion {...instructions.stale}>
          <JobInstructionItemsCard
            jobId={liveJob.id}
            initialItems={instructionItems}
            isAdminOrManager
            currentUserActor={currentUserActor}
          />
        </StaleRegion>
      ) : (
        <RegionLoadError title="Arbeitsschritte konnten nicht geladen werden" />
      )}

      {artifacts.shown ? (
        <StaleRegion {...artifacts.stale}>
          <JobEvidenceSection
            targetId={liveJob.id}
            initialArtifacts={artifacts.shown}
            isManager
            currentUserId={currentUserId}
            documents={documents.shown ?? NO_DOCUMENTS}
            documentsFailure={reads.documentsFailure}
            evidenceRequirements={artifactEvidenceRequirements}
            instructionOptions={artifactInstructionOptions}
            defaultSiteId={liveJob.site?.id}
          />
        </StaleRegion>
      ) : (
        <RegionLoadError title="Arbeitsnachweise konnten nicht geladen werden" />
      )}
    </>
  );
  return {
    ...jobFacts({ liveJob, metadataFields, setShowClientDialog }),
    work,
    orders: ordersSection,
    billing: jobBillingSection(liveJob, billingParties),
    team: (
      <JobDetailAssigneesCard
        assignments={liveJob.assignments}
        openAssignDialog={openAssignDialog}
        isUnassigning={isUnassigning}
        handleUnassign={handleUnassign}
      />
    ),
  };
}

function jobFacts({
  liveJob,
  metadataFields,
  setShowClientDialog,
}: Pick<JobDetailMainColumnProps, 'liveJob' | 'metadataFields' | 'setShowClientDialog'>) {
  const details = (
    <MetadataSection fields={metadataFields} isEditable editor={MetadataFieldEditor} variant="compact" />
  );
  return {
    details,
    template: !isTerminalWorkExecutionState(resolveChildState(liveJob)) && (
      <ApplyWorkTemplateCard targetType="job" targetId={liveJob.id} />
    ),
    client: <JobRelations job={liveJob} onClient={() => setShowClientDialog(true)} />,
  };
}

type JobDetailSideColumnProps = {
  liveJob: JobWithDetails;
  projectInfo: JobWithDetails['project'];
  reads: Pick<JobReads, 'documents' | 'retryStaleFiles' | 'lines' | 'catalog' | 'members'>;
  waitingIdsBaskets?: readonly IdsWaitingBasketLink[] | undefined;
  setShowProjectDialog: (open: boolean) => void;
  /** The „Projektleitung“ of the job, or of its project. */
  workLeadSection: ReactNode;
};

const recordMaterialFailure = {
  kind: 'failed',
  message: 'Material konnte nicht geladen werden',
  detail: 'Du kannst den Auftrag weiter ansehen.',
} as const;

export function jobSideParts({
  liveJob,
  projectInfo,
  reads,
  waitingIdsBaskets,
  setShowProjectDialog,
  workLeadSection,
}: JobDetailSideColumnProps) {
  const { lines, catalog } = reads;
  return {
    project: <JobProjectFact project={projectInfo} onProject={() => setShowProjectDialog(true)} />,
    lead: workLeadSection,
    dispatch: <JobDispatchSection jobId={liveJob.id} />,
    stock: lines.shown ? (
      <StaleRegion {...lines.stale}>
        <OfficeMaterialsSection
          jobId={liveJob.id}
          initialLines={lines.shown}
          inventoryItems={catalog.items}
          locations={catalog.locations}
          catalogFailure={catalog.failure}
          workCancelled={liveJob.executionState === 'cancelled'}
          waitingIdsBaskets={waitingIdsBaskets}
        />
      </StaleRegion>
    ) : (
      <Section title="Material" state={recordMaterialFailure} />
    ),
    qualification: <JobQualificationSection jobId={liveJob.id} canEdit />,
    files: jobDocuments({ ...reads, liveJob }),
    time: (
      <JobTimeSection
        jobId={liveJob.id}
        assignments={liveJob.assignments}
        members={reads.members}
        progressTargetMinutes={liveJob.plannedWorkingMinutes}
      />
    ),
  };
}

function jobDocuments({
  documents,
  retryStaleFiles,
  liveJob,
}: Pick<JobDetailSideColumnProps, 'liveJob'> & Pick<JobReads, 'documents' | 'retryStaleFiles'>) {
  return documents.shown ? (
    <StaleRegion {...documents.stale}>
      <ContextualDocumentsSection
        bare
        showCount
        {...JOB_DOCUMENTS}
        documents={documents.shown}
        documentTarget={{ kind: 'job', jobId: liveJob.id }}
        contextLabel={liveJob.title}
        canUpload
        canManage
        retryStale={retryStaleFiles}
      />
    </StaleRegion>
  ) : (
    <RegionLoadError title="Dokumente und Bilder konnten nicht geladen werden" />
  );
}
