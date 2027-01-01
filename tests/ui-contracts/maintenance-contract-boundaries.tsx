import { useEffect, useState } from 'react';
import {
  MaintenanceContractDocumentsSkeleton,
  MaintenanceContractPlansSkeleton,
  MaintenanceContractSkeleton,
} from '@/components/loading-states/maintenance-contract-skeleton';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import {
  MaintenanceContractContent,
  MaintenanceContractPlans,
} from '@/components/service/maintenance-contract-detail';
import { MaintenanceContractDocuments } from '@/components/service/maintenance-contract-documents';
import type { OrganizationDocument } from '@/lib/documents/types';
import type {
  MaintenanceContractDetail,
  MaintenanceContractFiles,
  MaintenanceContractPlanPage,
} from '@/lib/maintenance/contract-page';
import type { MaintenancePlanItem } from '@/lib/maintenance/types';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

// One Wartungsvertrag as its route draws it: the record, its plans and its files each load, fail and
// recover alone. The spec sets what the next read of each answers. Every name and number is made up.

type Read = 'ready' | 'loading' | 'failed';
type ContractWorld = {
  record: Read;
  plans: Read;
  files: Read;
  /** The one site's address and contact, read with the record. */
  contact?: 'ready' | 'failed';
  /** Another organization's contract with the same number. */
  contractId?: string;
  /** The name the long example's file has now. */
  fileName?: string;
  /** `usual`: one site, one plan. `long`: every field filled. `every-site`: no single site and no plan. */
  example: 'usual' | 'long' | 'every-site';
  /** Gives the contract for every site the plan of the usual one. */
  onePlan?: boolean;
  page?: number;
};

declare global {
  interface Window {
    maintenanceContract?: ContractWorld;
  }
}

const CONTRACT_NUMBER = 'WDV-2026-007';
const CONTRACT_ID = '8e100000-0000-4000-8000-000000000001';

// `next/navigation`
export const useParams = () => ({ coverageNumber: CONTRACT_NUMBER });

function contractDetail({
  example,
  contact,
  contractId = CONTRACT_ID,
}: ContractWorld): MaintenanceContractDetail {
  const long = example === 'long';
  const everySite = example === 'every-site';
  const site = long ? 'Seniorenwohnanlage am Musterpark, Haus C mit Heizzentrale' : 'Wohnhaus';
  const address = long
    ? 'Konrad-Muster-Allee 125a, 99999 Musterstadt an der Beispiel'
    : 'Musterweg 4, 99999 Musterstadt';
  return {
    coverage: {
      id: contractId,
      coverageNumber: CONTRACT_NUMBER,
      clientId: 'client',
      clientName: long ? 'Wohnungseigentümergemeinschaft Konrad-Muster-Allee 125 bis 131' : 'Familie Muster',
      siteId: everySite ? null : 'site',
      siteName: everySite ? null : site,
      reference: long ? 'ALTSYSTEM-VERTRAG-2019-000471100815' : null,
      description: long
        ? 'Jährliche Wartung aller Gasthermen.\nIm Herbst zusätzlich die Heizzentrale, vor dem Beginn der Heizperiode.'
        : 'Wartung der Gastherme',
      status: 'active',
      validFrom: '2026-01-01',
      validUntil: long ? '2028-12-31' : null,
      noticeDate: long ? '2028-09-30' : null,
      renewalDate: long ? '2029-01-01' : null,
      reviewDueDate: long ? '2028-08-15' : null,
      operationalNote: long ? 'Termin immer vormittags.\nSchlüssel beim Hausmeister.' : null,
      renewalSignal: 'unknown',
      version: 1,
    },
    site:
      everySite || contact === 'failed'
        ? null
        : {
            siteName: site,
            siteAddress: address,
            routeAddress: address,
            contactName: 'Kim Beispiel',
            contactPhone: '030 5550100',
          },
  };
}

