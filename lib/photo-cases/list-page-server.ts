import 'server-only';

import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import type { PhotoCaseListQuery, PhotoCasePage } from './list-page';
import { isReminderDue, PHOTO_CASE_STAGES, stageColumns, type PhotoCaseStage } from './stages';

/** Narrows a read of `photo_cases` to one stage by the stored times that make it. */
function inStage<
  Query extends {
    not(column: string, operator: 'is', value: null): Query;
    is(column: string, value: null): Query;
  },
>(query: Query, stage: PhotoCaseStage): Query {
  const { reached, open } = stageColumns(stage);
  return open.reduce((narrowed, column) => narrowed.is(column, null), query.not(reached, 'is', null));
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
  const from = (query.page - 1) * LIST_PAGE_SIZE;
  const [counted, listed] = await Promise.all([
    Promise.all(
      PHOTO_CASE_STAGES.map(async (stage) => {
        const { count, error } = await inStage(
          admin
            .from('photo_cases')
            .select('id', { count: 'exact', head: true })
            .eq('organization_id', organizationId),
          stage,
        );
        if (error || count === null) throw new Error('photo_case_count_failed');
        return [stage, count] as const;
      }),
    ),
    inStage(admin.from('photo_cases').select('*').eq('organization_id', organizationId), query.stage)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + LIST_PAGE_SIZE - 1),
  ]);
  if (listed.error) throw new Error('photo_case_page_read_failed');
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
    entries: listed.data.map((row) => ({
      id: row.id,
      customerName: row.customer_name,
      customerPhone: row.customer_phone,
      createdAt: row.created_at,
      awaitsCustomer: row.received_at === null,
      reminderDue: isReminderDue(row, readAt),
      deletable: row.request_id === null,
    })),
  };
}
