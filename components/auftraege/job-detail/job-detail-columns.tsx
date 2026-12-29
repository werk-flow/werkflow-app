'use client';

import { useMemo, type ReactNode } from 'react';
import { jobSectionHeading } from '../shared/job-section-heading';
import { JobRelations, JobProjectFact } from './job-record-facts';

import { MetadataFieldEditor } from '@/components/shared/metadata-field-editor';
import { MetadataSection, type MetadataField } from '@/components/shared/metadata-section';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { ContextualDocumentsSection } from '@/components/dokumente/contextual-documents-section';
import { JobMaterialsSection } from '@/components/inventar/job-materials-section';
import { ApplyWorkTemplateCard } from '@/components/arbeitsvorlagen/apply-work-template-card';
import type { WorkArtifactSummary } from '@/lib/work-artifacts/types';
import type { WorkBillingParties } from '@/lib/billing-parties/types';
// Static here: the office job page is a daily journey, and its own chunk group
// would cost a request and the section's script on every open (lab.office.job-open).
import { BareWorkBillingPartiesSection } from '../shared/work-billing-parties-bare-loader';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { recordedVisitWindow } from '@/lib/work-artifacts/visit-window';
import { resolveChildState } from '@/lib/work-handover/project-state';
import { isTerminalWorkExecutionState } from '@/lib/work-lifecycle/types';
import type { JobWithDetails, JobInstructionItemWithDetails } from '@/lib/jobs/types';
import type { OrganizationDocument } from '@/lib/documents/types';
import type { InventoryLocation, InventoryPickerOption, JobMaterialLine } from '@/lib/inventory/types';
import type { OrgMemberOption } from '../shared/employee-multi-select';
import { JobInstructionItemsCard } from '../instructions/job-instruction-items-card';
import { JobQualificationSection } from './job-qualification-section';
import { JobDispatchSection } from './job-dispatch-section';
import { WorkArtifactsSection } from '../artifacts/work-artifacts-section';
import { JobDetailAssigneesCard } from './job-detail-assignees-card';
import { JobDetailTimeCard } from './job-detail-time-card';
import type { JobDetailTimeSummary } from './use-job-detail-time-summary';
import { workArtifactTimeOptions } from '@/lib/work-artifacts/time-options';
import type { IdsWaitingBasketLink } from '@/lib/ids/basket-schemas';

type JobDetailMainColumnProps = {
  liveJob: JobWithDetails;
  isAdminOrManager: boolean;
  currentUserId: string;
  members: OrgMemberOption[];
  metadataFields: MetadataField[];
  // Null: the server read failed, and the region shows the failure.
  instructionItems: JobInstructionItemWithDetails[] | null;
  initialArtifacts: WorkArtifactSummary[] | null;
  documents: OrganizationDocument[] | null;
  timeEntries: TimeEntry[];
  setShowClientDialog: (open: boolean) => void;
  billingParties: WorkBillingParties | undefined;
  ordersSection: ReactNode;
  openAssignDialog: () => void;
  isUnassigning: (userId: string) => boolean;
  handleUnassign: (userId: string) => Promise<void>;
};

type JobDetailMainColumnOptionsInput = Pick<
  JobDetailMainColumnProps,
  'liveJob' | 'currentUserId' | 'members' | 'instructionItems' | 'timeEntries'
>;

