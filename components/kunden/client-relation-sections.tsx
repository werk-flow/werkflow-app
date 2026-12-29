'use client';

import { useState } from 'react';

import { useRouterRefresh } from '@/components/ui/refresh-button';
import type { ClientContact, ClientSite } from '@/lib/clients/types';
import type { ClientSiteRole } from '@/lib/clients/site-roles';
import type { EquipmentListItem } from '@/lib/installed-equipment/types';

import { ClientContactDialog } from './client-contact-dialog';
import { isProvisionalRelationId } from './client-relation-drafts';
import { ClientContactsSection } from './client-contacts-section';
import { ClientSiteDialog } from './client-site-dialog';
import { ClientSiteRolesDialog } from './client-site-roles-dialog';
import { ClientSitesSection } from './client-sites-section';
import type { ContactRequestHandler } from './contact-link';
import { useClientContacts } from './use-client-contacts';
import { useClientSites } from './use-client-sites';
import { useRelationRowTasks } from './use-relation-row-tasks';

interface ClientRelations {
  contacts: ClientContact[];
  sites: ClientSite[];
}

/** What the sections hold until contacts and sites were read once. */
const NO_RELATIONS: ClientRelations = { contacts: [], sites: [] };

interface ClientRelationSectionsInput {
  clientId: string;
  clientAddress: string | null;
  /** Null for a failed read. */
  relations: ClientRelations | null;
  /** Every role on the customer's own Einsatzorte; null when they could not be read. */
  siteRoles: ClientSiteRole[] | null;
  equipment: EquipmentListItem[];
  equipmentLoadFailed: boolean;
  /** The customer's „Nicht kontaktieren“ instruction; null without one. */
  doNotContact: string | null;
  onRequestContact: ContactRequestHandler;
  /** The contact guard is checking this contact's preferences on the server. */
  isCheckingContact: (contactId: string) => boolean;
}

/** The contact, site and role dialogs; each opens from its section. */
function ClientRelationDialogs({
  clientId,
  contacts,
  sites,
  siteRoles,
  rolesSiteId,
  onCloseRoles,
  contactState,
  siteState,
}: Pick<ClientRelationSectionsInput, 'clientId' | 'siteRoles'> &
  ClientRelations & {
    rolesSiteId: string | null;
    onCloseRoles: () => void;
    contactState: ReturnType<typeof useClientContacts>;
    siteState: ReturnType<typeof useClientSites>;
  }) {
  return (
    <>
      <ClientContactDialog
        sites={[...siteState.activeSites, ...siteState.inactiveSites].filter(
          (site) => !isProvisionalRelationId(site.id),
        )}
        contactDialog={contactState.contactDialog}
        onContactDialogChange={contactState.setContactDialog}
        onSave={contactState.saveContact}
        onArchive={contactState.archiveContact}
      />
      <ClientSiteDialog
        siteDialog={siteState.siteDialog}
        contacts={contacts}
        onSiteDialogChange={siteState.setSiteDialog}
        onSave={siteState.saveSite}
        onArchive={siteState.archiveSite}
      />
      <ClientSiteRolesDialog
        site={sites.find((site) => site.id === rolesSiteId) ?? null}
        clientId={clientId}
        roles={siteRoles}
        onClose={onCloseRoles}
      />
    </>
  );
}

/** A failed refresh keeps the last contacts and sites on the page, with an open editor and a refused archive. */
function useLastRelations(relations: ClientRelations | null) {
  const [known, setKnown] = useState(relations);
  if (relations && relations !== known) setKnown(relations);
  const { refresh, isPending } = useRouterRefresh();
  return { lastRead: relations ?? known, refresh: { failed: !relations, retry: refresh, isPending } };
}

/** The page places the contacts and the sites; the dialogs stand once beside them. */
export function useClientRelationSections(props: ClientRelationSectionsInput) {
  const { clientId, clientAddress, relations, siteRoles } = props;
  const { lastRead, refresh } = useLastRelations(relations);
  const { contacts, sites } = lastRead ?? NO_RELATIONS;
  const rowTasks = useRelationRowTasks();
  const [contactError, setContactError] = useState<string | null>(null);
  const [siteError, setSiteError] = useState<string | null>(null);
  const [rolesSiteId, setRolesSiteId] = useState<string | null>(null);
  const contactState = useClientContacts({ clientId, contacts, rowTasks, setSectionError: setContactError });
  const siteState = useClientSites({
    clientId,
    clientAddress,
    sites,
    rowTasks,
    setSectionError: setSiteError,
  });
  const isPendingRow = (id: string) =>
    rowTasks.isBusy(id) || contactState.isOptimistic(id) || siteState.isOptimistic(id);

  return {
    /** The contacts and sites as last read; null until a read succeeded. */
    lastRead,
    /** The active rows as the page shows them now, for the shortcuts. */
    shown: { contacts: contactState.activeContacts, sites: siteState.activeSites, isPendingRow },
    contacts: (
      <ClientContactsSection
        activeContacts={contactState.activeContacts}
        inactiveContacts={contactState.inactiveContacts}
        doNotContact={props.doNotContact}
        refresh={refresh}
        error={contactError}
        isPendingRow={isPendingRow}
        onRequestContact={props.onRequestContact}
        isCheckingContact={props.isCheckingContact}
        onAddContact={contactState.openNewContact}
        onEditContact={contactState.openContactEditor}
        onRestoreContact={contactState.toggleContactActive}
        sites={sites}
      />
    ),
    sites: (
      <ClientSitesSection
        clientId={clientId}
        clientAddress={clientAddress}
        contacts={[...contactState.activeContacts, ...contactState.inactiveContacts]}
        roles={siteRoles}
        onOpenRoles={(site) => setRolesSiteId(site.id)}
        activeSites={siteState.activeSites}
        inactiveSites={siteState.inactiveSites}
        equipment={props.equipment}
        equipmentLoadFailed={props.equipmentLoadFailed}
        stale={refresh.failed}
        error={siteError}
        isPendingRow={isPendingRow}
        onRequestContact={props.onRequestContact}
        isCheckingContact={props.isCheckingContact}
        onAddSite={siteState.openNewSite}
        onAdoptAddress={siteState.adoptAddressAsSite}
        onEditSite={siteState.openSiteEditor}
        onRestoreSite={siteState.toggleSiteActive}
      />
    ),
    dialogs: (
      <ClientRelationDialogs
        clientId={clientId}
        contacts={contacts}
        sites={sites}
        siteRoles={siteRoles}
        rolesSiteId={rolesSiteId}
        onCloseRoles={() => setRolesSiteId(null)}
        contactState={contactState}
        siteState={siteState}
      />
    ),
  };
}
