'use client';

import { ArchiveRestore, Hash, KeyRound, MapPin, Plus, UserRound, UsersRound, Wrench } from 'lucide-react';

import { RegionLoadError } from '@/components/shared/region-load-error';
import { FactLine } from '@/components/shared/fact-line';
import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { InlinePending } from '@/components/ui/inline-pending';
import { TextLink } from '@/components/ui/text-link';
import {
  SITE_CONTACT_ROLE_LABELS,
  SITE_ROLE_KINDS,
  SITE_ROLE_LABELS,
  berlinToday,
  describeSiteRolePeriod,
  siteRoleState,
  type ClientSiteRole,
} from '@/lib/clients/site-roles';
import { formatSiteAddress, type ClientContact, type ClientSite } from '@/lib/clients/types';
import { EQUIPMENT_STATE_LABELS, type EquipmentListItem } from '@/lib/installed-equipment/types';
import { cn, formatGermanDate } from '@/lib/utils';

import { ContactLink, type ContactRequestHandler } from './contact-link';
import { ArchivedFacts, FactName, FactWords } from './fact-parts';

interface ClientSiteRowProps {
  clientId: string;
  site: ClientSite;
  primaryContactName: string | null;
  /** The active contacts linked to this Objekt as Mieter or Zugangskontakt. */
  siteContacts: ClientContact[];
  /** Every role on this Objekt; null when the roles could not be read. */
  siteRoles: ClientSiteRole[] | null;
  /** The active equipment of this site. */
  equipment: EquipmentListItem[];
  isPendingRow: (id: string) => boolean;
  onOpenRoles: (site: ClientSite) => void;
  onEditSite: (site: ClientSite) => void;
  onRequestContact: ContactRequestHandler;
  isCheckingContact: (contactId: string) => boolean;
}

/** The holder of each kind of role now, else the one that comes next. */
function currentSiteRoles(siteRoles: ClientSiteRole[], today: string): ClientSiteRole[] {
  return SITE_ROLE_KINDS.flatMap((kind) => {
    const ofKind = siteRoles.filter((role) => role.role === kind);
    const now = ofKind.filter((role) => siteRoleState(role, today) === 'current');
    if (now.length > 0) return now;
    // Roles of a kind never overlap, so the earliest coming one starts next.
    const next = ofKind
      .filter((role) => siteRoleState(role, today) === 'upcoming')
      .sort((a, b) => (a.startsOn ?? '').localeCompare(b.startsOn ?? ''))[0];
    return next ? [next] : [];
  });
}

/** Owner, Hausverwaltung and Rechnungsempfänger of an Objekt; a coming holder shows its first day. */
function ClientSiteRoleSummary({
  clientId,
  site,
  siteRoles,
  onOpenRoles,
}: Pick<ClientSiteRowProps, 'clientId' | 'site' | 'onOpenRoles'> & { siteRoles: ClientSiteRole[] }) {
  const today = berlinToday();
  const roles = currentSiteRoles(siteRoles, today);
  return (
    <div className="text-action text-muted-foreground">
      {roles.length === 0 && <p>Rollen nicht eingetragen</p>}
      {roles.map((role) => (
        <p key={role.id} className="wrap-anywhere">
          {SITE_ROLE_LABELS[role.role]}:{' '}
          {role.holderClientId === clientId ? (
            <span className="text-foreground">{role.holderName}</span>
          ) : (
            <TextLink href={`/kunden/${role.holderClientId}`}>{role.holderName}</TextLink>
          )}
          {siteRoleState(role, today) === 'upcoming' &&
            ` ${describeSiteRolePeriod(role, today, formatGermanDate)}`}
        </p>
      ))}
      <Button variant="ghost" size="sm" className="-ml-3 text-foreground" onClick={() => onOpenRoles(site)}>
        <UsersRound aria-hidden />
        Rollen verwalten
      </Button>
    </div>
  );
}

/** A Mieter or Zugangskontakt with the number to call before the visit. */
function ClientSiteContact({
  contact,
  onRequestContact,
  isCheckingContact,
}: { contact: ClientContact } & Pick<ClientSiteRowProps, 'onRequestContact' | 'isCheckingContact'>) {
  return (
    <FactLine icon={UserRound} {...(!contact.siteRole && { name: 'Ansprechpartner' })}>
      {contact.siteRole ? `${SITE_CONTACT_ROLE_LABELS[contact.siteRole]}: ` : ''}
      {contact.name}
      {contact.phone && (
        <span className="flex items-center gap-1.5">
          <ContactLink
            contactId={contact.id}
            contactName={contact.name}
            channel="phone"
            value={contact.phone}
            onRequestContact={onRequestContact}
          />
          <InlinePending active={isCheckingContact(contact.id)} label="Kontaktvorgaben werden geprüft" />
        </span>
      )}
    </FactLine>
  );
}

