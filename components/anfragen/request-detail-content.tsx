'use client';

import { useState } from 'react';

import { PHOTO_CASE_LIVE_TABLES } from '@/components/automationen/live-tables';
import type { RecordGroups } from '@/components/shared/record-groups';
import { RecordPage } from '@/components/shared/record-page';
import type { RequestPhotoCase } from '@/lib/requests/photo-case';
import type { RequestWork } from '@/lib/requests/outcome';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { WorkBillingParties } from '@/lib/billing-parties/types';
import { isDocumentLinkRefreshEvent } from '@/lib/documents/realtime';
import type { OrganizationDocument } from '@/lib/documents/types';
import type { RealtimeTable } from '@/lib/realtime/tables';
import type { CallerMatchList, ClientRequest } from '@/lib/requests/types';
import { RequestHeaderBadges } from './request-badges';
import { requestCustomerFacts } from './request-customer-card';
import { RequestDialogs } from './request-dialogs';
import { RequestDocuments } from './request-documents';
import { RequestDescription, RequestFactsCard } from './request-facts-card';
import { RequestFeedback } from './request-feedback';
import { requestBack } from './request-frame';
import { requestActions, type RequestDialog } from './request-header-actions';
import { RequestHistoryCard } from './request-history-card';
import { RequestLoadFailure } from './request-load-failure';
import { useRequestDetailActions } from './use-request-detail-actions';
import { useLastRequestRead, type FailedRefresh } from './use-last-request-read';

export type RequestEventEntry = {
  id: string;
  eventType: string;
  createdAt: string;
  actorName: string | null;
  /** WerkFlow KI made the change once the actor approved it. */
  viaAi: boolean;
};

export type RequestDetailData = {
  request: ClientRequest;
  clientName: string | null;
  siteLabel: string | null;
  /** The request's work site as one address line, the conversion's default „Ort“. */
  siteAddress: string | null;
  contactLabel: string | null;
  contactPhone: string | null;
  assigneeName: string | null;
  /** The promised callback had passed when the page was read. */
  callbackOverdue: boolean;
  /** The request's Anlage with the number of its detail page. */
  equipment: { label: string; equipmentNumber: string } | null;
  work: RequestWork | null;
  photoCase: RequestPhotoCase | null;
  /** Null when the read failed, so the region shows the failure instead of "none". */
  documents: OrganizationDocument[] | null;
  /** Customers the unmatched caller may already be; null when the lookup failed. */
  callerMatches: CallerMatchList | null;
  /** Auftraggeber and Rechnungsempfänger; undefined when the read failed, and the card reads them. */
  billingParties: WorkBillingParties | undefined;
  /** Null when the read failed, so the region shows the failure instead of "none". */
  events: RequestEventEntry[] | null;
  assignees: Array<{ userId: string; name: string }>;
};

/** What one read of the page answered: the request, or that it is unavailable right now. */
export type RequestDetailRead =
  | { requestId: string; data: RequestDetailData; failure?: never }
  | { requestId: string; data?: never; failure: { number: string | null; detail?: string } };

/** The page's two reads that can fail alone show it in their own region. */
function requestSections(
  data: RequestDetailData,
  {
    isEditable,
    isOutdated,
    documentsOutdated,
  }: { isEditable: boolean; isOutdated: boolean; documentsOutdated: boolean },
): Pick<RecordGroups, 'main' | 'side' | 'history'> {
  const { request, documents, events, photoCase } = data;
  return {
    main: [
      {
        id: 'details',
        title: 'Details',
        state: {
          kind: 'ready',
          content: (
            <RequestFactsCard
              request={request}
              assigneeName={data.assigneeName}
              callbackOverdue={data.callbackOverdue}
              equipment={data.equipment}
              billingParties={data.billingParties}
              isEditable={isEditable}
              isOutdated={isOutdated}
            />
          ),
        },
      },
      ...(request.details || photoCase
        ? [
            {
              id: 'beschreibung',
              title: 'Beschreibung',
              state: {
                kind: 'ready',
                content: <RequestDescription details={request.details} photoCase={photoCase} />,
              } as const,
            },
          ]
        : []),
    ],
    side: {
      afterFacts: [
        {
          id: 'dokumente',
          state: documents
            ? {
                kind: 'ready',
                content: (
                  <RequestDocuments
                    requestId={request.id}
                    documents={documents}
                    canUpload={isEditable}
                    isOutdated={documentsOutdated}
                  />
                ),
              }
            : { kind: 'failed', message: 'Dokumente und Bilder konnten nicht geladen werden' },
        },
      ],
    },
    history: [
      {
        id: 'verlauf',
        title: 'Verlauf',
        state: events
          ? { kind: 'ready', content: <RequestHistoryCard events={events} /> }
          : { kind: 'failed', message: 'Der Verlauf der Anfrage konnte nicht geladen werden' },
      },
    ],
  };
}

