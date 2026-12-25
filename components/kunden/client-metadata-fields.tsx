'use client';

import { InlinePending } from '@/components/ui/inline-pending';
import { MetadataSaveError, MetadataSection, type MetadataField } from '@/components/shared/metadata-section';
import { Section } from '@/components/shared/section';
import { describeFailure } from '@werkflow/copy/action-messages';
import { updateClient, type UpdateClientInput } from '@/lib/clients/actions';
import { CLIENT_TYPE_LABELS, type Client } from '@/lib/jobs/types';
import { Constants } from '@werkflow/database-types';
import { formatGermanDate } from '@/lib/utils';
import { constrainedValue } from '@/lib/validation/constrained-value';

import { ContactLink } from './contact-link';
import type { useCommunicationContactGuard } from './use-communication-contact-guard';

const CLIENT_SAVE_ERROR_MESSAGES: Record<string, string> = {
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
        type: 'text',
        currentValue: client.name,
        onSave: (v) => saveClientField({ name: v }),
      },
    },
    {
      label: 'Typ',
      value: CLIENT_TYPE_LABELS[client.clientType],
      editableConfig: {
        type: 'select',
        currentValue: client.clientType,
        onSave: (v) =>
          saveClientField({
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
        type: 'text',
        currentValue: client.customerNumber ?? '',
        onSave: (v) => saveClientField({ customerNumber: v }),
        placeholder: 'z. B. K-1001',
      },
    },
    {
      label: 'Kundennummer im Altsystem',
      shortLabel: 'Kundennr. im Altsystem',
      value: sourceNumber || '—',
      editableConfig: {
        type: 'text',
        currentValue: sourceNumber ?? '',
        onSave: (v) => saveClientField({ sourceNumber: v }),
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
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <ContactLink
          contactId={null}
          contactName={client.name}
          channel={channel}
          value={value}
          onRequestContact={contactGuard.requestContact}
        />
        <InlinePending
          active={contactGuard.isCheckingContact(channel)}
          label="Kontaktvorgaben werden geprüft"
        />
      </span>
    ) : (
      '—'
    );
  return [
    {
      label: 'Telefon',
      value: contactLink('phone', client.phone),
      editableConfig: {
        type: 'text',
        currentValue: client.phone ?? '',
        onSave: (v) => saveClientField({ phone: v }),
        placeholder: 'Telefonnummer',
      },
    },
    {
      label: 'E-Mail',
      value: contactLink('email', client.email),
      editableConfig: {
        type: 'text',
        currentValue: client.email ?? '',
        onSave: (v) => saveClientField({ email: v }),
        placeholder: 'E-Mail-Adresse',
      },
    },
    {
      label: 'Adresse',
      value: client.address || '—',
      editableConfig: {
        type: 'textarea',
        currentValue: client.address ?? '',
        onSave: (v) => saveClientField({ address: v }),
        placeholder: 'Straße, PLZ, Ort',
      },
    },
    {
      label: 'Notizen',
      value: client.notes || '—',
      editableConfig: {
        type: 'textarea',
        currentValue: client.notes ?? '',
        onSave: (v) => saveClientField({ notes: v }),
        placeholder: 'Interne Notizen',
      },
    },
  ];
}

/** The editable master-data rows of the customer detail page. */
function buildClientMetadataFields(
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

/** The master data, each value edited in place. */
export function ClientDetailsSection({
  client,
  sourceNumber,
  guard,
}: {
  client: Client;
  sourceNumber: string | null;
  guard: CustomerContactGuard;
}) {
  return (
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
    />
  );
}
