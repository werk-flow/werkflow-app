'use client';

import { CustomerNotice, CustomerReadFrame } from './customer-section-parts';
import { ArchiveRestore } from 'lucide-react';
import type { ReactNode } from 'react';

import type { OrgMemberOption } from '@/components/auftraege/shared/employee-multi-select';
import { ContextualDocumentsSection } from '@/components/dokumente/contextual-documents-section';
import { ClientConditionsSection } from '@/components/kunden/client-conditions-section';
import { ClientHeldRolesSection, heldSiteRoles } from '@/components/kunden/client-held-roles-section';
import { ClientLinkedWorkSection } from '@/components/kunden/client-linked-work-section';
import { buildClientMetadataFields } from '@/components/kunden/client-metadata-fields';
import { ClientInvoicesSection } from '@/components/kunden/client-invoices-section';
import { ClientOffersSection } from '@/components/kunden/client-offers-section';
import { ClientPaymentTermsSection } from '@/components/kunden/client-payment-terms-section';
import { clientQuickActions, useClientRecordTools } from '@/components/kunden/client-record-tools';
import { useClientRelationSections } from '@/components/kunden/client-relation-sections';
import { ClientRemovalDialog } from '@/components/kunden/client-removal-dialog';
import { ClientRequestsSection } from '@/components/kunden/client-requests-section';
import { useCustomerRelationshipSections } from '@/components/kunden/customer-relationship-sections';
import { useClientRemoval } from '@/components/kunden/use-client-deletion';
import { useCommunicationContactGuard } from '@/components/kunden/use-communication-contact-guard';
import { MetadataSection } from '@/components/shared/metadata-section';
import { RecordNextStep } from '@/components/shared/record-groups';
import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';
import { RecordPage } from '@/components/shared/record-page';
import { Section } from '@/components/shared/section';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { MEMBER_ACCESS_TABLES } from '@/lib/realtime/tables';
import {
  customerRelatedRecords,
  isCustomerDetailEvent,
  type CustomerRelatedRecords,
} from '@/lib/clients/detail-refresh';
import type { ClientSiteRole } from '@/lib/clients/site-roles';
import type { ClientContact, ClientSite } from '@/lib/clients/types';
import type { CustomerRelationshipBundle } from '@/lib/customer-relationships/types';
import type { OrganizationDocument } from '@/lib/documents/types';
import type { EquipmentListItem } from '@/lib/installed-equipment/types';
import type { CustomerPaymentTerms } from '@/lib/invoices/customer-payment-terms';
import type { AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import type { ClientJobs } from '@/lib/jobs/related-job-reads';
import { CLIENT_TYPE_LABELS, type Client } from '@/lib/jobs/types';
import type { InvoicePage } from '@/lib/invoices/list-page';
import type { OfferPage } from '@/lib/offers/list-page';
import { namesConditionLeistung, type CustomerConditions } from '@/lib/price-catalog/customer-conditions';
import type { OpenClientRequest } from '@/lib/requests/open-client-requests';
import { formatBerlinDateTime } from '@/lib/utils';

/** Null for a failed read, so the region shows the failure instead of "none". */
interface KundenDetailContentProps {
  client: Client;
  /** When the customer was archived; null while it is active. */
  archivedAt: string | null;
  /** The number the previous system gave the customer. */
  sourceNumber: string | null;
  relations: { contacts: ClientContact[]; sites: ClientSite[] } | null;
  /** Roles on the customer's Einsatzorte and roles it holds elsewhere; null for a failed read. */
  siteRoles: ClientSiteRole[] | null;
  documents: OrganizationDocument[] | null;
  linkedWork: ClientJobs | null;
  /** The company's people; null for a failed read. */
  members: OrgMemberOption[] | null;
  visibleColumns: AuftraegeColumnId[];
  currentUserId: string;
  relationshipBundle: CustomerRelationshipBundle | null;
  equipment: EquipmentListItem[];
  equipmentLoadFailed: boolean;
  /** The customer's newest offers; null for a failed read. */
  offers: OfferPage | null;
  /** The customer's last changed invoices; null for a failed read. */
  invoices: InvoicePage | null;
  /** The customer's Kundenkonditionen, newest version first; null for a failed read. */
  conditions: CustomerConditions | null;
  paymentTerms: CustomerPaymentTerms | null;
  /** The customer's open Anfragen; null for a failed read. */
  requests: OpenClientRequest[] | null;
}

/** Each read settles separately. Keep the last value only within this customer's page. */
function useCustomerReads(props: KundenDetailContentProps) {
  const key = props.client.id;
  const work = useGroupRead(props.linkedWork, key);
  const members = useGroupRead(props.members, key);
  const roles = useGroupRead(props.siteRoles, key);
  const equipment = useGroupRead(props.equipmentLoadFailed ? null : props.equipment, key);
  const relationship = useGroupRead(props.relationshipBundle, key);
  const offers = useGroupRead(props.offers, key);
  const invoices = useGroupRead(props.invoices, key);
  const requests = useGroupRead(props.requests, key);
  const conditions = useGroupRead(props.conditions, key);
  const terms = useGroupRead(props.paymentTerms, key);
  const documents = useGroupRead(props.documents, key);
  return {
    ...props,
    linkedWork: work.shown,
    members: members.shown,
    siteRoles: roles.shown,
    equipment: equipment.shown ?? [],
    equipmentLoadFailed: !equipment.shown,
    relationshipBundle: relationship.shown,
    requests: requests.shown,
    offers: offers.shown,
    invoices: invoices.shown,
    conditions: conditions.shown,
    paymentTerms: terms.shown,
    documents: documents.shown,
    stale: {
      work: { ...work.stale, stale: work.stale.stale || members.stale.stale },
      roles: roles.stale,
      sites: { ...roles.stale, stale: roles.stale.stale || equipment.stale.stale },
      relationship: relationship.stale,
      requests: requests.stale,
      offers: offers.stale,
      invoices: invoices.stale,
      conditions: conditions.stale,
      terms: terms.stale,
      documents: documents.stale,
    },
  };
}

type ShownCustomer = ReturnType<typeof useCustomerReads>;

/** Keep the wrapper mounted across a failed refresh so a section never loses an open editor. */
function recordGroup(id: string, section: ReactNode, read?: ReturnType<typeof useGroupRead>['stale']) {
  const content = read ? (
    <StaleRegion stale={read.stale} onRetry={read.onRetry}>
      {section}
    </StaleRegion>
  ) : (
    section
  );
  return { id, state: { kind: 'ready', content } as const };
}
const failedGroup = (id: string, title: string, message: string) =>
  recordGroup(id, <Section title={title} state={{ kind: 'failed', message }} />);

/** The customer as one record, for Admin and Büro: who it is, what runs, what comes next. */
export function KundenDetailContent({ read }: { read: KundenDetailContentProps | null }) {
  // The route keys this boundary by organization, viewer and customer. Only a read failure returns null.
  const { shown, stale } = useGroupRead(read);
  return (
    <CustomerReadFrame stale={stale.stale} onRetry={stale.onRetry}>
      {shown && <CustomerRecord read={shown} />}
    </CustomerReadFrame>
  );
}

function CustomerRecord({ read }: { read: KundenDetailContentProps }) {
  const props = useCustomerReads(read);
  const { client, archivedAt, siteRoles, relationshipBundle, conditions, stale } = props;
  const archived = archivedAt !== null;
  const removal = useClientRemoval(client);
  const guard = useCommunicationContactGuard({ clientId: client.id });
  const related = customerRelatedRecords(siteRoles, props.linkedWork?.jobs ?? [], props.requests ?? []);
  useKundenDetailRealtime(client.id, related, conditions, removal.isLeaving, removal.isLeavingRef);
  const { tools, dialogs } = useClientRecordTools({ client, archived, removal });
  const relation = useClientRelationSections({
    clientId: client.id,
    clientAddress: client.address,
    relations: props.relations,
    siteRoles: siteRoles?.filter((role) => role.siteClientId === client.id) ?? null,
    equipment: props.equipment,
    equipmentLoadFailed: props.equipmentLoadFailed,
    doNotContact: relationshipBundle?.communicationSettings?.doNotContactInstruction ?? null,
    onRequestContact: guard.requestContact,
    isCheckingContact: guard.isCheckingContact,
  });
  const relationship = useCustomerRelationshipSections({
    clientId: client.id,
    currentUserId: props.currentUserId,
    contacts: relation.lastRead?.contacts ?? [],
    bundle: relationshipBundle,
  });

  return (
    <>
      <RecordPage
        variant="standard"
        back={{ label: 'Kunden', href: '/kunden' }}
        number={client.customerNumber || client.name}
        state={{
          kind: 'ready',
          title: client.name,
          ...(archived && {
            badges: (
              <StatusPill domain="archive" state="archived">
                Archiviert
              </StatusPill>
            ),
          }),
          customer: CLIENT_TYPE_LABELS[client.clientType],
          address: client.address,
          feedback: archived && (
            <ArchivedClientNotice
              archivedAt={archivedAt}
              isRestoring={removal.isRestoring}
              onRestore={removal.restore}
            />
          ),
          quick:
            !props.relations && relation.lastRead ? [] : clientQuickActions(client, relation.shown, guard),
          ...tools,
          ...nextGroup(relationship.nextStep, stale.relationship),
          facts: factGroups(props, relation, relationship, guard),
          main: workGroups(props, relationship),
          side: sideGroups(props),
          groupHistory: true,
          history: relationshipBundle
            ? [recordGroup('kundenhistorie', relationship.timeline, stale.relationship)]
            : [],
        }}
      />
      {relation.dialogs}
      {relationship.dialog}
      {guard.dialog}
      {dialogs}
      <ClientRemovalDialog
        client={client}
        isArchived={archived}
        removal={removal.removal}
        onClose={removal.closeRemoval}
        onRemoved={removal.onRemoved}
      />
    </>
  );
}

function nextGroup(
  { next }: ReturnType<typeof useCustomerRelationshipSections>['nextStep'],
  read: ShownCustomer['stale']['relationship'],
) {
  if (!next) return {};
  return {
    next: {
      region: (
        <StaleRegion stale={read.stale} onRetry={read.onRetry}>
          <RecordNextStep step={next} />
        </StaleRegion>
      ),
    },
  };
}

/** Who to talk to, where, under which rules, and the master data. */
function factGroups(
  { client, sourceNumber, siteRoles, relationshipBundle, stale }: ShownCustomer,
  relation: ReturnType<typeof useClientRelationSections>,
  relationship: ReturnType<typeof useCustomerRelationshipSections>,
  guard: ReturnType<typeof useCommunicationContactGuard>,
) {
  const held = siteRoles && heldSiteRoles(client.id, siteRoles);
  return [
    ...(relation.lastRead
      ? [
          recordGroup('ansprechpartner', relation.contacts),
          recordGroup('einsatzorte', relation.sites, stale.sites),
        ]
      : [
          failedGroup(
            'ansprechpartner',
            'Ansprechpartner',
            'Ansprechpartner und Einsatzorte konnten nicht geladen werden',
          ),
        ]),
    ...(relationshipBundle
      ? [recordGroup('kontaktvorgaben', relationship.preferences, stale.relationship)]
      : []),
    recordGroup(
      'kundendetails',
      <Section
        title="Kundendetails"
        density="fact"
        state={{
          kind: 'ready',
          content: (
            <div className="hyphens-auto">
              <MetadataSection
                variant="compact"
                fields={buildClientMetadataFields(client, sourceNumber, guard)}
                isEditable
              />
            </div>
          ),
        }}
      />,
    ),
    // Hidden while empty: most customers hold no role at another customer's Einsatzort.
    ...(held?.length === 0
      ? []
      : [
          held
            ? recordGroup('rollen', <ClientHeldRolesSection held={held} />, stale.roles)
            : failedGroup(
                'rollen',
                'Rollen an Einsatzorten',
                'Die Rollen an Einsatzorten konnten nicht geladen werden',
              ),
        ]),
  ];
}

/** What runs, what the customer asked for, what is to follow up, what was offered and billed. */
function workGroups(props: ShownCustomer, relationship: ReturnType<typeof useCustomerRelationshipSections>) {
  const { client, linkedWork, members, visibleColumns, requests, offers, invoices } = props;
  return [
    recordGroup(
      'arbeit',
      <ClientLinkedWorkSection
        client={client}
        linkedWork={linkedWork}
        members={members}
        visibleColumns={visibleColumns}
      />,
      props.stale.work,
    ),
    // Hidden while empty: most customers have no open Anfrage, and the history keeps the finished ones.
    ...(requests?.length === 0 && !props.stale.requests.stale
      ? []
      : [recordGroup('anfragen', <ClientRequestsSection requests={requests} />, props.stale.requests)]),
    props.relationshipBundle
      ? recordGroup('nachfassaktionen', relationship.followUps, props.stale.relationship)
      : failedGroup(
          'nachfassaktionen',
          'Nachfassaktionen',
          'Kundenhistorie, Nachfassaktionen und Kontaktvorgaben konnten nicht geladen werden',
        ),
    recordGroup('angebote', <ClientOffersSection clientId={client.id} offers={offers} />, props.stale.offers),
    recordGroup(
      'rechnungen',
      <ClientInvoicesSection clientId={client.id} invoices={invoices} />,
      props.stale.invoices,
    ),
  ];
}

/** Prices and payment share the work's column until a third one fits; the documents close the facts. */
function sideGroups({ client, archivedAt, conditions, paymentTerms, documents, stale }: ShownCustomer) {
  const archived = archivedAt !== null;
  return {
    afterMain: [
      recordGroup(
        'konditionen',
        <ClientConditionsSection clientId={client.id} archived={archived} conditions={conditions} />,
        stale.conditions,
      ),
      recordGroup(
        'zahlungsbedingungen',
        <ClientPaymentTermsSection clientId={client.id} archived={archived} terms={paymentTerms} />,
        stale.terms,
      ),
    ],
    afterFacts: [
      documents
        ? recordGroup(
            'dokumente',
            <ContextualDocumentsSection
              title="Dokumente"
              bare
              documents={documents}
              documentTarget={{ kind: 'client', clientId: client.id }}
              contextLabel={client.name}
              canUpload
              canManage
              emphasizeUpload={false}
              retryStale={
                stale.documents.stale
                  ? async () => {
                      await stale.documents.onRetry();
                    }
                  : undefined
              }
            />,
            stale.documents,
          )
        : failedGroup('dokumente', 'Dokumente', 'Die Kundendokumente konnten nicht geladen werden'),
    ],
  };
}

/** Colleagues' contact/site/master-data changes, and a Leistung the conditions name, appear without a reload. */
function useKundenDetailRealtime(
  clientId: string,
  related: CustomerRelatedRecords,
  conditions: CustomerConditions | null,
  isLeaving: boolean,
  isLeavingRef: React.RefObject<boolean>,
): void {
  useRealtimeRouterRefresh({
    enabled: !isLeaving,
    tables: [
      'clients',
      'client_contacts',
      'client_sites',
      'client_site_roles',
      'client_requests',
      'client_follow_ups',
      'client_communication_settings',
      'client_communication_preferences',
      'jobs',
      'projects',
      'planning_occurrences',
      'document_links',
      'installed_equipment',
      'offers',
      'invoices',
      'leistung_signals',
      // Who can own a follow-up.
      ...MEMBER_ACCESS_TABLES,
    ],
    eventFilter: (event) =>
      !isLeavingRef.current &&
      (event.table === 'leistung_signals'
        ? namesConditionLeistung(conditions, event)
        : isCustomerDetailEvent(event, clientId, related)),
  });
}

/** An archived customer says so above its details and offers to restore it. */
function ArchivedClientNotice({
  archivedAt,
  isRestoring,
  onRestore,
}: {
  archivedAt: string;
  isRestoring: boolean;
  onRestore: () => void;
}) {
  return (
    <CustomerNotice>
      <p className="text-action text-muted-foreground">
        Archiviert am {formatBerlinDateTime(archivedAt)}. Der Kunde fehlt in der Kundenliste und in der
        Kundenauswahl für neue Arbeit. Seine Aufträge und sein Verlauf bleiben erhalten.
      </p>
      <Button variant="outline" size="sm" pending={isRestoring} onClick={onRestore}>
        <ArchiveRestore />
        Wiederherstellen
      </Button>
    </CustomerNotice>
  );
}
