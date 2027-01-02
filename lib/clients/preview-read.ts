import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { loadNextFollowUp } from '@/lib/customer-relationships/follow-up-reads';
import type { DueFollowUp } from '@/lib/customer-relationships/types';
import { loggedRead } from '@/lib/data/read-request-cache';
import type { NextJobVisit } from '@/lib/jobs/next-visits';
import { readJobsOfClient, type RelatedJobs } from '@/lib/jobs/related-job-reads';
import type { NextVisits } from '@/lib/jobs/shown-date';
import type { Job, ProjectWithDetails } from '@/lib/jobs/types';
import { buildUnifiedList, sortUnifiedEntries, splitEntries } from '@/lib/jobs/unified-list';
import { getClientRelations } from './actions';
import { requireManagerAndClient, type ClientManagerContext } from './manager-access';
import type { ClientContact, ClientSite } from './types';

/** The rows a group of the preview shows; the customer's page has them all. */
const PREVIEW_ROWS = 5;

/** What the customer list shows beside the previewed customer, to answer a caller. */
export type CustomerPreview = {
  /** The office's instruction to check before anybody contacts the customer. */
  doNotContact: string | null;
  nextFollowUp: DueFollowUp | null;
  /** The first active contacts, the main one first, each with the site it lives at or opens. */
  contacts: { contact: ClientContact; site: ClientSite | null }[];
  contactTotal: number;
  /** The first unfinished work by the date its row shows, the parked after it. */
  work: { record: Job | ProjectWithDetails; visit: NextJobVisit | null }[];
  workTotal: number;
  /** Nothing is open because everything is finished, not because there never was any work. */
  hasFinishedWork: boolean;
};

function unfinishedWork({ jobs, projects }: RelatedJobs, visits: NextVisits) {
  const { active, parked, archived } = splitEntries(buildUnifiedList(jobs, projects));
  const open = [active, parked].flatMap((entries) => sortUnifiedEntries(entries, 'datum', 'asc', {}, visits));
  return {
    work: open
      .slice(0, PREVIEW_ROWS)
      .map((entry) =>
        entry.type === 'project'
          ? { record: entry.project, visit: null }
          : { record: entry.job, visit: visits[entry.job.id] ?? null },
      ),
    workTotal: open.length,
    hasFinishedWork: archived.length > 0,
  };
}

const readDoNotContact = ({ admin, orgId }: ClientManagerContext, clientId: string) =>
  loggedRead(
    'getCustomerPreview: communication settings read failed',
    admin
      .from('client_communication_settings')
      .select('do_not_contact_instruction')
      .eq('organization_id', orgId)
      .eq('client_id', clientId)
      .maybeSingle(),
  );

/**
 * The previewed customer's contacts, unfinished work and next follow-up, for Admin and Büro. One part
 * that cannot be read fails the whole answer, so a gap never reads as „nothing there“.
 */
export async function getCustomerPreview(
  clientId: string,
): Promise<ActionResult<{ preview: CustomerPreview }>> {
  const auth = await requireManagerAndClient(clientId);
  if (!auth.success) return auth;
  const { context } = auth;
  const [relations, work, next, settings] = await Promise.all([
    getClientRelations(clientId),
    readJobsOfClient(context.admin, context.orgId, clientId),
    loadNextFollowUp(context, clientId),
    readDoNotContact(context, clientId),
  ]);
  if (!relations.success) return relations;
  if (!work.success) return work;
  if (!next.success) return next;
  // Without its visits the work would show the planned date as if nobody came.
  if (settings.error || !work.nextVisits) return { success: false, error: 'load_failed' };
  const { contacts, sites } = relations;
  return {
    success: true,
    preview: {
      doNotContact: settings.data?.do_not_contact_instruction ?? null,
      nextFollowUp: next.followUp,
      contacts: contacts
        .slice(0, PREVIEW_ROWS)
        .map((contact) => ({ contact, site: sites.find((site) => site.id === contact.siteId) ?? null })),
      contactTotal: contacts.length,
      ...unfinishedWork(work, work.nextVisits),
    },
  };
}
