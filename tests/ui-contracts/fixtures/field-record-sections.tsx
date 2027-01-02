import { FieldWorkHandoverStatus } from '@/components/auftraege/handover/work-handover-section';
import { LedJobsSection } from '@/components/auftraege/project-detail/led-project-overview';
import {
  FieldWorkPackContextSources,
  FieldWorkPackEquipmentSource,
} from '@/components/auftraege/work-pack/field-work-pack-context-sources';
import { FieldWorkPackTimeSection } from '@/components/auftraege/work-pack/field-work-pack-time-section';
import { ClockStateProvider } from '@/components/clock-state-provider';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { FieldRecordPage } from '@/components/shared/field-record-page';
import { BannerProvider } from '@/components/ui/banner';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { mountFixture } from '../mount-fixture';

declare global {
  interface Window {
    /** Which page the sections stand on, and whether the equipment read failed. */
    uiContractFieldSections?: { page: 'job' | 'lead'; equipmentFailed?: boolean };
  }
}

const JOB_ID = 'job-1';
const USER_ID = 'user-1';
const LONG = 'Wärmepumpenanlage mit Trinkwassererwärmung und Pufferspeicher im zweiten Untergeschoss';
const equipment = { id: '1', equipmentNumber: 'ANL-2026-0001', name: LONG };

function timeEntry(entryType: TimeEntry['entryType'], timestamp: string): TimeEntry {
  return {
    id: `${entryType}-${timestamp}`,
    userId: USER_ID,
    organizationId: 'org-1',
    entryType,
    timestamp,
    isManual: false,
    jobId: JOB_ID,
    status: 'approved',
    reviewedBy: null,
    reviewedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

/** The worker's job with every section that only some jobs have. */
function JobPage({ equipmentFailed }: { equipmentFailed: boolean }) {
  const job = { id: JOB_ID };
  const place = { manufacturer: 'Birke', model: 'WP 12', locationDetail: 'Heizraum' };
  const data = {
    serviceContextResult: {
      success: true as const,
      contexts: [
        {
          caseNumber: 'SF-2026-0001',
          summary: `${LONG} startet nicht`,
          urgency: 'hoch' as const,
          accessInstructions: 'Schlüssel bei der Hausverwaltung',
          equipment: [{ ...equipment, ...place }],
        },
      ],
    },
    maintenanceContextResult: {
      success: true as const,
      contexts: [
        {
          planNumber: 'WP-2026-0001',
          dueDate: '2026-12-14',
          windowStartDate: '2026-12-01',
          windowEndDate: '2026-12-31',
          templateName: 'Jahreswartung',
          templateVersionNumber: 2,
          operationalInstructions: 'Filter vor der Messung tauschen.',
          equipment: [equipment],
        },
      ],
    },
    equipmentResult: equipmentFailed
      ? { success: false as const, error: 'installed_equipment_load_failed' }
      : {
          success: true as const,
          equipment: [
            {
              ...equipment,
              ...place,
              category: 'heat_generation' as const,
              subtype: null,
              state: 'active' as const,
              sourceNumber: 'ALT-77',
            },
          ],
        },
  };
  return (
    <FieldRecordPage
      title="Wärmepumpe prüfen"
      status="In Ausführung"
      goal={null}
      place="Musterstraße 1"
      quick={null}
      contact={null}
      steps={<p>Arbeitsschritte</p>}
      photos={null}
      material={null}
      proofs={null}
      time={
        <FieldWorkPackTimeSection
          jobId={JOB_ID}
          currentUserId={USER_ID}
          entries={[
            timeEntry('clock_in', '2026-12-14T07:00:00.000Z'),
            timeEntry('clock_out', '2026-12-14T09:30:00.000Z'),
          ]}
          loadError={false}
          readOnly={false}
        />
      }
      details={
        <>
          <FieldWorkPackContextSources job={job} data={data} />
          <FieldWorkPackEquipmentSource job={job} data={data} />
        </>
      }
      order={
        <FieldWorkHandoverStatus
          status={{ state: 'released', releaseNumber: 2, reviewedAt: null, documentId: 'document-1' }}
        />
      }
    />
  );
}

/** The jobs a „Projektleitung“ reads without working on them. */
function LeadPage() {
  const job = (id: string, title: string) => ({
    id,
    jobNumber: `AUF-2026-${id}`,
    title,
    requestedOutcome: 'Die Anlage läuft.',
    executionState: 'in_progress' as const,
    plannedDate: '2026-12-14',
    instructions: [{ id: `step-${id}`, content: 'Druck prüfen', required: true, completed: true }],
    artifacts: [],
  });
  return (
    <LedJobsSection
      currentUserId={USER_ID}
      overview={{
        projectId: 'project-1',
        projectNumber: 'PRJ-2026-001',
        name: 'Heizung erneuern',
        projectArtifacts: [],
        jobs: [job('201', LONG), job('202', 'Heizkörper tauschen')],
      }}
    />
  );
}

const { page = 'job', equipmentFailed = false } = window.uiContractFieldSections ?? {};
mountFixture(
  <BannerProvider>
    <ClockStateProvider>
      <RealtimeProvider>
        <main>
          <h1>Komponentenverträge</h1>
          {page === 'lead' ? <LeadPage /> : <JobPage equipmentFailed={equipmentFailed} />}
        </main>
      </RealtimeProvider>
    </ClockStateProvider>
  </BannerProvider>,
);
