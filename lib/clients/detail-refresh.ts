import type { ClientSiteRole } from '@/lib/clients/site-roles';
import type { RealtimeChangeEvent } from '@/lib/realtime/events';
import { MEMBER_ACCESS_TABLES } from '@/lib/realtime/tables';

/** The records of others a customer page shows, by the id a change names. */
export type CustomerRelatedRecords = {
  /** Other customers and Einsatzorte, through the roles. */
  clientIds: ReadonlySet<string>;
  siteIds: ReadonlySet<string>;
  /** The jobs whose next visit the work list names; a visit carries its job, not the customer. */
  jobIds: ReadonlySet<string>;
  /** The open Anfragen on the page: one moved to another customer must leave. */
  requestIds: ReadonlySet<string>;
};

export function customerRelatedRecords(
  roles: readonly ClientSiteRole[] | null,
  jobs: readonly { id: string }[],
  requests: readonly { id: string }[],
): CustomerRelatedRecords {
  return {
    jobIds: new Set(jobs.map((job) => job.id)),
    requestIds: new Set(requests.map((request) => request.id)),
    clientIds: new Set((roles ?? []).flatMap((role) => [role.holderClientId, role.siteClientId])),
    siteIds: new Set((roles ?? []).map((role) => role.siteId)),
  };
}

/**
 * Whether a change reaches the customer page: the customer's own rows, a
 * role naming it as holder, a renamed or archived holder, owner or
 * Einsatzort its roles show, a visit of its jobs, an Anfrage that leaves it,
 * and a member's access, which decides who can own a follow-up. A deletion
 * without its owner refreshes.
 */
export function isCustomerDetailEvent(
  event: RealtimeChangeEvent,
  clientId: string,
  related: CustomerRelatedRecords,
): boolean {
  if (MEMBER_ACCESS_TABLES.some((table) => table === event.table)) return true;
  const row = event.new ?? event.old;
  if (!row) return false;
  const id = typeof row.id === 'string' ? row.id : null;
  if (event.table === 'clients') return id === clientId || (id !== null && related.clientIds.has(id));
  if (event.table === 'client_sites' && id !== null && related.siteIds.has(id)) return true;
  if (event.table === 'client_requests' && id !== null && related.requestIds.has(id)) return true;
  if (event.table === 'planning_occurrences' && typeof row.job_id === 'string')
    return related.jobIds.has(row.job_id);
  if (event.table === 'client_site_roles' && row.holder_client_id === clientId) return true;
  if (row.client_id === undefined) return event.eventType === 'DELETE';
  return row.client_id === clientId;
}
