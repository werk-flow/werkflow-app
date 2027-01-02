import 'server-only';

import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { PHONE_KIND } from '@/lib/ui/forgiving-input';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { z } from '@/lib/zod';
import type { PhotoCaseListEntry, PhotoCaseListQuery, PhotoCasePage } from './list-page';
import { isReminderDue, PHOTO_CASE_STAGES, stageColumns, stageDate, type PhotoCaseStage } from './stages';

/** A case with what `photoCaseEntry` needs of its Anfrage. */
export const PHOTO_CASE_COLUMNS = '*, client_requests(caller_phone)';

/** Where a case stands, as the view gives it. Postgres calls every column of a view nullable. */
export const photoCaseProgressSchema = z.object({
  id: z.string(),
  organization_id: z.string(),
  customer_name: z.string(),
  customer_phone: z.string().nullable(),
  topic: z.string().nullable(),
  request_id: z.string().nullable(),
  request_open: z.boolean().nullable(),
  open_round_id: z.string().nullable(),
  sent_at: z.string().nullable(),
  started_at: z.string(),
  link_issued_at: z.string(),
  link_opened_at: z.string().nullable(),
  photos_at: z.string().nullable(),
  checked_at: z.string().nullable(),
  received_at: z.string().nullable(),
  client_requests: z.object({ caller_phone: z.string().nullable() }).nullable(),
});
export type PhotoCaseProgress = z.output<typeof photoCaseProgressSchema>;

/** How many customers are in one stage, by the stored times that make it. */
async function countStage(admin: AdminClient, organizationId: string, stage: PhotoCaseStage) {
  const { reached, open } = stageColumns(stage);
  let customers = admin
    .from('photo_case_progress')
    .select('id', { count: 'exact' })
    .eq('organization_id', organizationId)
    .not(reached, 'is', null);
  for (const column of open) customers = customers.is(column, null);
  const { count, error } = await customers.limit(1);
  if (error || count === null) throw new Error('photo_case_count_failed');
  return [stage, count] as const;
}

/** One page of a stage's customers, the last to reach it first. A further link moves nobody. */
async function readStage(admin: AdminClient, organizationId: string, { stage, page }: PhotoCaseListQuery) {
  const { reached, open } = stageColumns(stage);
  const from = (page - 1) * LIST_PAGE_SIZE;
  let customers = admin
    .from('photo_case_progress')
    .select(PHOTO_CASE_COLUMNS)
    .eq('organization_id', organizationId)
    .not(reached, 'is', null);
  for (const column of open) customers = customers.is(column, null);
  const { data, error } = await customers
    .order(reached, { ascending: false })
    .order('id', { ascending: false })
    .range(from, from + LIST_PAGE_SIZE - 1);
  if (error) throw new Error('photo_case_page_read_failed');
  return z.array(photoCaseProgressSchema).parse(data);
}

/** How many photos of each case wait to be sent: at most one per motif, so no batch reaches the row cap. */
export async function countUnsentPhotos(
  admin: AdminClient,
  organizationId: string,
  caseIds: readonly string[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  const { data, error } = await readInBatches(caseIds, (batch) =>
    admin
      .from('photo_case_files')
      .select('case_id')
      .eq('organization_id', organizationId)
      .is('document_id', null)
      .in('case_id', batch),
  );
  if (error) throw new Error('photo_case_file_count_failed');
  for (const { case_id } of data) counts.set(case_id, (counts.get(case_id) ?? 0) + 1);
  return counts;
}

/**
 * Cases still waiting with no working link. A replaced request's link leads to the current request too.
 * The left join keeps first-round links but only returns a round for an unanswered, unwithdrawn request.
 */
export async function readExpiredLinks(
  admin: AdminClient,
  organizationId: string,
  rows: readonly PhotoCaseProgress[],
  readAt: Date,
): Promise<Set<string>> {
  const waiting = new Map(
    rows.filter((row) => row.received_at === null).map((row) => [row.id, row.open_round_id]),
  );
  const { data, error } = await readInBatches([...waiting.keys()], (batch) =>
    readCompleteRows(
      (from, to) =>
        admin
          .from('photo_case_tokens')
          .select('case_id, photo_case_rounds(id)')
          .eq('organization_id', organizationId)
          .in('case_id', batch)
          .eq('kind', 'link')
          .gt('expires_at', readAt.toISOString())
          .is('photo_case_rounds.answered_at', null)
          .is('photo_case_rounds.withdrawn_at', null)
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
  );
  if (error) throw new Error('photo_case_link_read_failed');
  for (const link of data) {
    if (waiting.get(link.case_id) === null || link.photo_case_rounds) waiting.delete(link.case_id);
  }
  return new Set(waiting.keys());
}

/** Whom a link goes to: the number the office gave, or else the one the customer left, if it can be reached. */
export function linkPhone(row: Pick<PhotoCaseProgress, 'customer_phone' | 'client_requests'>): string | null {
  const left = row.client_requests?.caller_phone ?? '';
  const { value, invalid } = PHONE_KIND.normalize(left);
  return row.customer_phone ?? (value && !invalid ? left : null);
}

/** A stored case as the office sees it in `stage`. */
export const photoCaseEntry = (
  row: PhotoCaseProgress,
  stage: PhotoCaseStage,
  unsentPhotos: number,
  readAt: Date,
  expired: ReadonlySet<string>,
): PhotoCaseListEntry => ({
  id: row.id,
  customerName: row.customer_name,
  customerPhone: linkPhone(row),
  stageDate: stageDate(stage, row),
  awaitsCustomer: row.received_at === null,
  reminderDue: isReminderDue(row, readAt),
  linkExpired: expired.has(row.id),
  unsentPhotos,
  deletable: row.request_id === null,
});

/**
 * The number of customers in every stage, and one page of the asked one. Internal reader: the page
 * established Admin or Büro of the released organization. A failed read throws; it never becomes an
 * empty chart.
 */
export async function readPhotoCasePage(
  organizationId: string,
  query: PhotoCaseListQuery,
): Promise<PhotoCasePage> {
  const admin = createSupabaseAdminClient();
  const [counted, listed] = await Promise.all([
    Promise.all(PHOTO_CASE_STAGES.map((stage) => countStage(admin, organizationId, stage))),
    readStage(admin, organizationId, query),
  ]);
  const readAt = new Date();
  const [unsentPhotos, expired] = await Promise.all([
    countUnsentPhotos(
      admin,
      organizationId,
      listed.filter((row) => row.photos_at !== null && row.received_at === null).map((row) => row.id),
    ),
    readExpiredLinks(admin, organizationId, listed, readAt),
  ]);
  const counts = {
    gesendet: 0,
    geoeffnet: 0,
    fotos: 0,
    geprueft: 0,
    bereit: 0,
    ...Object.fromEntries(counted),
  };
  return {
    counts,
    entries: listed.map((row) =>
      photoCaseEntry(row, query.stage, unsentPhotos.get(row.id) ?? 0, readAt, expired),
    ),
  };
}
