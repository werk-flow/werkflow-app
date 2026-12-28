import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { formatSiteRowAddress } from '@/lib/clients/types';
import { logReadErrors, logReadFailure } from '@/lib/data/read-request-cache';
import { readCurrentWorkLeadName } from '@/lib/projects/work-lead-reads';
import { workLeadTargetSchema, type WorkLeadTarget } from '@/lib/projects/work-lead-types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { authenticateAndAuthorize, type AuthContext } from './auth';
import { jobListQuery, type JobListQueries } from './list-page';
import { countJobListEntries, readJobListPage } from './list-server';

async function countUndated(context: AuthContext) {
  try {
    return await countJobListEntries(context, 'active', jobListQuery({ undated: true }));
  } catch (error) {
    logReadFailure('Work list count failed', error);
    return 'load_failed' as const;
  }
}

/** The list and the office's unfiltered figure share the same verified caller. */
export async function readWorkList(
  queries: JobListQueries,
  organizationId: string,
  userId: string,
): Promise<{
  page: Exclude<Awaited<ReturnType<typeof readJobListPage>>, 'load_failed'>;
  undated: number | 'load_failed' | null;
} | null> {
  const auth = await authenticateAndAuthorize();
  if (!auth.success || auth.context.orgId !== organizationId || auth.context.userId !== userId) return null;
  const { context } = auth;
  const [page, undated] = await Promise.all([
    readJobListPage(context, queries, true),
    context.isManagerOrAbove ? countUndated(context) : null,
  ]);
  return page === 'load_failed' ? null : { page, undated };
}

/** A project job has its own site, but its project's lead. Only the server chooses those IDs. */
export async function readWorkListPreview(
  input: WorkLeadTarget & { organizationId: string },
): Promise<ActionResult<{ address: string | null; lead: string | null }>> {
  const parsed = workLeadTargetSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  const { orgId, isManagerOrAbove } = auth.context;
  if (!isManagerOrAbove || orgId !== input.organizationId) return { success: false, error: 'not_authorized' };
  const { targetType, targetId } = parsed.data;
  const admin = createSupabaseAdminClient();
  const record =
    targetType === 'job'
      ? await admin
          .from('jobs')
          .select('site_id,project_id,location')
          .eq('organization_id', orgId)
          .eq('id', targetId)
          .maybeSingle()
      : await admin
          .from('projects')
          .select('site_id')
          .eq('organization_id', orgId)
          .eq('id', targetId)
          .maybeSingle();
  if (record.error) {
    logReadErrors('Work preview record read failed', record.error);
    return { success: false, error: 'load_failed' };
  }
  if (!record.data) return { success: false, error: 'not_found' };
  const row = record.data;
  const projectId = 'project_id' in row ? row.project_id : null;
  const [site, lead] = await Promise.all([
    row.site_id
      ? admin
          .from('client_sites')
          .select('street,postal_code,city')
          .eq('organization_id', orgId)
          .eq('id', row.site_id)
          .maybeSingle()
      : null,
    readCurrentWorkLeadName(
      orgId,
      projectId ? { targetType: 'project', targetId: projectId } : { targetType, targetId },
    ),
  ]);
  if (site?.error || !lead.success) {
    logReadErrors('Work preview site read failed', site?.error);
    return { success: false, error: 'load_failed' };
  }
  const snapshot = 'location' in row ? row.location : null;
  return {
    success: true,
    address: (site?.data && formatSiteRowAddress(site.data)) || snapshot || null,
    lead: lead.name,
  };
}