function ClientSiteRow({
  clientId,
  site,
  primaryContactName,
  siteContacts,
  siteRoles,
  equipment,
  isPendingRow,
  onOpenRoles,
  onEditSite,
  onRequestContact,
  isCheckingContact,
}: ClientSiteRowProps) {
  const address = formatSiteAddress(site);
  return (
    <li className="grid gap-1">
      <FactName
        name={site.name}
        pending={isPendingRow(site.id)}
        editLabel="Einsatzort bearbeiten"
        onEdit={() => onEditSite(site)}
      />
      {site.isPrimary && <FactWords words={['Hauptstandort']} />}
      {address && (
        <FactLine icon={MapPin} name="Adresse">
          {address}
        </FactLine>
      )}
      {site.accessNotes && (
        <FactLine icon={KeyRound} name="Zugang">
          {site.accessNotes}
        </FactLine>
      )}
      {primaryContactName && (
        <FactLine icon={UserRound} name="Ansprechpartner">
          {primaryContactName}
        </FactLine>
      )}
      {siteContacts.map((contact) => (
        <ClientSiteContact
          key={contact.id}
          contact={contact}
          onRequestContact={onRequestContact}
          isCheckingContact={isCheckingContact}
        />
      ))}
      {site.sourceNumber && <FactLine icon={Hash}>Objektnr. {site.sourceNumber}</FactLine>}
      {equipment.map((item) => (
        <FactLine key={item.id} icon={Wrench} name="Anlage">
          <TextLink href={`/service/anlagen/${encodeURIComponent(item.equipmentNumber)}`}>
            {item.name}
          </TextLink>
          <span className="text-muted-foreground"> · {EQUIPMENT_STATE_LABELS[item.state]}</span>
        </FactLine>
      ))}
      {site.notes && <FactWords words={[site.notes]} />}
      {siteRoles && (
        <ClientSiteRoleSummary
          clientId={clientId}
          site={site}
          siteRoles={siteRoles}
          onOpenRoles={onOpenRoles}
        />
      )}
    </li>
  );
}

interface ClientSitesSectionProps
  extends Pick<
    ClientSiteRowProps,
    'clientId' | 'isPendingRow' | 'onOpenRoles' | 'onEditSite' | 'onRequestContact' | 'isCheckingContact'
  > {
  clientAddress: string | null;
  /** The roles on the customer's Einsatzorte; null when they could not be read (the page shows that failure). */
  roles: ClientSiteRole[] | null;
  contacts: ClientContact[];
  activeSites: ClientSite[];
  inactiveSites: ClientSite[];
  equipment: EquipmentListItem[];
  equipmentLoadFailed: boolean;
  /** The rows are the last ones read. The contacts name the failure and offer the retry for both. */
  stale: boolean;
  /** Why the last archive or restore did not happen. */
  error: string | null;
  onAddSite: () => void;
  onAdoptAddress: () => void;
  onRestoreSite: (site: ClientSite) => void;
}

export function ClientSitesSection({ onAddSite, ...props }: ClientSitesSectionProps) {
  return (
    <Section
      title="Einsatzorte"
      density="fact"
      action={{
        label: 'Hinzufügen',
        name: 'Einsatzort hinzufügen',
        icon: Plus,
        onClick: onAddSite,
        disabled: props.stale,
      }}
      state={{ kind: 'ready', content: renderSites(props) }}
    />
  );
}

function renderSites({
  clientAddress,
  contacts,
  roles,
  activeSites,
  inactiveSites,
  equipment,
  equipmentLoadFailed,
  stale,
  error,
  isPendingRow,
  onAdoptAddress,
  onRestoreSite,
  ...row
}: Omit<ClientSitesSectionProps, 'onAddSite'>) {
  const contactNameById = new Map(contacts.map((contact) => [contact.id, contact.name]));
  return (
    <>
      {equipmentLoadFailed && (
        <RegionLoadError title="Anlagen und Geräte konnten nicht geladen werden" className="mb-3" />
      )}
      <div inert={stale || undefined} className={cn(stale && 'opacity-60')}>
        {activeSites.length === 0 ? (
          <NoSites canAdoptAddress={Boolean(clientAddress)} onAdoptAddress={onAdoptAddress} />
        ) : (
          <ul className="grid gap-4">
            {activeSites.map((site) => (
              <ClientSiteRow
                key={site.id}
                site={site}
                primaryContactName={contactNameById.get(site.primaryContactId ?? '') ?? null}
                siteContacts={contacts.filter((contact) => contact.isActive && contact.siteId === site.id)}
                siteRoles={roles?.filter((role) => role.siteId === site.id) ?? null}
                equipment={equipment.filter((item) => item.siteId === site.id && !item.archivedAt)}
                isPendingRow={isPendingRow}
                {...row}
              />
            ))}
          </ul>
        )}
        <ArchivedFacts
          count={inactiveSites.length}
          pending={inactiveSites.some((site) => isPendingRow(site.id))}
        >
          {inactiveSites.map((site) => (
            <li key={site.id} className="flex items-center gap-1.5">
              <span className="min-w-0 wrap-anywhere">
                {[site.name, formatSiteAddress(site)].filter(Boolean).join(' · ')}
              </span>
              <InlinePending active={isPendingRow(site.id)} />
              <Button
                variant="ghost"
                size="icon"
                label="Einsatzort wiederherstellen"
                className="ml-auto text-muted-foreground"
                disabled={isPendingRow(site.id)}
                onClick={() => onRestoreSite(site)}
              >
                <ArchiveRestore className="size-3.5" />
              </Button>
            </li>
          ))}
        </ArchivedFacts>
      </div>
      <ErrorText>{error}</ErrorText>
    </>
  );
}

function NoSites({
  canAdoptAddress,
  onAdoptAddress,
}: {
  canAdoptAddress: boolean;
  onAdoptAddress: () => void;
}) {
  return (
    <div className="space-y-2">
      <EmptyState
        size="compact"
        title="Noch keine Einsatzorte hinterlegt."
        reason="Ohne Einsatzort fehlt Aufträgen dieses Kunden die Adresse für die Monteure."
        nextStep="Lege einen über „Hinzufügen“ an."
      />
      {canAdoptAddress && (
        <Button variant="outline" size="sm" onClick={onAdoptAddress}>
          Adresse als Einsatzort übernehmen
        </Button>
      )}
    </div>
  );
}
