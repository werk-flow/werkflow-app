// Isolated server state of the job material section: one catalog item, one
// storage location and the job's material lines. A planned line waits in the
// write gate; an accepted plan becomes a line of the next route read.
import type { ActionResult } from '@/lib/action-result';
import type { TakeJobMaterialInput } from '@/lib/inventory/action-inputs';
import type { InventoryLocation, InventoryPickerOption, JobMaterialLine } from '@/lib/inventory/types';
import { holdWrite, unexpectedWrite } from './held-write-boundary';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';
import { answerReads } from './background-read-boundaries';

export const materialContractItem: InventoryPickerOption = {
  id: 'contract-item',
  itemType: 'material',
  name: 'Kupferrohr 15 mm',
  unit: 'piece',
  internalSku: null,
  manufacturer: null,
  supplierName: null,
  supplierArticleNumber: null,
  primaryBarcode: null,
  categoryName: null,
  isBillable: true,
  availableQuantity: 20,
  stockByLocation: [{ locationId: 'contract-location', locationName: 'Hauptlager', quantityOnHand: 20 }],
};

/** The article the office puts on a line in place of `materialContractItem`. */
export const materialContractReplacement: InventoryPickerOption = {
  ...materialContractItem,
  id: 'contract-replacement-item',
  name: 'Kupferrohr 22 mm',
};

export const materialContractLocation: InventoryLocation = {
  id: 'contract-location',
  parentLocationId: null,
  name: 'Hauptlager',
  description: null,
  locationType: 'storage',
  sortOrder: 0,
  isActive: true,
};

declare global {
  interface Window {
    uiContractMaterial: {
      lines: JobMaterialLine[];
      catalogFailed?: boolean;
      pickerIssue?: 'failed' | 'missing';
    };
  }
}

/** A line whose two pieces a worker took for the job; the use contract starts from it. */
export const takenContractLine: JobMaterialLine = {
  id: 'contract-taken-line',
  jobId: 'contract-job',
  projectId: null,
  itemId: materialContractItem.id,
  itemName: materialContractItem.name,
  itemType: materialContractItem.itemType,
  unit: materialContractItem.unit,
  categoryName: null,
  preferredLocationId: materialContractLocation.id,
  preferredLocationName: materialContractLocation.name,
  plannedQuantity: 2,
  takenQuantity: 2,
  usedQuantity: 0,
  returnedQuantity: 0,
  billableQuantity: 2,
  isBillable: true,
  isUnplanned: false,
  status: 'taken',
  notes: null,
  availableQuantity: materialContractItem.availableQuantity,
  reservations: [],
  reservationShortened: false,
  stockByPlace: [{ locationId: materialContractLocation.id, onHand: 20, reservedByOthers: 0 }],
};

/** A planned line nothing was taken for, so the office can still replace its article. */
const plannedContractLine: JobMaterialLine = {
  ...takenContractLine,
  id: 'contract-planned-line',
  takenQuantity: 0,
  billableQuantity: 0,
  status: 'planned',
};

window.uiContractMaterial = {
  lines:
    window.uiContractFixture === 'material-use' || window.uiContractFixture === 'material-use-off-page'
      ? [takenContractLine]
      : window.uiContractFixture === 'material-take'
        ? [plannedContractLine]
        : [],
};

if (window.uiContractFixture === 'material-cancelled-project') {
  window.uiContractMaterial.lines = [
    {
      ...takenContractLine,
      id: 'project-line',
      jobId: null,
      projectId: 'contract-project',
      status: 'planned',
      plannedQuantity: 8,
      takenQuantity: 0,
      billableQuantity: 0,
      reservations: [{ locationId: materialContractLocation.id, quantity: 5 }],
    },
  ];
}

export async function setJobMaterialReservation(input: { quantity: number; locationId: string }) {
  if (window.uiContractFixture !== 'material-cancelled-project') return unexpectedWrite();
  const error = await holdWrite('reservation', input);
  if (error) return { success: false, error };
  window.uiContractMaterial.lines = window.uiContractMaterial.lines.map((line) => ({
    ...line,
    reservations: input.quantity ? [{ locationId: input.locationId, quantity: input.quantity }] : [],
  }));
  window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
  return { success: true, status: 'saved', quantity: input.quantity };
}

function readMaterialLinesContract(): { success: true; lines: JobMaterialLine[] } {
  return { success: true, lines: structuredClone(window.uiContractMaterial.lines) };
}

const plannedLineIds = new Map<string, string>();

export async function createJobMaterialLineContract(input: {
  operationId: string;
  jobId: string;
  itemId: string;
  preferredLocationId: string | null;
  plannedQuantity: number;
  notes: string;
}): Promise<{ success: true; lineId: string } | { success: false; error: string }> {
  const refusal = await holdWrite('create-job-material-line', input);
  if (refusal && refusal !== 'answer_lost') return { success: false, error: refusal };
  let lineId = plannedLineIds.get(input.operationId);
  if (!lineId) {
    lineId = `contract-line-${window.uiContractMaterial.lines.length + 1}`;
    window.uiContractMaterial.lines = [
      ...window.uiContractMaterial.lines,
      {
        ...plannedContractLine,
        id: lineId,
        jobId: input.jobId,
        itemId: input.itemId,
        preferredLocationId: input.preferredLocationId,
        preferredLocationName: input.preferredLocationId ? materialContractLocation.name : null,
        plannedQuantity: input.plannedQuantity,
        notes: input.notes || null,
      },
    ];
    if (input.operationId) plannedLineIds.set(input.operationId, lineId);
  }
  if (refusal === 'answer_lost') throw new Error('Answer lost after commit');
  window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
  return { success: true, lineId };
}

export async function recordJobMaterialUseContract(input: {
  operationId: string;
  lineId: string;
  quantity: number;
  note?: string | null;
}): Promise<{ success: true; usedQuantity: number } | { success: false; error: string }> {
  const refusal = await holdWrite('record-job-material-use', input);
  if (refusal) return { success: false, error: refusal };
  let usedQuantity = 0;
  window.uiContractMaterial.lines = window.uiContractMaterial.lines.map((line) => {
    if (line.id !== input.lineId) return line;
    usedQuantity = line.usedQuantity + input.quantity;
    return { ...line, usedQuantity };
  });
  // The real action revalidates the Auftrag pages, so its response renders the route.
  window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
  return { success: true, usedQuantity };
}

export async function takeJobMaterialContract(
  input: TakeJobMaterialInput,
): Promise<ActionResult<{ quantityAfter: number }>> {
  const refusal = await holdWrite('take-job-material', input);
  return refusal ? { success: false, error: refusal } : { success: true, quantityAfter: 0 };
}

async function readMaterialPickerContract(): Promise<{
  success: true;
  items: InventoryPickerOption[];
  locations: InventoryLocation[];
}> {
  return {
    success: true,
    items: window.uiContractMaterial.pickerIssue === 'missing' ? [] : [materialContractItem],
    locations: [materialContractLocation],
  };
}

answerReads({
  'job-material-lines': () => readMaterialLinesContract(),
  'inventory-picker-page': () =>
    window.uiContractMaterial.pickerIssue === 'failed' ? { success: false } : readMaterialPickerContract(),
  'job-inventory-picker-options': () => readMaterialPickerContract(),
});
