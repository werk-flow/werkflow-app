'use client';

import { RecordBody } from '@/components/shared/record-rows';
import { FactGroup, SiteReference } from './fact-parts';
import { Section } from '@/components/shared/section';
import { TextLink } from '@/components/ui/text-link';
import {
  SITE_ROLE_KINDS,
  SITE_ROLE_LABELS,
  berlinToday,
  describeSiteRolePeriod,
  siteRoleState,
  type ClientSiteRole,
} from '@/lib/clients/site-roles';
import { formatGermanDate } from '@/lib/utils';

function HeldRoleLine({ role, today }: { role: ClientSiteRole; today: string }) {
  return (
    <SiteReference
      name={
        <>
          <TextLink href={`/kunden/${role.siteClientId}#einsatzorte`}>{role.siteName}</TextLink>
          {role.siteAddress && <span className="text-muted-foreground">{role.siteAddress}</span>}
        </>
      }
    >
      <span>bei {role.siteClientName}</span>
      <span>{describeSiteRolePeriod(role, today, formatGermanDate)}</span>
      {role.siteSourceNumber && <span>Objektnr. {role.siteSourceNumber}</span>}
    </SiteReference>
  );
}

/** The roles the customer holds at other customers' Einsatzorte: a Hausverwaltung's buildings, an owner's flats. */
export function heldSiteRoles(clientId: string, roles: readonly ClientSiteRole[]): ClientSiteRole[] {
  return roles.filter((role) => role.holderClientId === clientId && role.siteClientId !== clientId);
}

/** What the customer owns, manages or pays for elsewhere, by role. Ended roles follow under „Früher“. */
export function ClientHeldRolesSection({ held }: { held: ClientSiteRole[] }) {
  return (
    <Section
      title="Rollen an Einsatzorten"
      density="fact"
      state={{ kind: 'ready', content: renderHeldRoles(held) }}
    />
  );
}

function renderHeldRoles(held: ClientSiteRole[]) {
  const today = berlinToday();
  const ended = held.filter((role) => siteRoleState(role, today) === 'ended');
  return (
    <div className="text-action">
      <RecordBody>
        {SITE_ROLE_KINDS.map((kind) => {
          const open = held.filter((role) => role.role === kind && siteRoleState(role, today) !== 'ended');
          if (open.length === 0) return null;
          return (
            <FactGroup key={kind} title={SITE_ROLE_LABELS[kind]}>
              {open.map((role) => (
                <HeldRoleLine key={role.id} role={role} today={today} />
              ))}
            </FactGroup>
          );
        })}
        {ended.length > 0 && (
          <FactGroup title="Früher">
            {ended.map((role) => (
              <SiteReference key={role.id}>
                <span>{SITE_ROLE_LABELS[role.role]}:</span>
                <TextLink href={`/kunden/${role.siteClientId}#einsatzorte`}>{role.siteName}</TextLink>
                <span>{describeSiteRolePeriod(role, today, formatGermanDate)}</span>
              </SiteReference>
            ))}
          </FactGroup>
        )}
      </RecordBody>
    </div>
  );
}
