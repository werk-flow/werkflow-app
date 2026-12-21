'use client';

import { isDocumentLinkRefreshEvent } from '@/lib/documents/realtime';

import { useState, type ComponentProps } from 'react';
import { RecordPage, type RecordSections } from '@/components/shared/record-page';
import { InlinePending } from '@/components/ui/inline-pending';
import { REQUEST_DOCUMENTS_DESCRIPTION, requestBack } from './request-frame';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { ContextualDocumentsSection } from '@/components/dokumente/contextual-documents-section';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { RealtimeTable } from '@/lib/realtime/tables';
import { type CallerMatchList, type ClientRequest } from '@/lib/requests/types';
import type { OrganizationDocument } from '@/lib/documents/types';
import { RequestHeaderBadges } from './request-badges';
import { AttachRequestDialog } from './attach-request-dialog';
import { CloseRequestDialog } from './close-request-dialog';
import { ConvertRequestDialog } from './convert-request-dialog';
import { EditRequestDialog } from './edit-request-dialog';
import { RequestCustomerCard } from './request-customer-card';
import { RequestFactsCard } from './request-facts-card';
import type { WorkBillingParties } from '@/lib/billing-parties/types';
import { ConvertRequestToServiceDialog } from './convert-request-to-service-dialog';
import { requestActions } from './request-header-actions';
import { RequestHistoryCard } from './request-history-card';
import { RequestMatchFields } from './request-match-fields';
import { RequestOutcomeNotices } from './request-outcome-notices';
import { useRequestDetailActions } from './use-request-detail-actions';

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
  convertedLink: { label: string; href: string | null } | null;
  /** The existing work the request was attached to. */
  attachedLink: { label: string; href: string } | null;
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

type RequestDetailSectionsProps = Omit<ComponentProps<typeof RequestCustomerCard>, 'request' | 'data'> & {
  data: RequestDetailData;
};

function requestSections({ data, isEditable, ...customerProps }: RequestDetailSectionsProps): RecordSections {
  const { request } = data;
  return {
    facts: {
      title: 'Kunde',
      state: {
        kind: 'ready',
        content: (
          <RequestCustomerCard request={request} data={data} isEditable={isEditable} {...customerProps} />
        ),
      },
    },
    main: {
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
          />
        ),
      },
    },
    side: {
      afterMain: {
        state: data.documents
          ? {
              kind: 'ready',
              content: (
                <ContextualDocumentsSection
                  title="Dokumente & Bilder"
                  description={REQUEST_DOCUMENTS_DESCRIPTION}
                  documents={data.documents}
                  documentTarget={{ kind: 'request', requestId: request.id }}
                  canUpload={isEditable}
                  emphasizeUpload={false}
                  canManage
                />
              ),
            }
          : { kind: 'failed', message: 'Dokumente und Bilder konnten nicht geladen werden' },
      },
    },
    history: {
      title: 'Verlauf',
      state: data.events
        ? { kind: 'ready', content: <RequestHistoryCard events={data.events} /> }
        : { kind: 'failed', message: 'Der Verlauf der Anfrage konnte nicht geladen werden' },
    },
  };
}

/** The one header dialog that is open, if any. */
type RequestDialog = 'service' | 'convert' | 'attach' | 'close' | 'edit';

interface RequestDetailDialogsProps {
  data: RequestDetailData;
  openDialog: RequestDialog | null;
  onOpenDialogChange: (dialog: RequestDialog | null) => void;
  /** Fires after the server confirmed a dialog's change. */
  onSaved: () => void;
}

/** The convert, attach, close and edit dialogs the header actions open. */
function RequestDetailDialogs({ data, openDialog, onOpenDialogChange, onSaved }: RequestDetailDialogsProps) {
  const openChange = (dialog: RequestDialog) => (open: boolean) => onOpenDialogChange(open ? dialog : null);
  const { request } = data;
  return (
    <>
      {openDialog === 'service' && request.clientId && request.siteId && (
        <ConvertRequestToServiceDialog requestId={request.id} onOpenChange={openChange('service')} />
      )}
      <ConvertRequestDialog
        request={request}
        requestClient={
          request.clientId && data.clientName ? { id: request.clientId, name: data.clientName } : null
        }
        requestSiteAddress={data.siteAddress}
        open={openDialog === 'convert'}
        onOpenChange={openChange('convert')}
        onSaved={onSaved}
      />

      <AttachRequestDialog
        requestId={request.id}
        open={openDialog === 'attach'}
        onOpenChange={openChange('attach')}
        onSaved={onSaved}
      />

      <CloseRequestDialog
        requestId={request.id}
        open={openDialog === 'close'}
        onOpenChange={openChange('close')}
        onSaved={onSaved}
      />

      <EditRequestDialog
        request={request}
        assignees={data.assignees}
        open={openDialog === 'edit'}
        onOpenChange={openChange('edit')}
        onSaved={onSaved}
      />
    </>
  );
}

