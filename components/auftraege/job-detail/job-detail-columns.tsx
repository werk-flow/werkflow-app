'use client';

import { useMemo, type ReactNode } from 'react';
import { Building2, FolderOpen } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { MetadataFieldEditor } from '@/components/shared/metadata-field-editor';
import { MetadataSection, type MetadataField } from '@/components/shared/metadata-section';
import { EntityLinkCard } from '@/components/shared/entity-link-card';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { ContextualDocumentsSection } from '@/components/dokumente/contextual-documents-section';
import { JobMaterialsSection } from '@/components/inventar/job-materials-section';
import { ApplyWorkTemplateCard } from '@/components/arbeitsvorlagen/apply-work-template-card';
import type { WorkArtifactSummary } from '@/lib/work-artifacts/types';
import type { WorkBillingParties } from '@/lib/billing-parties/types';
// Static here: the office job page is a daily journey, and its own chunk group
// would cost a request and the section's script on every open (lab.office.job-open).
import { WorkBillingPartiesSection } from '../shared/work-billing-parties-loaders';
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
import type { InventoryLocation, InventoryPickerOption, JobMaterialLine } from '@/lib/inventory/types';
import type { OrgMemberOption } from '../shared/employee-multi-select';
import { JobInstructionItemsCard } from '../instructions/job-instruction-items-card';
import { JobQualificationSection } from './job-qualification-section';
import { JobDispatchSection } from './job-dispatch-section';
import { WorkArtifactsSection } from '../artifacts/work-artifacts-section';
import { JobDetailAssigneesCard } from './job-detail-assignees-card';
import { JobDetailTimeCard } from './job-detail-time-card';
import type { JobDetailTimeSummary } from './use-job-detail-time-summary';
import { formatBerlinDateTime } from '@/lib/utils';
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
    () =>
      timeEntries
        .filter((entry) => entry.jobId === liveJob.id && entry.entryType === 'clock_in')
        .map((entry) => ({
          id: entry.canonicalSegmentId ?? entry.id,
          label: formatBerlinDateTime(entry.timestamp),
          sourceType: entry.canonicalSegmentId ? ('time_segment' as const) : ('time_entry' as const),
        })),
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
      emptyState={{ text: 'Kein Kunde zugewiesen' }}
      onEmptyClick={isAdminOrManager ? () => setShowClientDialog(true) : undefined}
    />
  );
}

/** The office's Auftraggeber and Rechnungsempfänger, with the site and customer the job already holds. */
function jobBillingSection(liveJob: JobWithDetails, billingParties: WorkBillingParties | undefined) {
  return (
    <WorkBillingPartiesSection
      kind="job"
      id={liveJob.id}
      initialParties={billingParties}
      site={liveJob.site ?? null}
      workClient={liveJob.client}
      workClientId={liveJob.client?.id ?? null}
    />
  );
}

/** Left column: details, instructions, work evidence, customer and assigned employees. */
export function JobDetailMainColumn({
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

  return (
    <div className="space-y-6">
      <MetadataSection
        title="Details"
        fields={metadataFields}
        isEditable={isAdminOrManager}
        editor={MetadataFieldEditor}
      />

      {isAdminOrManager && ordersSection}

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

      {isAdminOrManager && !isTerminalWorkExecutionState(resolveChildState(liveJob)) && (
        <ApplyWorkTemplateCard targetType="job" targetId={liveJob.id} />
      )}

      <JobDetailClientCard
        client={liveJob.client}
        isAdminOrManager={isAdminOrManager}
        setShowClientDialog={setShowClientDialog}
      />

      {isAdminOrManager && jobBillingSection(liveJob, billingParties)}

      {/* Assigned Employees */}
      <JobDetailAssigneesCard
        assignments={liveJob.assignments}
        isAdminOrManager={isAdminOrManager}
        openAssignDialog={openAssignDialog}
        isUnassigning={isUnassigning}
        handleUnassign={handleUnassign}
      />
    </div>
  );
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

/** Right column: project, dispatch, materials, qualifications, documents and recorded time. */
export function JobDetailSideColumn({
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
  return (
    <div className="space-y-6">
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
          emptyState={{ text: 'Keinem Projekt zugeordnet' }}
          onEmptyClick={isAdminOrManager ? () => setShowProjectDialog(true) : undefined}
        />
      )}

      {workLeadSection}

      <JobDispatchSection jobId={liveJob.id} />

      {materialLines && inventoryItems && inventoryLocations ? (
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
        <RegionLoadError title="Material und Inventar konnten nicht geladen werden" />
      )}
      {isAdminOrManager && <JobQualificationSection jobId={liveJob.id} canEdit={isAdminOrManager} />}

      {documents ? (
        <ContextualDocumentsSection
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
      )}

      {/* Zeiterfassung und Aktivität */}
      <JobDetailTimeCard
        isLoadingTime={isLoadingTime}
        isTimeStale={isTimeStale}
        retryTime={retryTime}
        progressTargetMinutes={liveJob.plannedWorkingMinutes}
        timeSummary={timeSummary}
      />
    </div>
  );
}
