import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { formatSiteRowAddress } from '@/lib/clients/types';
import { logReadErrors } from '@/lib/data/read-request-cache';
import { readCurrentWorkLeadName } from '@/lib/projects/work-lead-reads';
import { workLeadTargetSchema, type WorkLeadTarget } from '@/lib/projects/work-lead-types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { authenticateAndAuthorize } from './auth';
import type { JobListQueries } from './list-page';
import { readJobListPage } from './list-server';

/** The list of the verified caller, only while the page asks for that same person and organization. */
export async function readWorkList(
  queries: JobListQueries,
  organizationId: string,
  userId: string,
): Promise<Exclude<Awaited<ReturnType<typeof readJobListPage>>, 'load_failed'> | null> {
  const auth = await authenticateAndAuthorize();
  if (!auth.success || auth.context.orgId !== organizationId || auth.context.userId !== userId) return null;
  const page = await readJobListPage(auth.context, queries, true);
  return page === 'load_failed' ? null : page;
}

/** Only the server chooses the site and the parent project for lead fallback. */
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
  const {
    site_id: siteId,
    project_id: projectId,
    location,
  } = { project_id: null, location: null, ...record.data };
  const [site, lead] = await Promise.all([
    siteId
      ? admin
          .from('client_sites')
          .select('street,postal_code,city')
          .eq('organization_id', orgId)
          .eq('id', siteId)
          .maybeSingle()
      : null,
    readCurrentWorkLeadName(orgId, parsed.data, projectId),
  ]);
  if (site?.error || !lead.success) {
    logReadErrors('Work preview site read failed', site?.error);
    return { success: false, error: 'load_failed' };
  }
  return {
    success: true,
    address: (site?.data && formatSiteRowAddress(site.data)) || location || null,
    lead: lead.name,
  };
}
