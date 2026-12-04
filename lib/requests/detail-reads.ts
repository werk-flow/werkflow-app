import 'server-only';

import type { AdminClient } from '@/lib/supabase/admin';
import { readInBatches } from '@/lib/supabase/query-batches';
import type { ClientRequest } from './types';

// The Anfrage detail's reads by the organization the caller established:
// the request row, and the labels its page and WerkFlow KI's anfrage_lesen
// show beside it (werk-flow/werkflow-planning#541). Each read is keyed by the
// organization, so another organization's request or record reads as none.

function requestRowRead(admin: AdminClient, organizationId: string, requestId: string) {
  return admin
    .from('client_requests')
    .select('*')
    .eq('id', requestId)
    .eq('organization_id', organizationId)
    .maybeSingle();
}

type RequestRowRead = Awaited<ReturnType<typeof requestRowRead>>;

/** The request row of the organization, or none. */
export async function readRequestRow(
  admin: AdminClient,
  organizationId: string,
  requestId: string,
): Promise<RequestRowRead> {
  return requestRowRead(admin, organizationId, requestId);
}

/** The request's customer by id and name, or none. */
function clientRead(admin: AdminClient, organizationId: string, request: ClientRequest) {
  return request.clientId
    ? admin
        .from('clients')
        .select('id, name')
        .eq('id', request.clientId)
        .eq('organization_id', organizationId)
        .maybeSingle()
    : Promise.resolve({ data: null, error: null });
}

/** The request's Einsatzort, or none. */
function siteRead(admin: AdminClient, organizationId: string, request: ClientRequest) {
  return request.siteId
    ? admin
        .from('client_sites')
        .select('*')
        .eq('id', request.siteId)
        .eq('organization_id', organizationId)
        .maybeSingle()
    : Promise.resolve({ data: null, error: null });
}

/** The request's Anlage, or none. */
function equipmentRead(admin: AdminClient, organizationId: string, request: ClientRequest) {
  return request.equipmentId
    ? admin
        .from('installed_equipment')
        .select('id, equipment_number, name')
        .eq('id', request.equipmentId)
        .eq('organization_id', organizationId)
        .maybeSingle()
    : Promise.resolve({ data: null, error: null });
}

function placeReads(admin: AdminClient, organizationId: string, request: ClientRequest) {
  return Promise.all([
    clientRead(admin, organizationId, request),
    siteRead(admin, organizationId, request),
    equipmentRead(admin, organizationId, request),
  ]);
}

export type RequestPlace = Awaited<ReturnType<typeof placeReads>>;

/** Where the request is for, as its page labels it: the customer, the Einsatzort and the Anlage. */
export async function readRequestPlace(
  admin: AdminClient,
  organizationId: string,
  request: ClientRequest,
): Promise<RequestPlace> {
  return placeReads(admin, organizationId, request);
}

function labelWaveReads(admin: AdminClient, activeOrgId: string, request: ClientRequest, actorIds: string[]) {
  return Promise.all([
    clientRead(admin, activeOrgId, request),
    siteRead(admin, activeOrgId, request),
    request.contactId
      ? admin
          .from('client_contacts')
          .select('*')
          .eq('id', request.contactId)
          .eq('organization_id', activeOrgId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    request.assignedTo
      ? admin
          .from('profiles')
          .select('id, first_name, last_name, email')
          .eq('id', request.assignedTo)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    equipmentRead(admin, activeOrgId, request),
    request.convertedJobId
      ? admin
          .from('jobs')
          .select('id, title, job_number')
          .eq('id', request.convertedJobId)
          .eq('organization_id', activeOrgId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    request.convertedProjectId
      ? admin
          .from('projects')
          .select('id, name, project_number')
          .eq('id', request.convertedProjectId)
          .eq('organization_id', activeOrgId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    request.convertedOfferId
      ? admin
          .from('offers')
          .select('id, offer_number')
          .eq('id', request.convertedOfferId)
          .eq('organization_id', activeOrgId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    // One request has a handful of events, so the actor list is small.
    readInBatches(actorIds, (batch) =>
      admin.from('profiles').select('id, first_name, last_name, email').in('id', batch),
    ),
  ]);
}

export type LabelWave = Awaited<ReturnType<typeof labelWaveReads>>;

/** The reads that need a value from the request row, and the event actors. */
export async function readLabelWave(
  admin: AdminClient,
  organizationId: string,
  request: ClientRequest,
  actorIds: string[],
): Promise<LabelWave> {
  return labelWaveReads(admin, organizationId, request, actorIds);
}

/**
 * A failed label read would show a missing customer, site, contact, assignee,
 * Anlage or conversion as if there were none, so it fails the page instead.
 */
export function anyLabelReadFailed(labelWave: LabelWave, convertedServiceCaseResult: object): boolean {
  const [
    clientResult,
    siteResult,
    contactResult,
    assigneeResult,
    equipmentResult,
    convertedJobResult,
    convertedProjectResult,
    convertedOfferResult,
  ] = labelWave;
  const results: ReadonlyArray<object> = [
    clientResult,
    siteResult,
    contactResult,
    assigneeResult,
    equipmentResult,
    convertedJobResult,
    convertedProjectResult,
    convertedOfferResult,
    convertedServiceCaseResult,
  ];
  return results.some((result) => 'error' in result && Boolean(result.error));
}
