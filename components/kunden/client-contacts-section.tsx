'use client';

import { ArchiveRestore, Mail, Phone, Plus } from 'lucide-react';

import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { InlinePending } from '@/components/ui/inline-pending';
import type { ClientContact, ClientSite } from '@/lib/clients/types';
import { SITE_CONTACT_ROLE_LABELS } from '@/lib/clients/site-roles';

import { ContactLink, type ContactRequestHandler } from './contact-link';
import { DoNotContactNotice } from './do-not-contact-notice';
import { ArchivedFacts, FactLine, FactName, FactWords } from './fact-parts';

interface ClientContactRowProps {
  contact: ClientContact;
  /** The Einsatzort the contact lives at or opens; null when it has none. */
  site: ClientSite | null;
  isPendingRow: (id: string) => boolean;
  onRequestContact: ContactRequestHandler;
  isCheckingContact: (contactId: string) => boolean;
  onEditContact: (contact: ClientContact) => void;
}

function ClientContactRow({
  contact,
  site,
  isPendingRow,
  onRequestContact,
  isCheckingContact,
  onEditContact,
}: ClientContactRowProps) {
  return (
    <li className="grid gap-1">
      <FactName
        name={contact.name}
        pending={isPendingRow(contact.id)}
        editLabel="Ansprechpartner bearbeiten"
        onEdit={() => onEditContact(contact)}
      >
        <InlinePending active={isCheckingContact(contact.id)} label="Kontaktvorgaben werden geprüft" />
      </FactName>
      <ContactLines contact={contact} site={site} onRequestContact={onRequestContact} />
    </li>
  );
}

/** What a contact is to the customer and how to reach it. */
export function ContactLines({
  contact,
  site,
  onRequestContact,
}: Pick<ClientContactRowProps, 'contact' | 'site' | 'onRequestContact'>) {
  // Each press checks the contact's preference first.
  const link = { contactId: contact.id, contactName: contact.name, onRequestContact };
  return (
    <>
      <FactWords
        words={[
          contact.isPrimary && 'Hauptkontakt',
          contact.role,
          contact.siteRole && SITE_CONTACT_ROLE_LABELS[contact.siteRole],
          contact.siteRole && site?.name,
        ]}
      />
      {contact.phone && (
        <FactLine icon={Phone}>
          <ContactLink {...link} channel="phone" value={contact.phone} />
        </FactLine>
      )}
      {contact.email && (
        <FactLine icon={Mail}>
          <ContactLink {...link} channel="email" value={contact.email} />
        </FactLine>
      )}
      {contact.notes && <FactWords words={[contact.notes]} />}
    </>
  );
}

interface ClientContactsSectionProps extends Omit<ClientContactRowProps, 'contact' | 'site'> {
  /** The customer's Einsatzorte, to name a contact's own. */
  sites: ClientSite[];
  activeContacts: ClientContact[];
  inactiveContacts: ClientContact[];
  /** The customer's „Nicht kontaktieren“ instruction, before any number a person could dial. */
  doNotContact: string | null;
  /** Why the last archive or restore did not happen. */
  error: string | null;
  onAddContact: () => void;
  onRestoreContact: (contact: ClientContact) => void;
}

export function ClientContactsSection({ onAddContact, ...props }: ClientContactsSectionProps) {
  return (
    <Section
      title="Ansprechpartner"
      density="fact"
      action={{ label: 'Hinzufügen', name: 'Ansprechpartner hinzufügen', icon: Plus, onClick: onAddContact }}
      state={{ kind: 'ready', content: renderContacts(props) }}
    />
  );
}

function renderContacts({
  sites,
  activeContacts,
  inactiveContacts,
  doNotContact,
  error,
  isPendingRow,
  onRestoreContact,
  ...row
}: Omit<ClientContactsSectionProps, 'onAddContact'>) {
  return (
    <>
      {doNotContact && <DoNotContactNotice instruction={doNotContact} className="mb-3" />}
      {activeContacts.length === 0 ? (
        <EmptyState
          size="compact"
          title="Noch keine Ansprechpartner hinterlegt."
          reason="Es ist noch niemand beim Kunden als Kontakt eingetragen."
          nextStep="Trag die erste Person über „Hinzufügen“ ein."
        />
      ) : (
        <ul className="grid gap-4">
          {activeContacts.map((contact) => (
            <ClientContactRow
              key={contact.id}
              contact={contact}
              site={sites.find((site) => site.id === contact.siteId) ?? null}
              isPendingRow={isPendingRow}
              {...row}
            />
          ))}
        </ul>
      )}
      <ArchivedFacts count={inactiveContacts.length}>
        {inactiveContacts.map((contact) => (
          <li key={contact.id} className="flex items-center gap-1.5">
            <span className="truncate">{[contact.name, contact.role].filter(Boolean).join(' · ')}</span>
            <InlinePending active={isPendingRow(contact.id)} />
            <Button
              variant="ghost"
              size="icon"
              label="Ansprechpartner wiederherstellen"
              className="ml-auto text-muted-foreground"
              disabled={isPendingRow(contact.id)}
              onClick={() => onRestoreContact(contact)}
            >
              <ArchiveRestore className="size-3.5" />
            </Button>
          </li>
        ))}
      </ArchivedFacts>
      <ErrorText>{error}</ErrorText>
    </>
  );
}
