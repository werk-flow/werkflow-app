'use client';

import { ArchiveRestore, Mail, Phone, Plus } from 'lucide-react';

import { FactLine } from '@/components/shared/fact-line';
import { Section } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { InlinePending } from '@/components/ui/inline-pending';
import type { ClientContact, ClientSite } from '@/lib/clients/types';
import { SITE_CONTACT_ROLE_LABELS } from '@/lib/clients/site-roles';

import { ContactLink, type ContactRequestHandler } from './contact-link';
import { DoNotContactNotice } from './do-not-contact-notice';
import { ArchivedFacts, FactName, FactWords } from './fact-parts';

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
  // Each press checks the contact's preference first.
  const link = { contactId: contact.id, contactName: contact.name, onRequestContact };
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
          <ContactLink {...link} channel="phone" value={contact.phone} />
        </FactLine>
      )}
      {contact.email && (
        <FactLine icon={Mail} name="E-Mail">
          <ContactLink {...link} channel="email" value={contact.email} />
        </FactLine>
      )}
      {contact.notes && <FactWords words={[contact.notes]} />}
    </li>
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
    <>
      {doNotContact && <DoNotContactNotice instruction={doNotContact} className="mb-3" />}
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
        <ArchivedFacts
          count={inactiveContacts.length}
          pending={inactiveContacts.some((contact) => isPendingRow(contact.id))}
        >
          {inactiveContacts.map((contact) => (
            <li key={contact.id} className="flex items-center gap-1.5">
              <span className="min-w-0 wrap-anywhere">
                {[contact.name, contact.role].filter(Boolean).join(' · ')}
              </span>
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
      </StaleRegion>
      {/* Beside the inert rows, so a refusal is announced there too. */}
      <ErrorText>{error}</ErrorText>
    </>
  );
}