/** The acting user and the instruction, evidence and time options the work evidence section offers. */
function useJobDetailMainColumnOptions({
  liveJob,
  currentUserId,
  members,
  instructionItems,
  timeEntries,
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
  const artifactTimeEntryOptions = useMemo(
    () => workArtifactTimeOptions(timeEntries, { jobId: liveJob.id }),
    [liveJob.id, timeEntries],
  );
  const artifactRecordedVisit = useMemo(
    () => recordedVisitWindow(timeEntries, { jobId: liveJob.id, userId: currentUserId, now: new Date() }),
    [currentUserId, liveJob.id, timeEntries],
  );

  return {
    currentUserActor,
    artifactEvidenceRequirements,
    artifactInstructionOptions,
    artifactTimeEntryOptions,
    artifactRecordedVisit,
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

export function useJobMainParts({
  liveJob,
  isAdminOrManager,
  currentUserId,
  members,
  metadataFields,
  instructionItems,
  initialArtifacts,
  documents,
  timeEntries,
  setShowClientDialog,
  billingParties,
  ordersSection,
  openAssignDialog,
  isUnassigning,
  handleUnassign,
}: JobDetailMainColumnProps) {
  const {
    currentUserActor,
    artifactEvidenceRequirements,
    artifactInstructionOptions,
    artifactTimeEntryOptions,
    artifactRecordedVisit,
  } = useJobDetailMainColumnOptions({ liveJob, currentUserId, members, instructionItems, timeEntries });

  const work = (
    <>
      {instructionItems ? (
        <JobInstructionItemsCard
          jobId={liveJob.id}
          initialItems={instructionItems}
          isAdminOrManager={isAdminOrManager}
          currentUserActor={currentUserActor}
        />
      ) : (
        <RegionLoadError title="Arbeitsschritte konnten nicht geladen werden" />
      )}

      {initialArtifacts ? (
        <WorkArtifactsSection
          bare
          targetType="job"
          targetId={liveJob.id}
          initialArtifacts={initialArtifacts}
          isManager={isAdminOrManager}
          currentUserId={currentUserId}
          documents={documents ?? []}
          evidenceRequirements={artifactEvidenceRequirements}
          instructionOptions={artifactInstructionOptions}
          defaultSiteId={liveJob.site?.id}
          timeEntryOptions={artifactTimeEntryOptions}
          recordedVisit={artifactRecordedVisit}
        />
      ) : (
        <RegionLoadError title="Arbeitsnachweise konnten nicht geladen werden" />
      )}
    </>
  );
  return {
    ...jobFacts({ liveJob, metadataFields, isAdminOrManager, setShowClientDialog }),
    work,
    orders: isAdminOrManager && ordersSection,
    billing: isAdminOrManager && jobBillingSection(liveJob, billingParties),
    team: (
      <JobDetailAssigneesCard
        assignments={liveJob.assignments}
        isAdminOrManager={isAdminOrManager}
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
  isAdminOrManager,
  setShowClientDialog,
}: Pick<
  JobDetailMainColumnProps,
  'liveJob' | 'metadataFields' | 'isAdminOrManager' | 'setShowClientDialog'
>) {
  const details = (
    <MetadataSection
      fields={metadataFields}
      isEditable={isAdminOrManager}
      editor={MetadataFieldEditor}
      variant="compact"
    />
  );
  return {
    details,
    template: isAdminOrManager && !isTerminalWorkExecutionState(resolveChildState(liveJob)) && (
      <ApplyWorkTemplateCard targetType="job" targetId={liveJob.id} />
    ),
    client: <JobRelations job={liveJob} onClient={() => setShowClientDialog(true)} />,
  };
}

type JobDetailSideColumnProps = {
  liveJob: JobWithDetails;
  projectInfo: JobWithDetails['project'];
  isAdminOrManager: boolean;
  // Null: the server read failed, and the region shows the failure.
  documents: OrganizationDocument[] | null;
  materialLines: JobMaterialLine[] | null;
  inventoryItems: InventoryPickerOption[] | null;
  inventoryLocations: InventoryLocation[] | null;
  waitingIdsBaskets?: readonly IdsWaitingBasketLink[] | undefined;
  isLoadingTime: boolean;
  isTimeStale: boolean;
  retryTime: () => Promise<void>;
  timeSummary: JobDetailTimeSummary | null;
  setShowProjectDialog: (open: boolean) => void;
  /** The „Projektleitung“ of a standalone job for Admin and Büro; null elsewhere. */
  workLeadSection: ReactNode;
};

export function jobSideParts({
  liveJob,
  projectInfo,
  isAdminOrManager,
  documents,
  materialLines,
  inventoryItems,
  inventoryLocations,
  waitingIdsBaskets,
  isLoadingTime,
  isTimeStale,
  retryTime,
  timeSummary,
  setShowProjectDialog,
  workLeadSection,
}: JobDetailSideColumnProps) {
  return {
    project: <JobProjectFact project={projectInfo} onProject={() => setShowProjectDialog(true)} />,
    lead: workLeadSection,
    dispatch: <JobDispatchSection jobId={liveJob.id} />,
    stock:
      materialLines && inventoryItems && inventoryLocations ? (
        <JobMaterialsSection
          jobId={liveJob.id}
          initialLines={materialLines}
          inventoryItems={inventoryItems}
          locations={inventoryLocations}
          isAdminOrManager={isAdminOrManager}
          workCancelled={liveJob.executionState === 'cancelled'}
          waitingIdsBaskets={waitingIdsBaskets}
        />
      ) : (
        jobMaterialFailure(isAdminOrManager, materialLines?.length)
      ),
    qualification: isAdminOrManager && (
      <JobQualificationSection jobId={liveJob.id} canEdit={isAdminOrManager} />
    ),
    files: jobDocuments({ documents, liveJob, isAdminOrManager }),
    time: (
      <JobDetailTimeCard
        isLoadingTime={isLoadingTime}
        isTimeStale={isTimeStale}
        retryTime={retryTime}
        progressTargetMinutes={liveJob.plannedWorkingMinutes}
        timeSummary={timeSummary}
      />
    ),
  };
}

function jobMaterialFailure(isAdminOrManager: boolean, lineCount: number | undefined) {
  if (!isAdminOrManager) {
    return <RegionLoadError title="Material und Inventar konnten nicht geladen werden" />;
  }
  return (
    <section aria-label="Material">
      {jobSectionHeading({ title: 'Material', count: lineCount ?? 0 })}
      <RegionLoadError title="Material konnte nicht geladen werden">
        Du kannst den Auftrag weiter ansehen, aber hier gerade kein Material planen.
      </RegionLoadError>
    </section>
  );
}

function jobDocuments({
  documents,
  liveJob,
  isAdminOrManager,
}: Pick<JobDetailSideColumnProps, 'documents' | 'liveJob' | 'isAdminOrManager'>) {
  return documents ? (
    <ContextualDocumentsSection
      bare
      showCount
      emphasizeUpload={false}
      title="Dokumente & Bilder"
      description="Lade Dateien zu diesem Auftrag hoch oder verknüpfe vorhandene Dokumente."
      documents={documents}
      documentTarget={{ kind: 'job', jobId: liveJob.id }}
      contextLabel={liveJob.title}
      canUpload
      canManage={isAdminOrManager}
    />
  ) : (
    <RegionLoadError title="Dokumente und Bilder konnten nicht geladen werden" />
  );
}
