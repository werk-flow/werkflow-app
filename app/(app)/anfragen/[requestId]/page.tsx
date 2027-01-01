import { notFound, redirect } from 'next/navigation';

import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { resolvePageMembership } from '@/lib/org/page-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { formatSiteAddress } from '@/lib/clients/types';
import { madeViaAi } from '@/lib/ai/provenance';
import {
  isCallbackOverdue,
  toClientRequest,
  toClientRequestEvent,
  type ClientRequest,
  type ClientRequestEvent,
} from '@/lib/requests/types';
import { logError } from '@/lib/logging';
import type { UserOrg } from '@/lib/org/types';
import { readFurtherWork, requestWorkOf, type FurtherWork } from '@/lib/requests/outcome';
import { readRequestPhotoCase } from '@/lib/requests/photo-case';
import { getRequestDocuments } from '@/lib/documents/actions';
import { getCallerMatches } from '@/lib/requests/actions';
import { getWorkBillingParties } from '@/lib/billing-parties/server';
import {
  RequestDetailContent,
  type RequestDetailData,
  type RequestEventEntry,
} from '@/components/anfragen/request-detail-content';
import {
  anyLabelReadFailed,
  readLabelWave,
  readRequestRow,
  type LabelWave,
} from '@/lib/requests/detail-reads';
import { getManagerAssigneeOptions } from '@/lib/members/manager-assignees';
import { formatProfileName } from '@/lib/members/profile-name';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';

/** The request's history as its card lists it: who acted, and whether WerkFlow KI made the change. */
function historyEntries(
  events: ClientRequestEvent[],
  actors: NonNullable<LabelWave[8]['data']>,
): RequestEventEntry[] {
  const actorById = new Map(actors.map((profile) => [profile.id, profile]));
  return events.map((event) => {
    const actor = event.createdBy ? actorById.get(event.createdBy) : null;
    return {
      id: event.id,
      eventType: event.eventType,
      createdAt: event.createdAt,
      actorName: actor ? formatProfileName(actor) : null,
      viaAi: madeViaAi(event.eventPayload),
    };
  });
}

/** The page's props from both waves; the events are null when their read or the actor read failed. */
function requestDetailData({
  request,
  events,
  eventsFailed,
  assignees,
  documents,
  furtherWork,
  photoCase,
  callerMatches,
  billingParties,
  labelWave,
}: {
  request: ClientRequest;
  events: ClientRequestEvent[];
  eventsFailed: boolean;
  assignees: RequestDetailData['assignees'];
  documents: RequestDetailData['documents'];
  furtherWork: FurtherWork;
  photoCase: RequestDetailData['photoCase'];
  callerMatches: RequestDetailData['callerMatches'];
  billingParties: RequestDetailData['billingParties'];
  labelWave: LabelWave;
}): RequestDetailData {
  const [clientResult, siteResult, contactResult, assigneeResult, equipmentResult, , , , actorsResult] =
    labelWave;
  const eventEntries = historyEntries(events, actorsResult.data ?? []);

  const site = siteResult.data;
  const contact = contactResult.data;
  const equipment = equipmentResult.data;
  const siteAddress = site
    ? formatSiteAddress({ street: site.street, postalCode: site.postal_code, city: site.city })
    : '';

  return {
    request,
    clientName: clientResult.data?.name ?? null,
    siteLabel: site ? [site.name, siteAddress].filter(Boolean).join(' · ') : null,
    siteAddress: siteAddress || null,
    contactLabel: contact
      ? [contact.name, contact.role ? `(${contact.role})` : null].filter(Boolean).join(' ')
      : null,
    contactPhone: contact?.phone ?? null,
    assigneeName: assigneeResult.data ? formatProfileName(assigneeResult.data) : null,
    callbackOverdue: isCallbackOverdue(request, new Date()),
    equipment: equipment
      ? {
          label: `${equipment.equipment_number} · ${equipment.name}`,
          equipmentNumber: equipment.equipment_number,
        }
      : null,
    work: requestWorkOf(labelWave, furtherWork),
    photoCase,
    documents,
    callerMatches,
    billingParties,
    events: eventsFailed || actorsResult.error ? null : eventEntries,
    assignees,
  };
}

