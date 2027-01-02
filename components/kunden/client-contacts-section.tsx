'use client';

import { Mail, Phone, Plus } from 'lucide-react';

import { FactLine } from '@/components/shared/fact-line';
import { Section } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { RecordBody } from '@/components/shared/record-rows';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { InlinePending } from '@/components/ui/inline-pending';
import type { ClientContact, ClientSite } from '@/lib/clients/types';
import { SITE_CONTACT_ROLE_LABELS } from '@/lib/clients/site-roles';

import { ContactLink, type ContactRequestHandler } from './contact-link';
import { DoNotContactNotice } from './do-not-contact-notice';
import { ArchivedFact, ArchivedFacts, FactItem, FactList, FactName, FactWords } from './fact-parts';

interface ClientContactRowProps {
  contact: ClientContact;
  /** The Einsatzort the contact lives at or opens; null when it has none. */
  site: ClientSite | null;
  isPendingRow: (id: string) => boolean;
  onRequestContact: ContactRequestHandler;
  isCheckingContact: (contactId: string) => boolean;
  onEditContact: (contact: ClientContact) => void;
}

/** What a contact does and how to reach them. Each press checks the contact's preference first. */
export function ContactLines({
  contact,
  site,
  onRequestContact,
}: Pick<ClientContactRowProps, 'contact' | 'site' | 'onRequestContact'>) {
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
        <FactLine icon={Phone} name="Telefon">
          <ContactLink
            contactId={contact.id}
            contactName={contact.name}
            onRequestContact={onRequestContact}
            channel="phone"
            value={contact.phone}
          />
        </FactLine>
      )}
      {contact.email && (
        <FactLine icon={Mail} name="E-Mail">
          <ContactLink
            contactId={contact.id}
            contactName={contact.name}
            onRequestContact={onRequestContact}
            channel="email"
            value={contact.email}
          />
        </FactLine>
      )}
      {contact.notes && <FactWords words={[contact.notes]} />}
    </>
  );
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
    <FactItem>
      <FactName
        name={contact.name}
        pending={isPendingRow(contact.id)}
        editLabel="Ansprechpartner bearbeiten"
        onEdit={() => onEditContact(contact)}
      >
        <InlinePending active={isCheckingContact(contact.id)} label="Kontaktvorgaben werden geprüft" />
      </FactName>
      <ContactLines contact={contact} site={site} onRequestContact={onRequestContact} />
    </FactItem>
  );
}

interface ClientContactsSectionProps extends Omit<ClientContactRowProps, 'contact' | 'site'> {
  /** The customer's Einsatzorte, to name a contact's own. */
  sites: ClientSite[];
  activeContacts: ClientContact[];
  inactiveContacts: ClientContact[];
  /** The customer's „Nicht kontaktieren“ instruction, before any number a person could dial. */
  doNotContact: string | null;
  /** Contacts and sites come from one read, so its failed refresh is named once, here, for both. */
  refresh: { failed: boolean; retry: () => void; isPending: boolean };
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
      action={{
        label: 'Hinzufügen',
        name: 'Ansprechpartner hinzufügen',
        icon: Plus,
        onClick: onAddContact,
        disabled: props.refresh.failed,
      }}
      state={{ kind: 'ready', content: renderContacts(props) }}
    />
  );
}

function renderContacts({
  sites,
  activeContacts,
  inactiveContacts,
  doNotContact,
  refresh,
  error,
  isPendingRow,
  onRestoreContact,
  ...row
}: Omit<ClientContactsSectionProps, 'onAddContact'>) {
  return (
    <RecordBody>
      {doNotContact && <DoNotContactNotice instruction={doNotContact} />}
      <StaleRegion
        stale={refresh.failed}
        onRetry={async () => refresh.retry()}
        retryPending={refresh.isPending}
        notice="Ansprechpartner und Einsatzorte konnten nicht aktualisiert werden und sind eventuell nicht mehr aktuell."
      >
        {activeContacts.length === 0 ? (
          <EmptyState
            size="compact"
            title="Noch keine Ansprechpartner hinterlegt."
            reason="Es ist noch niemand beim Kunden als Kontakt eingetragen."
            nextStep="Trag die erste Person über „Hinzufügen“ ein."
          />
        ) : (
          <FactList>
            {activeContacts.map((contact) => (
              <ClientContactRow
                key={contact.id}
                contact={contact}
                site={sites.find((site) => site.id === contact.siteId) ?? null}
                isPendingRow={isPendingRow}
                onRequestContact={row.onRequestContact}
                isCheckingContact={row.isCheckingContact}
                onEditContact={row.onEditContact}
              />
            ))}
          </FactList>
        )}
        <ArchivedFacts
          count={inactiveContacts.length}
          pending={inactiveContacts.some((contact) => isPendingRow(contact.id))}
        >
          {inactiveContacts.map((contact) => (
            <ArchivedFact
              key={contact.id}
              label="Ansprechpartner wiederherstellen"
              pending={isPendingRow(contact.id)}
              restore={() => onRestoreContact(contact)}
            >
              {[contact.name, contact.role].filter(Boolean).join(' · ')}
            </ArchivedFact>
          ))}
        </ArchivedFacts>
      </StaleRegion>
      {/* Beside the inert rows, so a refusal is announced there too. */}
      <ErrorText>{error}</ErrorText>
    </RecordBody>
  );
}
