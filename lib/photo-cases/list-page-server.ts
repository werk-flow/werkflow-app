import 'server-only';

import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import type { PhotoCaseListQuery, PhotoCasePage } from './list-page';
import { isReminderDue, PHOTO_CASE_STAGES, stageColumns, stageDate, type PhotoCaseStage } from './stages';

/** How many customers are in one stage, by the stored times that make it. */
async function countStage(admin: AdminClient, organizationId: string, stage: PhotoCaseStage) {
  const { reached, open } = stageColumns(stage);
  let customers = admin
    .from('photo_cases')
    .select('id', { count: 'exact', head: true })
    .eq('organization_id', organizationId)
    .not(reached, 'is', null);
  for (const column of open) customers = customers.is(column, null);
  const { count, error } = await customers;
  if (error || count === null) throw new Error('photo_case_count_failed');
  return [stage, count] as const;
}

/** One page of a stage's customers, the last to reach it first. A further link moves nobody. */
async function readStage(admin: AdminClient, organizationId: string, { stage, page }: PhotoCaseListQuery) {
  const { reached, open } = stageColumns(stage);
  const from = (page - 1) * LIST_PAGE_SIZE;
  let customers = admin
    .from('photo_cases')
    .select('*')
    .eq('organization_id', organizationId)
    .not(reached, 'is', null);
  for (const column of open) customers = customers.is(column, null);
  const { data, error } = await customers
    .order(reached, { ascending: false })
    .order('id', { ascending: false })
    .range(from, from + LIST_PAGE_SIZE - 1);
  if (error) throw new Error('photo_case_page_read_failed');
  return data;
}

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
    entries: listed.map((row) => ({
      id: row.id,
      customerName: row.customer_name,
      customerPhone: row.customer_phone,
      stageDate: stageDate(query.stage, row),
      awaitsCustomer: row.received_at === null,
      reminderDue: isReminderDue(row, readAt),
      deletable: row.request_id === null,
    })),
  };
}
