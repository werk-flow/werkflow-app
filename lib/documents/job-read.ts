import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import 'server-only';
import { ensureJobAccess } from './access';
import { readLinkedDocuments } from './reads';
import type { DocumentListResult } from './types';

export async function readJobDocuments(caller: ActionContext, jobId: string): Promise<DocumentListResult> {
  const context = { ...caller, admin: createSupabaseAdminClient() };
  const access = await ensureJobAccess(context, jobId);
  if (!access.success) return access;
  return readLinkedDocuments(context, 'job_id', jobId);
}
