import 'server-only';

import { INVOICE_TAX_RATES } from '@/lib/invoices/types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import type { LeistungListQuery } from './list-page';
import { PACKAGE_LINE_KINDS, type PackageLine, type PackageListEntry } from './packages';

// The server's reads of the Leistungspakete. Internal readers: the caller has
// established Admin or Büro of the organization. A failed or malformed read
// throws; it never becomes an empty list or a missing Paket.

const lineSchema = z.object({
  kind: z.enum(PACKAGE_LINE_KINDS),
  entryId: uuidSchema.nullable(),
  number: z.string().nullable(),
  name: z.string(),
  description: z.string(),
  unit: z.string(),
  quantity: z.string(),
  unitPriceCents: z.number().int().nonnegative().nullable(),
  taxRateBasisPoints: z.literal(INVOICE_TAX_RATES).nullable(),
  archived: z.boolean(),
}) satisfies z.ZodType<PackageLine>;

const packagePageSchema = z.object({
  total: z.number().int().nonnegative(),
  hasAny: z.boolean(),
  rows: z
    .array(
      z.object({
        id: uuidSchema,
        name: z.string(),
        version: z.number().int().positive(),
        archived: z.boolean(),
        lines: z.array(lineSchema),
      }) satisfies z.ZodType<PackageListEntry>,
    )
    .max(LIST_PAGE_SIZE),
});

export type PackagePage = {
  entries: PackageListEntry[];
  /** Pakete that match the view and the search, before the page boundary. */
  total: number;
  /** False while the organization has no Paket at all. */
  hasAnyPackage: boolean;
};

/** One page of the organization's active or archived Pakete by name, each with its newest version's lines. */
export async function readPackagePage(
  organizationId: string,
  query: LeistungListQuery,
): Promise<PackagePage> {
  const { data, error } = await createSupabaseAdminClient().rpc('list_offer_package_page', {
    p_organization_id: organizationId,
    p_view: query.view,
    p_search: query.search,
    p_page: query.page,
    p_page_size: LIST_PAGE_SIZE,
  });
  const parsed = packagePageSchema.safeParse(data);
  if (error || !parsed.success) throw new Error('offer_package_page_read_failed');
  return { entries: parsed.data.rows, total: parsed.data.total, hasAnyPackage: parsed.data.hasAny };
}

const packageSchema = z
  .object({
    id: uuidSchema,
    name: z.string(),
    archived: z.boolean(),
    versionId: uuidSchema,
    version: z.number().int().positive(),
    lines: z.array(lineSchema),
  })
  .nullable();

export type OrganizationPackage = NonNullable<z.infer<typeof packageSchema>>;

/** A Paket of the organization with its newest version's lines; null for none. */
export async function readOrganizationPackage(
  organizationId: string,
  packageId: string,
): Promise<OrganizationPackage | null> {
  const { data, error } = await createSupabaseAdminClient().rpc('get_offer_package', {
    p_organization_id: organizationId,
    p_package_id: packageId,
  });
  const parsed = packageSchema.safeParse(data);
  if (error || !parsed.success) throw new Error('offer_package_read_failed');
  return parsed.data;
}