/**
 * Refreshes the page when the request, its documents, its Anlage or, while
 * the caller is unmatched, the customers and contacts its caller matches
 * against change.
 */
function useRequestLiveUpdates(callerUnmatched: boolean, namesEquipment: boolean): void {
  const tables: RealtimeTable[] = ['client_requests', 'documents', 'document_links', 'invoices'];
  if (namesEquipment) tables.push('installed_equipment');
  if (callerUnmatched) tables.push('clients', 'client_contacts');
  // One hook, so one burst across these tables refreshes the route once.
  useRealtimeRouterRefresh({ tables, eventFilter: isDocumentLinkRefreshEvent });
}

export function RequestDetailContent({ data }: { data: RequestDetailData }) {
  const { request } = data;
  const actions = useRequestDetailActions(request, (data.callerMatches?.matches.length ?? 0) > 0);
  const { isPending, markSettling } = actions;
  const [openDialog, setOpenDialog] = useState<RequestDialog | null>(null);

  const isEditable = request.status === 'offen' || request.status === 'in_klaerung';
  useRequestLiveUpdates(isEditable && !request.clientId, request.equipmentId !== null);

  return (
    <>
      <RequestRecord data={data} actions={actions} isEditable={isEditable} setOpenDialog={setOpenDialog} />
      <RequestDetailDialogs
        data={data}
        openDialog={openDialog}
        onOpenDialogChange={setOpenDialog}
        onSaved={markSettling}
      />

      {/* Match an existing customer to an unknown-caller request */}
      <Dialog open={actions.matchOpen} onOpenChange={actions.handleMatchOpenChange} pending={isPending}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>Kunden zuordnen</DialogTitle>
            <DialogDescription>
              Die erfassten Anruferdaten bleiben zur Nachvollziehbarkeit an der Anfrage erhalten.
            </DialogDescription>
          </DialogHeader>
          <RequestMatchFields
            matchClientId={actions.matchClientId}
            matchSiteId={actions.matchSiteId}
            matchContactId={actions.matchContactId}
            matchError={actions.matchError}
            matchClientError={actions.matchClientError}
            isPending={isPending}
            onClientChange={actions.selectMatchClient}
            onSiteChange={actions.setMatchSiteId}
            onContactChange={actions.setMatchContactId}
            onCancel={() => actions.setMatchOpen(false)}
            onConfirm={actions.handleMatchConfirm}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}

function RequestRecord({
  data,
  actions,
  isEditable,
  setOpenDialog,
}: {
  data: RequestDetailData;
  actions: ReturnType<typeof useRequestDetailActions>;
  isEditable: boolean;
  setOpenDialog: (dialog: RequestDialog) => void;
}) {
  const { request } = data;
  const { shownStatus, isPending } = actions;
  return (
    <RecordPage
      back={requestBack}
      number={request.requestNumber || 'Anfrage'}
      state={{
        kind: 'ready',
        title: request.summary,
        badges: <RequestHeaderBadges status={shownStatus} urgency={request.urgency} />,
        customer: data.clientName ?? request.callerName,
        address: data.siteAddress ?? request.callerAddress,
        feedback: (
          <>
            <InlinePending active={isPending || actions.isSettling} label="Anfrage wird gespeichert" />
            {actions.headerError && <ErrorText>{actions.headerError}</ErrorText>}
          </>
        ),
        notice: (
          <RequestOutcomeNotices
            request={request}
            convertedLink={data.convertedLink}
            attachedLink={data.attachedLink}
          />
        ),
        ...requestActions({
          request,
          shownStatus,
          isEditable,
          isPending,
          onConvert: () => setOpenDialog('convert'),
          onService: () => setOpenDialog('service'),
          onAttach: () => setOpenDialog('attach'),
          onEdit: () => setOpenDialog('edit'),
          onStatusToggle: actions.handleStatusToggle,
          onClose: () => setOpenDialog('close'),
          onReopen: actions.handleReopen,
        }),
        ...requestSections({
          data,
          isEditable,
          isPending,
          promoteArmed: actions.promoteArmed,
          customerError: actions.customerError,
          onMatch: () => actions.setMatchOpen(true),
          onAssignMatch: actions.handleAssignMatch,
          onPromote: actions.handlePromote,
        }),
      }}
    />
  );
}
