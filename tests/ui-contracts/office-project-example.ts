// What the office reads of the example project beside its jobs: material that is reserved or belongs to a
// job, the accepted offer, the charging basis it replaced, the project lead and the history.
import type { ProjectMaterialSummary } from '@/lib/inventory/types';
import type { ChargingBasisVersion } from '@/lib/orders/charging-basis';
import type { WorkOrder } from '@/lib/orders/types';
import type { Project } from '@/lib/jobs/types';
import type { WorkLeadPanel } from '@/lib/projects/work-lead-types';
import type { WorkHandoverWorkspace } from '@/lib/work-handover/types';
import type { WorkLifecycleSnapshot } from '@/lib/work-lifecycle/types';
import { job } from './example-job';
import { materialContractLocation, takenContractLine } from './material-boundaries';

export function projectMaterial(itemName: string): ProjectMaterialSummary {
  const reserved = {
    ...takenContractLine,
    id: 'project-line',
    itemId: 'project-item',
    itemName,
    status: 'planned' as const,
    takenQuantity: 0,
    billableQuantity: 0,
    reservations: [{ locationId: materialContractLocation.id, quantity: 2 }],
  };
  return {
    directLines: [reserved],
    jobGroups: [
      { jobId: 'job-2', jobNumber: 'AUF-2026-202', jobTitle: job.title, lines: [takenContractLine] },
    ],
    totals: [reserved, takenContractLine],
  };
}

export function projectLead(): WorkLeadPanel {
  const current = {
    id: 'lead',
    userId: job.createdBy,
    name: 'Alex Muster',
    startedAt: '2026-12-01T08:00:00.000Z',
    startedByName: 'Kim Beispiel',
    endedAt: null,
    endedByName: null,
  };
  return { current, history: [current] };
}

export function projectOrder(projectId: string, acceptedByName: string, title: string): WorkOrder {
  return {
    id: 'order',
    work: { targetType: 'project', targetId: projectId },
    offerId: 'offer',
    offerNumber: 'ANG-2026-041',
    revision: 2,
    acceptedByName,
    acceptedOn: '2026-11-27',
    convertedAt: '2026-11-28T09:00:00.000Z',
    convertedBy: 'Kim Beispiel',
    scope: [
      {
        number: '1',
        title,
        netCents: 80_000,
        positions: [
          {
            number: '1.1',
            kind: 'free',
            name: title,
            description: '',
            quantity: '1',
            unit: 'piece',
            unitLabel: 'Stk.',
            unitPriceCents: 80_000,
            priceQuantity: 1,
            taxRateBasisPoints: 1900,
            amountCents: 80_000,
          },
        ],
      },
    ],
    totals: { netCents: 80_000, taxCents: 15_200, grossCents: 95_200 },
    changes: [],
    rateChanges: [],
    totalsWithChanges: null,
  };
}

export function projectChargingBasis(orderedByName: string): ChargingBasisVersion {
  return {
    id: 'basis',
    version: 1,
    reason: null,
    basis: { kind: 'festpreis', fixedPriceCents: 75_000, fixedPriceText: 'Vorbereitung der Baustelle' },
    skontoTiers: [],
    orderedByName,
    orderedOn: '2026-11-20',
    orderChannel: 'telefon',
    note: '',
    recordedAt: '2026-11-20T09:00:00.000Z',
    recordedBy: 'Kim Beispiel',
  };
}

/** Newest first. The project follows its jobs again after the office had set its state by hand. */
export function projectHistory(projectId: string, cancelled: boolean): WorkLifecycleSnapshot['history'] {
  const event = {
    created_by: null,
    event_payload: {},
    gate_fingerprint: 'contract-gates',
    gate_snapshot: {},
    job_id: null,
    organization_id: job.organizationId,
    project_id: projectId,
    reason: null,
  };
  return [
    cancelled
      ? {
          ...event,
          id: 'event-2',
          event_type: 'transition',
          created_at: '2027-01-14T10:20:00.000Z',
          from_state: 'in_progress',
          to_state: 'cancelled',
          previous_version: 1,
          resulting_version: 2,
          reason: 'Der Kunde hat abgesagt.',
        }
      : {
          ...event,
          id: 'event-2',
          event_type: 'override_cleared',
          created_at: '2027-01-14T10:20:00.000Z',
          from_state: 'in_progress',
          to_state: null,
          previous_version: 1,
          resulting_version: 2,
        },
    {
      ...event,
      id: 'event-1',
      event_type: 'transition',
      created_at: '2027-01-11T07:30:00.000Z',
      from_state: 'not_started',
      to_state: 'in_progress',
      previous_version: 0,
      resulting_version: 1,
    },
  ];
}

/** The Übergabe of finished work: still a draft for the office to review, or released to it. */
export function projectHandoverWorkspace(
  { id, name, projectNumber }: Project,
  state: 'draft' | 'released',
): WorkHandoverWorkspace {
  const released = state === 'released';
  return {
    targetType: 'project',
    targetId: id,
    targetSnapshot: {
      targetType: 'project',
      targetId: id,
      number: projectNumber,
      title: name,
      customerName: 'Familie Beispiel',
      contactName: null,
      contactRole: null,
      contactEmail: null,
      contactPhone: null,
      siteName: null,
      siteAddress: null,
    },
    // Releasing it hands the project over.
    executionState: released ? 'handed_over' : 'execution_complete',
    executionVersion: 1,
    packageId: 'package',
    packageVersion: 1,
    packageState: state,
    currentReleaseId: released ? 'release' : null,
    currentReleaseNumber: released ? 1 : null,
    currentReleaseDocumentId: null,
    commercialReadiness: null,
    selectedSourceKeys: [],
    staleSourceCount: 0,
    availableSources: [],
    gateSnapshot: {},
    gateFingerprint: 'contract-gates',
    releases: [],
    events: [],
  };
}
