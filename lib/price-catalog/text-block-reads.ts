import 'server-only';

import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import type { TextBlockListQuery } from './list-page';
import { TEXT_BLOCK_KINDS, type TextBlockListEntry } from './text-blocks';

// The server's read of the Textbausteine. Internal reader: the page has
// established Admin or Büro of the organization. A failed or malformed read
// throws; it never becomes an empty list.

const pageSchema = z.object({
  total: z.number().int().nonnegative(),
  hasAny: z.boolean(),
  rows: z
    .array(
      z.object({
        id: uuidSchema,
        kind: z.enum(TEXT_BLOCK_KINDS),
        name: z.string(),
        body: z.string(),
        version: z.number().int().positive(),
        archived: z.boolean(),
      }) satisfies z.ZodType<TextBlockListEntry>,
    )
    .max(LIST_PAGE_SIZE),
});

export type TextBlockPage = {
  entries: TextBlockListEntry[];
  /** Textbausteine that match the view, kind and search, before the page boundary. */
  total: number;
  /** False while the organization has no Textbaustein at all. */
  hasAnyTextBlock: boolean;
};

/** One page of the organization's active or archived Textbausteine by name. */
export async function readTextBlockPage(
  organizationId: string,
  query: TextBlockListQuery,
): Promise<TextBlockPage> {
  const { data, error } = await createSupabaseAdminClient().rpc('list_offer_text_block_page', {
    p_organization_id: organizationId,
    p_view: query.view,
    ...(query.kind ? { p_kind: query.kind } : {}),
    p_search: query.search,
    p_page: query.page,
    p_page_size: LIST_PAGE_SIZE,
  });
  const parsed = pageSchema.safeParse(data);
  if (error || !parsed.success) throw new Error('offer_text_block_page_read_failed');
  return { entries: parsed.data.rows, total: parsed.data.total, hasAnyTextBlock: parsed.data.hasAny };
}
