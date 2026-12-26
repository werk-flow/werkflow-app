'use client';

import { Archive, ArchiveRestore, Navigation, Pencil, Phone, ReceiptText, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { lazyCreateInvoiceDialog } from '@/components/rechnungen/create-invoice-button';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import type { RecordAction, RecordTools } from '@/components/shared/record-actions';
import { contactTelHref } from '@/lib/clients/contact-phone';
import { formatSiteAddress, type ClientContact, type ClientSite } from '@/lib/clients/types';
import type { Client } from '@/lib/jobs/types';
import { routeHref } from '@/lib/ui/contact-links';

import type { useClientRemoval } from './use-client-deletion';
import type { useCommunicationContactGuard } from './use-communication-contact-guard';

// The form downloads on the menu item's intent, so opening a customer never carries it.
const lazyEditDialog = lazyDialog(() => import('./edit-client-dialog').then((mod) => mod.EditClientDialog));

/** The page's header action, its menu and the dialogs they open. */
export function useClientRecordTools({
  client,
  archived,
  removal,
}: {
  client: Client;
  archived: boolean;
  removal: Pick<ReturnType<typeof useClientRemoval>, 'openRemoval' | 'restore' | 'isRestoring'>;
}) {
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const invoiceWaiting = lazyCreateInvoiceDialog.useWaiting(invoiceOpen);
  const editWaiting = lazyEditDialog.useWaiting(editOpen);

  const tools: RecordTools = {
    // An archived customer takes no new invoice.
    ...(!archived && {
      action: {
        id: 'create-invoice',
        label: 'Rechnung erstellen',
        icon: ReceiptText,
        preload: lazyCreateInvoiceDialog.preload,
        pending: invoiceWaiting,
        onClick: () => setInvoiceOpen(true),
      },
    }),
    menu: [
      {
        id: 'edit',
        label: 'Bearbeiten',
        icon: Pencil,
        preload: lazyEditDialog.preload,
        pending: editWaiting,
        onClick: () => setEditOpen(true),
      },
      archived
        ? {
            id: 'restore',
            label: 'Kunde wiederherstellen',
            icon: ArchiveRestore,
            pending: removal.isRestoring,
            onClick: () => void removal.restore(),
          }
        : {
            id: 'archive',
            label: 'Kunde archivieren',
            icon: Archive,
            onClick: () => removal.openRemoval('archive'),
          },
      {
        id: 'delete',
        label: 'Kunde löschen',
        icon: Trash2,
        danger: true,
        onClick: () => removal.openRemoval('delete'),
      },
    ],
  };
  const dialogs = (
    <>
      <lazyCreateInvoiceDialog.Dialog
        open={invoiceOpen}
        onOpenChange={setInvoiceOpen}
        preset={{ client: { id: client.id, name: client.name }, work: null }}
      />
      <lazyEditDialog.Dialog client={client} open={editOpen} onOpenChange={setEditOpen} />
    </>
  );
  return { tools, dialogs };
}

/**
 * A phone's two shortcuts: call the Hauptkontakt, else the customer's own number, whichever reads as one
 * number, through the contact check; and the way to the Hauptstandort, else to the customer's address.
 * Each is absent without its fact. They follow the rows on the page, a change not yet saved included, and a
 * Hauptkontakt still being saved cannot be called: the check needs its stored record.
 */
export function clientQuickActions(
  client: Client,
  shown: { contacts: ClientContact[]; sites: ClientSite[]; isPendingRow: (id: string) => boolean },
  guard: Pick<ReturnType<typeof useCommunicationContactGuard>, 'requestContact' | 'isCheckingContact'>,
): RecordAction[] {
  const main = shown.contacts.find((contact) => contact.isPrimary && contactTelHref(contact.phone ?? ''));
  const href = contactTelHref(main?.phone ?? client.phone ?? '');
  const site = shown.sites.find((entry) => entry.isPrimary);
  const address = (site && formatSiteAddress(site)) || client.address;
  const actions: RecordAction[] = [];
  if (href)
    actions.push({
      id: 'call',
      label: 'Anrufen',
      // The button has no room for a name, and a call must not reach somebody unexpected.
      accessibleName: main ? `Hauptkontakt ${main.name} anrufen` : `${client.name} anrufen`,
      icon: Phone,
      disabled: main !== undefined && shown.isPendingRow(main.id),
      pending: guard.isCheckingContact(main?.id ?? 'phone'),
      onClick: () =>
        guard.requestContact({
          contactId: main?.id ?? null,
          contactName: main?.name ?? client.name,
          channel: 'phone',
          href,
        }),
    });
  if (address)
    actions.push({
      id: 'route',
      label: 'Route',
      icon: Navigation,
      href: routeHref(address),
      accessibleName: `Route zu ${address} öffnen`,
    });
  return actions;
}
