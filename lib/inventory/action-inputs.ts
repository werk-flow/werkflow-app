import type { InventoryImportMode } from './csv-import';
import type { InventoryItemType, InventoryLocationType } from './types';

// The parameter shapes of the inventory Server Actions in `./actions` and
// `./catalog-actions`. Each action parses its input with its schema in
// `./action-schemas` before the first use.

export type CreateInventoryLocationInput = {
  name: string;
  description?: string | null;
  locationType?: InventoryLocationType;
  parentLocationId?: string | null;
};

export type CreateInventoryItemInput = {
  id?: string;
  /** One create attempt. Tabs opened before creates had a key omit it, and an edit needs none. */
  attemptKey?: string;
  name: string;
  itemType: InventoryItemType;
  description?: string | null;
  categoryId?: string | null;
  unit: string;
  internalSku?: string | null;
  manufacturer?: string | null;
  supplierId?: string | null;
  supplierName?: string | null;
  supplierArticleNumber?: string | null;
  purchasePriceCents?: number | null;
  salePriceCents?: number | null;
  isBillable: boolean;
  globalMinimumStock?: number;
  globalTargetStock?: number | null;
  trackQuantity?: boolean;
  trackIndividualAssets?: boolean;
  barcode?: string | null;
  notes?: string | null;
  initialLocationId?: string | null;
  initialQuantity?: number | null;
};

export type AdjustInventoryStockInput = {
  /** Tabs opened before stock adjustments had an operation id omit it. */
  operationId?: string;
  itemId: string;
  locationId: string;
  direction?: 'add' | 'remove';
  quantityDelta?: number;
  quantity?: number;
  reason?: string | null;
};

export type CreateJobMaterialLineInput = {
  jobId: string;
  itemId: string;
  preferredLocationId?: string | null;
  plannedQuantity: number;
  notes?: string | null;
};

export type CreateProjectMaterialLineInput = {
  projectId: string;
  itemId: string;
  preferredLocationId?: string | null;
  plannedQuantity: number;
  notes?: string | null;
};

export type UpdateJobMaterialLineInput = {
  lineId: string;
  itemId?: string;
  preferredLocationId?: string | null;
  plannedQuantity?: number;
  notes?: string | null;
};

export type TakeJobMaterialInput = {
  /** Names the booking; a call under a booked id answers with that booking. */
  operationId: string;
  jobId: string;
  lineId?: string | null;
  /** The article the person saw; a line that holds another by now refuses the take. */
  itemId: string;
  locationId: string;
  quantity: number;
  reason?: string | null;
};

export type ReturnJobMaterialInput = {
  /** Names the booking; a call under a booked id answers with that booking. */
  operationId: string;
  lineId: string;
  locationId: string;
  quantity: number;
  reason?: string | null;
};

export type RecordJobMaterialUseInput = {
  /** Names the booking; a call under a booked id answers with that booking. */
  operationId: string;
  lineId: string;
  quantity: number;
  note?: string | null;
};

export type InventoryImportRow = {
  name: string;
  itemType?: InventoryItemType;
  categoryName?: string | null;
  locationName?: string | null;
  unit?: string | null;
  quantity?: number | null;
  minimumStock?: number | null;
  targetStock?: number | null;
  internalSku?: string | null;
  barcode?: string | null;
  manufacturer?: string | null;
  supplierName?: string | null;
  supplierArticleNumber?: string | null;
  purchasePriceCents?: number | null;
  salePriceCents?: number | null;
  isBillable?: boolean | null;
  notes?: string | null;
};

/** The most rows one CSV import takes; the dialog refuses a longer file before it reads its rows. */
export const INVENTORY_IMPORT_MAX_ROWS = 5000;

export type PreviewInventoryImportInput = {
  fileName: string;
  contentHash: string;
  mode: InventoryImportMode;
  columnMapping: Record<string, string>;
  rows: InventoryImportRow[];
};

export type BookInventoryImportInput = { batchId: string };

export type InventoryImportRepeatInput = { contentHash: string };
