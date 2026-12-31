'use client';

import { useMemo, type ReactNode } from 'react';
import { Building2, FolderOpen } from 'lucide-react';
import { NO_CLIENT, NO_PROJECT } from './job-record-labels';
import { JobRelations, JobProjectFact } from './job-record-facts';

import { Badge } from '@/components/ui/badge';
import { MetadataFieldEditor } from '@/components/shared/metadata-field-editor';
import { MetadataSection, type MetadataField } from '@/components/shared/metadata-section';
import { EntityLinkCard } from '@/components/shared/entity-link-card';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { Section } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { ContextualDocumentsSection } from '@/components/dokumente/contextual-documents-section';
import { JobMaterialsSection } from '@/components/inventar/job-materials-section';
import { OfficeMaterialsSection } from '@/components/inventar/office-materials-section';
import { ApplyWorkTemplateCard } from '@/components/arbeitsvorlagen/apply-work-template-card';
import type { WorkBillingParties } from '@/lib/billing-parties/types';
// Static here: the office job page is a daily journey, and its own chunk group
// would cost a request and the section's script on every open (lab.office.job-open).
import { BareWorkBillingPartiesSection } from '../shared/work-billing-parties-bare-loader';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { recordedVisitWindow } from '@/lib/work-artifacts/visit-window';
import { resolveChildState } from '@/lib/work-handover/project-state';
import { isTerminalWorkExecutionState } from '@/lib/work-lifecycle/types';
import {
  type JobWithDetails,
  type JobInstructionItemWithDetails,
  CLIENT_TYPE_LABELS,
} from '@/lib/jobs/types';
import type { OrganizationDocument } from '@/lib/documents/types';
import { JobInstructionItemsCard } from '../instructions/job-instruction-items-card';
import { JobQualificationSection } from './job-qualification-section';
import { JobDispatchSection } from './job-dispatch-section';
import { WorkArtifactsSection } from '../artifacts/work-artifacts-section';
import { JobDetailAssigneesCard } from './job-detail-assignees-card';
import { JobDetailTimeCard } from './job-detail-time-card';
import type { JobDetailTimeSummary } from './use-job-detail-time-summary';
import type { JobReads } from './use-job-reads';
import { workArtifactTimeOptions } from '@/lib/work-artifacts/time-options';
import type { IdsWaitingBasketLink } from '@/lib/ids/basket-schemas';

type JobDetailMainColumnProps = {
  liveJob: JobWithDetails;
  isAdminOrManager: boolean;
  currentUserId: string;
  reads: Pick<JobReads, 'instructions' | 'artifacts' | 'documents' | 'documentsFailure' | 'members'>;
  metadataFields: MetadataField[];
  record: boolean;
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
  'liveJob' | 'currentUserId' | 'timeEntries'
> & {
  members: JobReads['members'];
  instructionItems: JobInstructionItemWithDetails[] | null;
};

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

type JobDetailClientCardProps = {
  client: JobWithDetails['client'];
  isAdminOrManager: boolean;
  setShowClientDialog: (open: boolean) => void;
};

/** The customer card, or the empty card that opens the customer dialog. */
function JobDetailClientCard({ client, isAdminOrManager, setShowClientDialog }: JobDetailClientCardProps) {
  return client ? (
    <EntityLinkCard
      title={client.name}
      href={`/kunden/${client.id}`}
      icon={<Building2 className="size-5" />}
      badge={
        <Badge variant="outline" className="text-xs">
          {CLIENT_TYPE_LABELS[client.clientType]}
        </Badge>
      }
      metadata={[
        ...(client.email ? [{ label: 'E-Mail', value: client.email }] : []),
        ...(client.phone ? [{ label: 'Telefon', value: client.phone }] : []),
      ]}
    />
  ) : (
    <EntityLinkCard
      title=""
      href=""
      icon={<Building2 className="size-5" />}
      emptyState={{ text: NO_CLIENT }}
      onEmptyClick={isAdminOrManager ? () => setShowClientDialog(true) : undefined}
    />
  );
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
  record,
  liveJob,
  isAdminOrManager,
  currentUserId,
  reads,
  metadataFields,
  timeEntries,
  setShowClientDialog,
  billingParties,
  ordersSection,
  openAssignDialog,
  isUnassigning,
  handleUnassign,
}: JobDetailMainColumnProps) {
  const { instructions, artifacts, documents, members } = reads;
  const instructionItems = instructions.shown;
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
        <StaleRegion {...instructions.stale}>
          <JobInstructionItemsCard
            jobId={liveJob.id}
            initialItems={instructionItems}
            isAdminOrManager={isAdminOrManager}
            currentUserActor={currentUserActor}
          />
        </StaleRegion>
      ) : (
        <RegionLoadError title="Arbeitsschritte konnten nicht geladen werden" />
      )}

      {artifacts.shown ? (
        <StaleRegion {...artifacts.stale}>
          <WorkArtifactsSection
            bare={record}
            targetType="job"
            targetId={liveJob.id}
            initialArtifacts={artifacts.shown}
            isManager={isAdminOrManager}
            currentUserId={currentUserId}
            documents={documents.shown ?? NO_DOCUMENTS}
            documentsFailure={reads.documentsFailure}
            evidenceRequirements={artifactEvidenceRequirements}
            instructionOptions={artifactInstructionOptions}
            defaultSiteId={liveJob.site?.id}
            timeEntryOptions={artifactTimeEntryOptions}
            recordedVisit={artifactRecordedVisit}
          />
        </StaleRegion>
      ) : (
        <RegionLoadError title="Arbeitsnachweise konnten nicht geladen werden" />
      )}
    </>
  );
  return {
    ...jobFacts({ liveJob, record, metadataFields, isAdminOrManager, setShowClientDialog }),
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
  record,
  metadataFields,
  isAdminOrManager,
  setShowClientDialog,
}: Pick<
  JobDetailMainColumnProps,
  'liveJob' | 'record' | 'metadataFields' | 'isAdminOrManager' | 'setShowClientDialog'