function contractPlan(index: number, change: Partial<MaintenancePlanItem> = {}): MaintenancePlanItem {
  return {
    id: `plan-${index}`,
    planNumber: `WP-2026-${index}`,
    clientId: 'client',
    clientName: 'Familie Muster',
    siteId: 'site',
    siteName: 'Wohnhaus',
    maintenanceCoverageId: CONTRACT_ID,
    coverageNumber: CONTRACT_NUMBER,
    status: 'active',
    version: 1,
    archivedAt: null,
    generationThroughDate: null,
    revisionId: 'revision',
    revisionNumber: 1,
    templateVersionId: 'template',
    templateName: 'Heizungswartung',
    effectiveFromDate: '2026-01-01',
    firstDueDate: '2026-06-01',
    intervalMonths: 12,
    dueWindowBeforeDays: 14,
    dueWindowAfterDays: 14,
    plannedDurationMinutes: 90,
    nextDueBasis: 'planned_due_date',
    operationalInstructions: null,
    overlapReason: null,
    equipment: [{ id: 'equipment', equipmentNumber: 'ANL-2026-001', name: 'Gasbrennwertkessel' }],
    openDueCount: 1,
    nextDueDate: '2027-06-01',
    ...change,
  };
}

function contractPlanPage({ example, onePlan, page = 1 }: ContractWorld): MaintenanceContractPlanPage {
  const today = '2026-12-15';
  if (example === 'every-site' && !onePlan) return { plans: [], total: 0, page, today };
  if (example !== 'long') return { plans: [contractPlan(1)], total: 1, page, today };
  const second = { siteId: 'second', siteName: 'Verwaltungsgebäude' };
  const boiler = {
    id: 'boiler',
    equipmentNumber: 'ANL-2026-002',
    name: 'Kaskade aus drei Brennwertgeräten im Dachgeschoss',
  };
  return {
    plans: [
      contractPlan(1, { nextDueDate: '2026-11-02', equipment: [...contractPlan(1).equipment, boiler] }),
      contractPlan(2, { intervalMonths: 1, status: 'suspended', nextDueDate: null }),
      contractPlan(3, { ...second, intervalMonths: 6, archivedAt: '2026-10-01T10:00:00Z', equipment: [] }),
    ],
    total: 53,
    page,
    today,
  };
}

const contractFile: OrganizationDocument = {
  canAddLinks: true,
  id: 'contract-file',
  organizationId: 'org-a',
  folderId: null,
  category: 'contract',
  storageBucket: 'organization-documents',
  storagePath: 'wartungsvertrag.pdf',
  originalFileName: 'wartungsvertrag.pdf',
  displayName: 'Wartungsvertrag unterschrieben.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 48_000,
  uploadedBy: 'person',
  copiedFromDocumentId: null,
  currentVersionNumber: 1,
  deletedAt: null,
  deletedBy: null,
  deleteReason: null,
  metadata: {},
  createdAt: '2026-11-02T10:00:00Z',
  updatedAt: '2026-11-02T10:00:00Z',
  uploader: null,
  links: [],
  origin: { sourceSystem: null, sourceReference: null },
  archive: null,
};

function filesOf({
  example,
  contractId = CONTRACT_ID,
  fileName = contractFile.displayName,
}: ContractWorld): MaintenanceContractFiles {
  return {
    coverageId: contractId,
    documents: example === 'long' ? [{ ...contractFile, displayName: fileName }] : [],
  };
}

export function MaintenanceContractFixture({ world: first }: { world: ContractWorld }) {
  const [world, setWorld] = useState(first);
  useEffect(() => {
    const refresh = () => {
      if (window.maintenanceContract) setWorld({ ...window.maintenanceContract });
    };
    window.addEventListener(ROUTE_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, refresh);
  }, []);
  if (world.record === 'loading') return <MaintenanceContractSkeleton />;
  return (
    <RealtimeProvider>
      <MaintenanceContractContent
        coverageNumber={CONTRACT_NUMBER}
        detail={world.record === 'failed' ? null : contractDetail(world)}
        plans={
          world.plans === 'loading' ? (
            <MaintenanceContractPlansSkeleton />
          ) : (
            <MaintenanceContractPlans planPage={world.plans === 'failed' ? null : contractPlanPage(world)} />
          )
        }
        documents={
          world.files === 'loading' ? (
            <MaintenanceContractDocumentsSkeleton />
          ) : (
            <MaintenanceContractDocuments
              coverageNumber={CONTRACT_NUMBER}
              files={world.files === 'failed' ? null : filesOf(world)}
            />
          )
        }
      />
    </RealtimeProvider>
  );
}
