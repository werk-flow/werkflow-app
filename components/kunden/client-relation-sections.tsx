'use client';

import { useState } from 'react';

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

interface ClientRelationSectionsInput {
  clientId: string;
  clientAddress: string | null;
  contacts: ClientContact[];
  sites: ClientSite[];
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
}: Pick<ClientRelationSectionsInput, 'clientId' | 'contacts' | 'sites' | 'siteRoles'> & {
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

/** The page places the contacts and the sites; the dialogs stand once beside them. */
export function useClientRelationSections({
  clientId,
  clientAddress,
  contacts,
  sites,
  siteRoles,
  equipment,
  equipmentLoadFailed,
  doNotContact,
  onRequestContact,
  isCheckingContact,
}: ClientRelationSectionsInput) {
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
    /** The active rows as the page shows them now, for the shortcuts. */
    shown: { contacts: contactState.activeContacts, sites: siteState.activeSites, isPendingRow },
    contacts: (
      <ClientContactsSection
        activeContacts={contactState.activeContacts}
        inactiveContacts={contactState.inactiveContacts}
        doNotContact={doNotContact}
        error={contactError}
        isPendingRow={isPendingRow}
        onRequestContact={onRequestContact}
        isCheckingContact={isCheckingContact}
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
        equipment={equipment}
        equipmentLoadFailed={equipmentLoadFailed}
        error={siteError}
        isPendingRow={isPendingRow}
        onRequestContact={onRequestContact}
        isCheckingContact={isCheckingContact}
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
