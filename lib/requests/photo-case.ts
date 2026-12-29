import 'server-only';

import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import type { UserOrg } from '@/lib/org/types';
import { isAutomationReleasedFor } from '@/lib/photo-cases/release-gate';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

export type RequestPhotoCase = { id: string; hasPhotos: boolean };

/** A photo counts only once sent as a document, including a photo the office asked for later. */
export async function readRequestPhotoCase(
  { orgId, role }: Pick<UserOrg, 'orgId' | 'role'>,
  requestId: string,
): Promise<RequestPhotoCase | null> {
  if (!canDoOfficeWork(role) || !(await isAutomationReleasedFor(orgId))) return null;
  const { data, error } = await createSupabaseAdminClient()
    .from('photo_cases')
    .select('id, photo_case_files(id)')
    .eq('organization_id', orgId)
    .eq('request_id', requestId)
    .not('photo_case_files.document_id', 'is', null)
    .limit(1, { referencedTable: 'photo_case_files' })
    .maybeSingle();
  if (error) throw error;
  return data ? { id: data.id, hasPhotos: data.photo_case_files.length > 0 } : null;
}