/** The first wave beside the history: every read keyed by the request id and the authorized organization. */
function readRequestWave(admin: AdminClient, membership: UserOrg, requestId: string) {
  const activeOrgId = membership.orgId;
  return Promise.all([
    readRequestRow(admin, activeOrgId, requestId),
    getManagerAssigneeOptions(admin, activeOrgId),
    getRequestDocuments(requestId),
    readFurtherWork(admin, activeOrgId, requestId),
    readRequestPhotoCase(membership, requestId).catch((error: unknown) => {
      logError('anfragen.photo_case_read_failed', error);
      return undefined;
    }),
    // Empty for a matched or finished request.
    getCallerMatches(requestId),
    getWorkBillingParties({ kind: 'request', id: requestId }),
  ]);
}

/** The whole history of the request, the newest step first. */
function readRequestEvents(admin: AdminClient, organizationId: string, requestId: string) {
  return readCompleteRows(
    (from, to) =>
      admin
        .from('client_request_events')
        .select('*')
        .eq('request_id', requestId)
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
}

export default async function AnfrageDetailPage({ params }: { params: Promise<{ requestId: string }> }) {
  const { requestId } = await params;

  const { membership } = await resolvePageMembership();

  if (!membership) {
    redirect('/anfragen');
  }

  const activeOrgId = membership.orgId;
  if (!canDoOfficeWork(membership.role)) {
    redirect('/dashboard');
  }

  const admin = createSupabaseAdminClient();

  // Two waves instead of three: everything keyed by the request id and the
  // authorized organization starts with the request row; the reads that need a
  // value from that row, and the event actors, follow together.
  const [
    eventsResult,
    [
      { data: requestRow, error: requestError },
      assignees,
      documentsResult,
      furtherWork,
      photoCase,
      callerMatchesResult,
      billingPartiesResult,
    ],
  ] = await Promise.all([
    readRequestEvents(admin, activeOrgId, requestId),
    readRequestWave(admin, membership, requestId),
  ]);

  if (requestError) {
    return <RequestDetailContent read={{ requestId, failure: { number: null } }} />;
  }
  if (!requestRow) notFound();

  const request = toClientRequest(requestRow);
  const events = (eventsResult.data ?? []).map(toClientRequestEvent);
  const actorIds = Array.from(
    new Set(events.map((event) => event.createdBy).filter((id): id is string => Boolean(id))),
  );

  const labelWave = await readLabelWave(admin, activeOrgId, request, actorIds);
  if (
    !assignees.success ||
    anyLabelReadFailed(labelWave, furtherWork[0]) ||
    furtherWork[1].error ||
    photoCase === undefined
  ) {
    return (
      <RequestDetailContent
        read={{
          requestId,
          failure: {
            number: request.requestNumber,
            detail:
              photoCase === undefined
                ? 'Die Angaben aus dem Fotolink konnten nicht geladen werden.'
                : 'Kunde, Einsatzort, Ansprechpartner, Zuständige, Anlage oder Umwandlung sind gerade nicht erreichbar.',
          },
        }}
      />
    );
  }

  const data = requestDetailData({
    request,
    events,
    eventsFailed: Boolean(eventsResult.error),
    assignees: assignees.options,
    documents: documentsResult.success ? documentsResult.documents : null,
    furtherWork,
    photoCase,
    callerMatches: callerMatchesResult.success
      ? { matches: callerMatchesResult.matches, moreMatches: callerMatchesResult.moreMatches }
      : null,
    billingParties: billingPartiesResult.success ? billingPartiesResult.parties : undefined,
    labelWave,
  });
  return <RequestDetailContent read={{ requestId, data }} />;
}
