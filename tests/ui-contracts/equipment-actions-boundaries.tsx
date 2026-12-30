// Isolated server state of one Anlage: its actions wait in the write gate, its detail read
// answers from this state, and its documents are outside the contract.
import type { EquipmentDetail, EquipmentSourceOption } from '@/lib/installed-equipment/types';
import { holdWrite, unexpectedWrite } from './held-write-boundary';
import { answerReads } from './background-read-boundaries';

const contractEquipment: EquipmentDetail = {
  id: 'contract-equipment',
  equipmentNumber: 'ANL-2026-001',
  name: 'Gasbrennwertkessel',
  category: 'heat_generation',
  subtype: 'gas_boiler',
  state: 'decommissioned',
  manufacturer: null,
  model: null,
  locationDetail: null,
  clientId: 'contract-client',
  clientName: 'Familie Hoffmann',
  siteId: 'contract-site',
  siteName: 'Wohnhaus',
  contactName: 'Kim Beispiel',
  contactPhone: '030 5550100',
  routeAddress: 'Lindenweg 4, 34260 Kaufungen',
  siteAddress: 'Lindenweg 4, 34260 Kaufungen',
  parentEquipmentId: null,
  archivedAt: null,
  voidedAt: null,
  identifiers: [],
  version: 3,
  sourceNumber: null,
  technicalNotes: null,
  installationDate: null,
  commissioningDate: null,
  warrantyProvider: null,
  warrantyBasis: null,
  warrantyStartDate: null,
  warrantyEndDate: null,
  predecessor: null,
  successor: null,
  parent: null,
  components: [],
  events: [
    {
      id: 'contract-terminal-event',
      eventType: 'decommissioned',
      fromState: 'active',
      toState: 'decommissioned',
      effectiveAt: '2026-10-02T09:00:00.000Z',
      recordedAt: '2026-10-02T09:00:00.000Z',
      actorName: 'Anna Admin',
      reason: 'Kessel stillgelegt',
      correctsEventId: null,
      siteSnapshot: {},
      beforeSnapshot: null,
      afterSnapshot: {},
      subjectLabel: null,
      links: [],
    },
  ],
  predecessorHistory: { events: [], nextOffset: null },
  replacementPlans: [],
  replacementPlansOverflow: false,
  workLinks: [],
};

const documentOptions: EquipmentSourceOption[] = [
  {
    value: 'document:contract-protocol:1',
    targetType: 'document',
    targetId: 'contract-protocol',
    label: 'Übergabeprotokoll.pdf',
    description: 'Version 1',
    documentVersionNumber: 1,
  },
];

const workOptions: EquipmentSourceOption[] = [
  {
    value: 'artifact_revision:contract-report',
    targetType: 'artifact_revision',
    targetId: 'contract-report',
    label: 'Arbeitsbericht Kesseltausch, Revision 1',
    description: 'Exakte Arbeitsnachweis-Revision',
  },
];

declare global {
  interface Window {
    uiContractEquipment: EquipmentDetail;
    holdEquipmentRead?: boolean;
    releaseEquipmentRead?: () => void;
    equipmentOrganizationChanged?: boolean;
    equipmentFindingsFailed?: boolean;
    releaseFindingsRead?: () => void;
  }
}

window.uiContractEquipment = contractEquipment;

export async function readEquipmentContract(
  kind: 'equipment-detail' | 'equipment-sources' | 'equipment-open-findings',
  input: unknown,
) {
  if (kind === 'equipment-open-findings') {
    if (window.equipmentFindingsFailed)
      await new Promise<void>((resolve) => {
        window.releaseFindingsRead = resolve;
      });
    return { success: true, findings: [] };
  }
  if (kind === 'equipment-detail') {
    if (window.holdEquipmentRead)
      await new Promise<void>((resolve) => {
        window.releaseEquipmentRead = resolve;
      });
    if (window.equipmentOrganizationChanged) return { success: false, error: 'organization_changed' };
    return { success: true, equipment: structuredClone(window.uiContractEquipment) };
  }
  const forWork = typeof input === 'object' && input !== null && 'work' in input && input.work !== null;
  return { success: true, options: forWork ? workOptions : documentOptions };
}

/** Holds one action; an accepted one changes the Anlage the next read answers with. */
async function equipmentWrite(kind: string, input: unknown, change: Partial<EquipmentDetail> = {}) {
  const refusal = await holdWrite(kind, input);
  if (refusal) return { success: false, error: refusal };
  const { version } = window.uiContractEquipment;
  window.uiContractEquipment = { ...window.uiContractEquipment, ...change, version: version + 1 };
  return { success: true };
}

// `@/lib/installed-equipment/actions`
export const transitionInstalledEquipment = (input: { toState: EquipmentDetail['state'] }) =>
  equipmentWrite('state', input, { state: input.toState });
export const setInstalledEquipmentWorkLink = (input: unknown) => equipmentWrite('work-link', input);
export const linkInstalledEquipmentSource = (input: unknown) => equipmentWrite('source', input);
export const correctInstalledEquipmentTerminalAction = (input: unknown) =>
  equipmentWrite('correction', input, { state: 'active' });
export const setInstalledEquipmentArchived = (input: { archived: boolean }) =>
  equipmentWrite('archive', input, { archivedAt: input.archived ? '2026-10-03T09:00:00.000Z' : null });
export const getEquipmentPredecessorHistory = unexpectedWrite;

export const createInstalledEquipment = unexpectedWrite;
export const replaceInstalledEquipment = unexpectedWrite;
export const updateInstalledEquipment = (input: unknown) => equipmentWrite('edit', input);

// `next/navigation`
export function useRouter() {
  return { push: unexpectedWrite };
}

// `./equipment-carry-over`
export const EquipmentReplaceDialog = (): null => null;

// `@/components/dokumente/contextual-documents-section`
export function ContextualDocumentsSection(): null {
  return null;
}

// `@/components/organization/organization-context`
export function useOrganization(): { activeOrgId: string } {
  return { activeOrgId: 'contract-organization' };
}

answerReads({
  'equipment-detail': (input) => readEquipmentContract('equipment-detail', input),
  'equipment-sources': (input) => readEquipmentContract('equipment-sources', input),
  'equipment-open-findings': (input) => readEquipmentContract('equipment-open-findings', input),
});
