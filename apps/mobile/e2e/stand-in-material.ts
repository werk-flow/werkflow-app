import {
  materialBookingPayloadSchema,
  materialRecentSchema,
  materialSearchSchema,
} from '@werkflow/contracts/material';
import {
  fieldSyncBatchSchema,
  fieldSyncEnvelopeSchema,
  MATERIAL_BOOKING_KIND,
} from '@werkflow/contracts/operations';
import type { FieldWorkPack } from '@werkflow/contracts/work-pack';

// The material of the stand-in server: one Lager, three articles, and what its person booked, each
// operation once. The packs count it (stand-in-packs.ts holds the first job's planned lines).

type Line = FieldWorkPack['materialLines']['items'][number];

export const MATERIAL_RECENT_PATH = '/api/field-sync/v1/material/recent';
export const MATERIAL_SEARCH_PATH = '/api/field-sync/v1/material/search';

const LAGER = { locationId: 'e0000000-0000-4000-8000-000000000001', locationName: 'Hauptlager' };
/** The first two are planned on the first job. The person used the first and the last lately. */
const ARTICLES = [
  { n: 1, name: 'Dichtung 3/4 Zoll', unit: 'piece' },
  { n: 2, name: 'Kupferrohr 18 mm', unit: 'meter' },
  { n: 7, name: 'Kugelhahn 1/2 Zoll', unit: 'piece' },
].map(({ n, name, unit }) => ({
  id: `d0000000-0000-4000-8000-00000000000${n}`,
  itemType: 'material',
  name,
  unit,
  internalSku: `ART-${n}`,
  manufacturer: null,
  primaryBarcode: null,
  categoryName: null,
  availableQuantity: 20,
  stockByLocation: [{ ...LAGER, quantityOnHand: 20 }],
}));

/** Whether a request to the operations' address carries a booking of material, and not a time. */
export function isMaterialBooking(body: unknown): boolean {
  const [first] = fieldSyncBatchSchema.parse(body).operations;
  return fieldSyncEnvelopeSchema.safeParse(first).data?.kind === MATERIAL_BOOKING_KIND;
}

export function createStandInMaterial() {
  const booked = new Map<string, ReturnType<typeof materialBookingPayloadSchema.parse>>();
  /** The job of each line a take made. */
  const made = new Map<string, string>();

  return {
    /** Books each operation once. While `refuses` holds, a new one gets the answer to a stock that is too small. */
    take(body: unknown, refuses: boolean) {
      const results = fieldSyncBatchSchema.parse(body).operations.map((operation) => {
        const { operationId, payload: sent } = fieldSyncEnvelopeSchema.parse(operation);
        const payload = materialBookingPayloadSchema.parse(sent);
        if (booked.has(operationId)) return { operationId, outcome: 'replayed', code: 'replayed' };
        if (refuses) return { operationId, outcome: 'conflict', code: 'version_conflict' };
        booked.set(operationId, payload);
        if (payload.action === 'take' && payload.newLine) made.set(payload.lineId, payload.jobId);
        return { operationId, outcome: 'accepted', code: 'accepted' };
      });
      return { results };
    },
    /** The lines of a job with everything booked on them. */
    counted(jobId: string, planned: readonly Line[]): Line[] {
      const lines = planned.map((line) => ({ ...line }));
      for (const { action, lineId, itemId, quantity } of booked.values()) {
        const article = ARTICLES.find(({ id }) => id === itemId);
        if (made.get(lineId) === jobId && article && !lines.some(({ id }) => id === lineId))
          lines.push({
            id: lineId,
            itemId,
            name: article.name,
            unit: article.unit,
            plannedQuantity: 0,
            takenQuantity: 0,
            usedQuantity: 0,
            returnedQuantity: 0,
            jobTakenQuantity: 0,
            jobUsedQuantity: 0,
            jobReturnedQuantity: 0,
            preferredLocation: null,
          });
        const line = lines.find(({ id }) => id === lineId);
        if (!line) continue;
        if (action === 'take') line.takenQuantity += quantity;
        else if (action === 'use') line.usedQuantity += quantity;
        else line.returnedQuantity += quantity;
        line.jobTakenQuantity = line.takenQuantity;
        line.jobUsedQuantity = line.usedQuantity;
        line.jobReturnedQuantity = line.returnedQuantity;
      }
      return lines;
    },
    recent: () => materialRecentSchema.parse({ items: [ARTICLES[2], ARTICLES[0]], overflow: false }),
    search: (query: string) =>
      materialSearchSchema.parse({
        items: ARTICLES.filter(({ name }) => name.toLowerCase().includes(query.toLowerCase())),
        nextCursor: null,
      }),
    /** The bookings in their order, for a flow that asks what arrived. */
    recorded: (): string[] => [...booked.values()].map(({ action, quantity }) => `${action} ${quantity}`),
  };
}
