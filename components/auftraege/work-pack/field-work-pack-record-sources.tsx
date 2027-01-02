import { JobFilesSection } from '@/components/auftraege/work-pack/job-files-section';
import { JobInstructionItemsCard } from '@/components/auftraege/instructions/job-instruction-items-card';
import { FieldWorkArtifactsSection } from '@/components/auftraege/work-pack/field-work-artifacts-section';
import { FieldWorkPackSource } from '@/components/auftraege/work-pack/field-work-pack-source';
import { FieldWorkPackTimeSection } from '@/components/auftraege/work-pack/field-work-pack-time-section';
import { JobMaterialsSection } from '@/components/inventar/job-materials-section';
import { FieldWorkHandoverStatus } from '@/components/auftraege/handover/work-handover-section';
import type { JobWithDetails } from '@/lib/jobs/types';
import type { FieldWorkPackData } from './field-work-pack-data';

type FieldWorkPackRecordProps = {
  job: JobWithDetails;
  currentUserId: string;
  data: FieldWorkPackData;
};

/** Handover status, instructions, work artifacts and documents of the job. */
export function fieldRecordSources({ job, currentUserId, data }: FieldWorkPackRecordProps) {
  const { handoverStatusResult, instructionItemsResult, instructionItems, currentUserActor, readOnly } = data;
  const lifecycle = data.lifecycleResult;
  const workCompleted = readOnly && lifecycle.success && lifecycle.snapshot.executionState !== 'cancelled';
  const { timeResult, timeEntries, materialLinesResult, materialLines } = data;
  return {
    handover: (
      <FieldWorkPackSource
        sourceId={`${job.id}:handover`}
        success={handoverStatusResult.success}
        title="Übergabestand nicht verfügbar"
        description="Der Übergabestand konnte nicht geladen werden. Bitte lade ihn erneut, bevor du dich darauf verlässt."
      >
        {handoverStatusResult.success ? (
          <FieldWorkHandoverStatus status={handoverStatusResult.status} />
        ) : null}
      </FieldWorkPackSource>
    ),
    steps: (
      <FieldWorkPackSource
        sourceId={`${job.id}:instructions`}
        success={instructionItemsResult.success}
        title="Arbeitsschritte nicht verfügbar"
        description="Schritte und erwartete Nachweise konnten nicht geladen werden. Bitte lade sie erneut, bevor du dich darauf verlässt."
      >
        {instructionItemsResult.success ? (
          <JobInstructionItemsCard
            jobId={job.id}
            initialItems={instructionItems}
            isAdminOrManager={false}
            currentUserActor={currentUserActor}
            readOnly={workCompleted ? 'completed' : readOnly}
          />
        ) : null}
      </FieldWorkPackSource>
    ),
    proofs: <FieldWorkPackArtifactsSource job={job} currentUserId={currentUserId} data={data} />,
    photos: <FieldWorkPackDocumentsSource job={job} data={data} />,
    // A failed history read keeps the independent clock usable.
    time: (
      <FieldWorkPackTimeSection
        jobId={job.id}
        currentUserId={currentUserId}
        entries={timeEntries}
        loadError={!timeResult.success}
        readOnly={readOnly}
      />
    ),
    material: (
      <FieldWorkPackSource
        sourceId={`${job.id}:materials`}
        success={materialLinesResult.success}
        title="Material nicht verfügbar"
        description="Materialbedarf und Bewegungen konnten nicht geladen werden. Es wird kein Bestand als verfügbar angenommen."
      >
        {materialLinesResult.success ? (
          // Not keyed by the booked quantities: the section's live view
          // reads fresh lines itself, and a remount on the next route
          // refresh closed a dialog the worker had just opened (A1-39).
          <JobMaterialsSection
            jobId={job.id}
            initialLines={materialLines}
            inventoryItems={[]}
            locations={[]}
            readOnly={readOnly}
          />
        ) : null}
      </FieldWorkPackSource>
    ),
  };
}

/** Progress and evidence recorded on the job. */
function FieldWorkPackArtifactsSource({ job, currentUserId, data }: FieldWorkPackRecordProps) {
  const {
    artifactsResult,
    documents,
    evidenceRequirements,
    instructionItems,
    timeEntryOptions,
    recordedVisit,
    readOnly,
  } = data;
  return (
    <FieldWorkPackSource
      sourceId={`${job.id}:artifacts`}
      success={artifactsResult.success}
      title="Arbeitsnachweise nicht verfügbar"
      description="Fortschritt und Nachweise konnten nicht geladen werden. Bitte lade die Seite erneut, bevor du etwas dokumentierst."
    >
      {artifactsResult.success ? (
        <FieldWorkArtifactsSection
          key={job.id}
          targetType="job"
          targetId={job.id}
          initialArtifacts={artifactsResult.artifacts}
          isManager={false}
          currentUserId={currentUserId}
          documents={documents}
          evidenceRequirements={evidenceRequirements}
          instructionOptions={instructionItems.map((item) => ({
            id: item.id,
            label: item.content,
          }))}
          defaultSiteId={job.site?.id}
          timeEntryOptions={timeEntryOptions}
          recordedVisit={recordedVisit}
          readOnly={readOnly}
        />
      ) : null}
    </FieldWorkPackSource>
  );
}

/** Documents and images of the job. */
function FieldWorkPackDocumentsSource({ job, data }: Omit<FieldWorkPackRecordProps, 'currentUserId'>) {
  const { documentsResult, documents, instructionItemsResult, evidenceRequirements, readOnly } = data;
  return (
    <FieldWorkPackSource
      sourceId={`${job.id}:documents`}
      success={documentsResult.success}
      title="Dokumente nicht verfügbar"
      description="Dokumente und Bilder konnten nicht geladen werden. Ein fehlgeschlagener Abruf wird nicht als leere Ablage angezeigt."
    >
      {documentsResult.success ? (
        <JobFilesSection
          jobId={job.id}
          documents={documents}
          evidenceRequirements={instructionItemsResult.success ? evidenceRequirements : null}
          readOnly={readOnly}
        />
      ) : null}
    </FieldWorkPackSource>
  );
}