/**
 * Refreshes the request with its documents and Anlage, and with its linked case
 * also when the member's access changes. An unmatched caller also depends on
 * the customers and contacts it might match.
 */
function useRequestLiveUpdates({ request, photoCase }: RequestDetailData, isEditable: boolean): void {
  const tables: RealtimeTable[] = ['client_requests', 'documents', 'document_links', 'invoices'];
  if (request.equipmentId !== null) tables.push('installed_equipment');
  if (isEditable && !request.clientId) tables.push('clients', 'client_contacts');
  // Who may be responsible for it, offered while it can be edited.
  if (isEditable)
    tables.push(
      'employee_records',
      'organization_members',
      'personnel_access_lifecycles',
      'personnel_onboarding_requirements',
    );
  // One hook, so one burst across these tables refreshes the route once.
  useRealtimeRouterRefresh({
    tables: photoCase ? [...tables, ...PHOTO_CASE_LIVE_TABLES] : tables,
    eventFilter: isDocumentLinkRefreshEvent,
  });
}

/**
 * The page of one request. A refresh that fails keeps the last request on
 * screen with its open dialog and what was typed there, and says so.
 */
export function RequestDetailContent({ read }: { read: RequestDetailRead }) {
  const { data, failedRefresh, documentsOutdated } = useLastRequestRead(read);
  if (data)
    return <RequestRecord data={data} failedRefresh={failedRefresh} documentsOutdated={documentsOutdated} />;
  return <RequestLoadFailure number={read.failure?.number} detail={read.failure?.detail} />;
}

function RequestRecord({
  data,
  failedRefresh,
  documentsOutdated,
}: {
  data: RequestDetailData;
  failedRefresh: FailedRefresh;
  documentsOutdated: boolean;
}) {
  const { request } = data;
  const actions = useRequestDetailActions(request, (data.callerMatches?.matches.length ?? 0) > 0);
  const { shownStatus, isPending } = actions;
  // An outdated request offers no new change until it is read again; an open dialog keeps working.
  const isOutdated = failedRefresh === 'request';
  const disabled = isPending || isOutdated;
  const [openDialog, setOpenDialog] = useState<RequestDialog | null>(null);
  const isEditable = request.status === 'offen' || request.status === 'in_klaerung';
  useRequestLiveUpdates(data, isEditable);

  return (
    <>
      <RecordPage
        variant="standard"
        back={requestBack}
        number={request.requestNumber || 'Anfrage'}
        state={{
          kind: 'ready',
          title: request.summary,
          badges: <RequestHeaderBadges status={shownStatus} urgency={request.urgency} />,
          customer: data.clientName ?? request.callerName,
          address: data.siteAddress ?? request.callerAddress,
          feedback: (
            <RequestFeedback
              failedRefresh={failedRefresh}
              isSaving={isPending || actions.isSettling}
              error={actions.headerActionError}
            />
          ),
          ...requestActions({
            data,
            shownStatus,
            isEditable,
            disabled,
            onOpen: setOpenDialog,
            onStatusToggle: actions.handleStatusToggle,
            onReopen: actions.handleReopen,
          }),
          facts: requestCustomerFacts(data, {
            isEditable,
            isPending,
            disabled,
            promoteArmed: actions.promoteArmed,
            customerActionError: actions.customerActionError,
            onMatch: () => setOpenDialog('match'),
            onAssignMatch: actions.handleAssignMatch,
            onPromote: actions.handlePromote,
          }),
          ...requestSections(data, { isEditable, isOutdated, documentsOutdated }),
        }}
      />
      <RequestDialogs
        data={data}
        openDialog={openDialog}
        onOpenDialogChange={setOpenDialog}
        onSaved={actions.markSettling}
        onAssignCustomer={actions.assignCustomer}
      />
    </>
  );
}
