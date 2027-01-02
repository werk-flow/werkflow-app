import { isUuid } from '@/lib/validation/uuid';
import type { z } from '@/lib/zod';
import { parseListPage } from './list-pagination';

/** URL state of a list that filters by status and customer. */
export type ClientListQuery<Status extends string> = {
  /** `null` lists every status. */
  status: Status | null;
  search: string;
  /** Only this customer's records, from the customer detail's link. */
  clientId: string | null;
  page: number;
};

/** An unknown value falls back to the first page of every record. */
export function parseClientListQuery<Status extends string>(
  params: Record<string, string | string[] | undefined>,
  statusSchema: z.ZodType<Status>,
): ClientListQuery<Status> {
  const single = (key: string): string | undefined => {
    const value = params[key];
    return typeof value === 'string' ? value : undefined;
  };
  const clientId = single('kunde');
  return {
    status: statusSchema.safeParse(single('status')).data ?? null,
    search: (single('q') ?? '').trim().slice(0, 250),
    // The database and the picker write ids in lowercase, and the list compares them with this one.
    clientId: clientId && isUuid(clientId) ? clientId.toLowerCase() : null,
    page: parseListPage(single('page')),
  };
}
