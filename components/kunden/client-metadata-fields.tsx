'use client';

import { CheckedContact } from './fact-parts';
import { MetadataSaveError, type MetadataField } from '@/components/shared/metadata-section';
import { CHANGED_MEANWHILE, describeFailure } from '@werkflow/copy/action-messages';
import { updateClient, type UpdateClientInput } from '@/lib/clients/actions';
import { CLIENT_TYPE_LABELS, type Client } from '@/lib/jobs/types';
import { Constants } from '@werkflow/database-types';
import { formatGermanDate } from '@/lib/utils';
import { constrainedValue } from '@/lib/validation/constrained-value';

import { ContactLink } from './contact-link';
import type { useCommunicationContactGuard } from './use-communication-contact-guard';

const CLIENT_SAVE_ERROR_MESSAGES: Record<string, string> = {
  client_changed: CHANGED_MEANWHILE,
  not_authorized: 'Du bist nicht berechtigt, Kunden zu bearbeiten.',
  name_required: 'Bitte gib einen Namen ein.',
  client_not_found: 'Der Kunde wurde nicht gefunden.',
  customer_number_taken: 'Diese Kundennummer ist bereits vergeben.',
  source_number_taken: 'Diese Kundennummer im Altsystem hat schon ein anderer Kunde.',
};

type CustomerContactGuard = Pick<
  ReturnType<typeof useCommunicationContactGuard>,
  'requestContact' | 'isCheckingContact'
>;

type SaveClientField = (input: UpdateClientInput) => Promise<void>;

const clientTypeOptions: { value: string; label: string }[] = [
  { value: 'privat', label: CLIENT_TYPE_LABELS.privat },
  { value: 'gewerblich', label: CLIENT_TYPE_LABELS.gewerblich },
];

/** The name, type, customer number and source number rows. */
function clientIdentityFields(
  client: Client,
  sourceNumber: string | null,
  saveClientField: SaveClientField,
): MetadataField[] {
  return [
    {
      label: 'Name',
      value: client.name,
      editableConfig: {
        savesAsOpened: true,
        type: 'text',
        currentValue: client.name,
        onSave: (v) => saveClientField({ name: v, expected: { name: client.name } }),
      },
    },
    {
      label: 'Typ',
      value: CLIENT_TYPE_LABELS[client.clientType],
      editableConfig: {
        savesAsOpened: true,
        type: 'select',
        currentValue: client.clientType,
        onSave: (v) =>
          saveClientField({
            expected: { clientType: client.clientType },
            clientType: constrainedValue(Constants.public.Enums.client_type, v, 'client type'),
          }),
        options: clientTypeOptions,
      },
    },
    {
      label: 'Kundennummer',
      shortLabel: 'Kundennr.',
      value: client.customerNumber || '—',
      editableConfig: {
        savesAsOpened: true,
        type: 'text',
        currentValue: client.customerNumber ?? '',
        onSave: (v) =>
          saveClientField({ customerNumber: v, expected: { customerNumber: client.customerNumber } }),
        placeholder: 'z. B. K-1001',
      },
    },
    {
      label: 'Kundennummer im Altsystem',
      shortLabel: 'Kundennr. im Altsystem',
      value: sourceNumber || '—',
      editableConfig: {
        savesAsOpened: true,
        type: 'text',
        currentValue: sourceNumber ?? '',
        onSave: (v) => saveClientField({ sourceNumber: v, expected: { sourceNumber } }),
        placeholder: 'Nummer aus dem bisherigen Programm',
      },
    },
  ];
}

/** The contact, address and note rows. */
function clientContactFields(
  client: Client,
  saveClientField: SaveClientField,
  contactGuard: CustomerContactGuard,
): MetadataField[] {
  const contactLink = (channel: 'phone' | 'email', value: string | null) =>
    value ? (
      <CheckedContact inline checking={contactGuard.isCheckingContact(channel)}>
        <ContactLink
          contactId={null}
          contactName={client.name}
          channel={channel}
          value={value}
          onRequestContact={contactGuard.requestContact}
        />
      </CheckedContact>
    ) : (
      '—'
    );
  return [
    {
      label: 'Telefon',
      value: contactLink('phone', client.phone),
      editableConfig: {
        savesAsOpened: true,
        type: 'text',
        currentValue: client.phone ?? '',
        onSave: (v) => saveClientField({ phone: v, expected: { phone: client.phone } }),
        placeholder: 'Telefonnummer',
      },
    },
    {
      label: 'E-Mail',
      value: contactLink('email', client.email),
      editableConfig: {
        savesAsOpened: true,
        type: 'text',
        currentValue: client.email ?? '',
        onSave: (v) => saveClientField({ email: v, expected: { email: client.email } }),
        placeholder: 'E-Mail-Adresse',
      },
    },
    {
      label: 'Adresse',
      value: client.address || '—',
      editableConfig: {
        savesAsOpened: true,
        type: 'textarea',
        currentValue: client.address ?? '',
        onSave: (v) => saveClientField({ address: v, expected: { address: client.address } }),
        placeholder: 'Straße, PLZ, Ort',
      },
    },
    {
      label: 'Notizen',
      value: client.notes || '—',
      editableConfig: {
        savesAsOpened: true,
        type: 'textarea',
        currentValue: client.notes ?? '',
        onSave: (v) => saveClientField({ notes: v, expected: { notes: client.notes } }),
        placeholder: 'Interne Notizen',
      },
    },
  ];
}

/** The editable master-data rows of the customer detail page. */
export function buildClientMetadataFields(
  client: Client,
  sourceNumber: string | null,
  contactGuard: CustomerContactGuard,
): MetadataField[] {
  // A rejected save must surface in the field (MetadataSection catches the
  // throw); a discarded result would close the editor over unsaved data.
  const saveClientField: SaveClientField = async (input) => {
    const result = await updateClient(client.id, input);
    if (!result.success) {
      throw new MetadataSaveError(
        describeFailure(
          result.error,
          CLIENT_SAVE_ERROR_MESSAGES,
          'Die Änderung konnte nicht gespeichert werden.',
        ),
      );
    }
  };

  return [
    ...clientIdentityFields(client, sourceNumber, saveClientField),
    ...clientContactFields(client, saveClientField, contactGuard),
    {
      label: 'Erstellt am',
      value: formatGermanDate(client.createdAt),
    },
  ];
}