>) {
  const details = (
    <MetadataSection
      {...(!record && { title: 'Details' })}
      fields={metadataFields}
      isEditable={isAdminOrManager}
      editor={MetadataFieldEditor}
      variant={record ? 'compact' : 'card'}
    />
  );
  return {
    details,
    template: isAdminOrManager && !isTerminalWorkExecutionState(resolveChildState(liveJob)) && (
      <ApplyWorkTemplateCard targetType="job" targetId={liveJob.id} />
    ),
    client: record ? (
      <JobRelations job={liveJob} onClient={() => setShowClientDialog(true)} />
    ) : (
      <JobDetailClientCard
        client={liveJob.client}
        isAdminOrManager={isAdminOrManager}
        setShowClientDialog={setShowClientDialog}
      />
    ),
  };
}

type JobDetailSideColumnProps = {
  liveJob: JobWithDetails;
  projectInfo: JobWithDetails['project'];
  record: boolean;
  isAdminOrManager: boolean;
  reads: Pick<JobReads, 'documents' | 'retryStaleFiles' | 'lines' | 'catalog'>;
  waitingIdsBaskets?: readonly IdsWaitingBasketLink[] | undefined;
  isLoadingTime: boolean;
  isTimeStale: boolean;
  retryTime: () => Promise<void>;
  timeSummary: JobDetailTimeSummary | null;
  setShowProjectDialog: (open: boolean) => void;
  /** The „Projektleitung“ of a standalone job for Admin and Büro; null elsewhere. */
  workLeadSection: ReactNode;
};

const recordMaterialFailure = {
  kind: 'failed',
  message: 'Material konnte nicht geladen werden',
  detail: 'Du kannst den Auftrag weiter ansehen.',
} as const;

export function jobSideParts({
  record,
  liveJob,
  projectInfo,
  isAdminOrManager,
  reads,
  waitingIdsBaskets,
  isLoadingTime,
  isTimeStale,
  retryTime,
  timeSummary,
  setShowProjectDialog,
  workLeadSection,
}: JobDetailSideColumnProps) {
  const { lines, catalog } = reads;
  const MaterialsSection = isAdminOrManager ? OfficeMaterialsSection : JobMaterialsSection;
  const project = record ? (
    <JobProjectFact project={projectInfo} onProject={() => setShowProjectDialog(true)} />
  ) : (
    <>
      {projectInfo?.projectNumber ? (
        <EntityLinkCard
          title={projectInfo.name}
          href={`/auftraege/projekt/${encodeURIComponent(projectInfo.projectNumber)}`}
          icon={<FolderOpen className="size-5" />}
          metadata={[
            {
              label: 'Projektnummer',
              value: projectInfo.projectNumber,
            },
          ]}
        />
      ) : (
        <EntityLinkCard
          title=""
          href=""
          icon={<FolderOpen className="size-5" />}
          emptyState={{ text: NO_PROJECT }}
          onEmptyClick={isAdminOrManager ? () => setShowProjectDialog(true) : undefined}
        />
      )}

      {workLeadSection}
    </>
  );
  return {
    project,
    lead: workLeadSection,
    dispatch: <JobDispatchSection jobId={liveJob.id} />,
    stock: lines.shown ? (
      <StaleRegion {...lines.stale}>
        <MaterialsSection
          jobId={liveJob.id}
          initialLines={lines.shown}
          inventoryItems={catalog.items}
          locations={catalog.locations}
          catalogFailure={catalog.failure}
          workCancelled={liveJob.executionState === 'cancelled'}
          waitingIdsBaskets={waitingIdsBaskets}
        />
      </StaleRegion>
    ) : record ? (
      <Section title="Material" state={recordMaterialFailure} />
    ) : (
      <RegionLoadError title="Material und Inventar konnten nicht geladen werden" />
    ),
    qualification: isAdminOrManager && (
      <JobQualificationSection jobId={liveJob.id} canEdit={isAdminOrManager} />
    ),
    files: jobDocuments({ ...reads, liveJob, isAdminOrManager }),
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

function jobDocuments({
  documents,
  retryStaleFiles,
  liveJob,
  isAdminOrManager,
}: Pick<JobDetailSideColumnProps, 'liveJob' | 'isAdminOrManager'> &
  Pick<JobReads, 'documents' | 'retryStaleFiles'>) {
  return documents.shown ? (
    <StaleRegion {...documents.stale}>
      <ContextualDocumentsSection
        bare
        showCount
        emphasizeUpload={false}
        title="Dokumente & Bilder"
        description="Lade Dateien zu diesem Auftrag hoch oder verknüpfe vorhandene Dokumente."
        documents={documents.shown}
        documentTarget={{ kind: 'job', jobId: liveJob.id }}
        contextLabel={liveJob.title}
        canUpload
        canManage={isAdminOrManager}
        retryStale={retryStaleFiles}
      />
    </StaleRegion>
  ) : (
    <RegionLoadError title="Dokumente und Bilder konnten nicht geladen werden" />
  );
}
