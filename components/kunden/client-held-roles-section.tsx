'use client';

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
    <li className="grid gap-0.5">
      <p className="flex flex-wrap gap-x-2">
        <TextLink href={`/kunden/${role.siteClientId}#einsatzorte`}>{role.siteName}</TextLink>
        {role.siteAddress && <span className="text-muted-foreground">{role.siteAddress}</span>}
      </p>
      <p className="flex flex-wrap gap-x-2 text-muted-foreground">
        <span>bei {role.siteClientName}</span>
        <span>{describeSiteRolePeriod(role, today, formatGermanDate)}</span>
        {role.siteSourceNumber && <span>Objektnr. {role.siteSourceNumber}</span>}
      </p>
    </li>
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
    <div className="grid gap-4 text-action">
      {SITE_ROLE_KINDS.map((kind) => {
        const open = held.filter((role) => role.role === kind && siteRoleState(role, today) !== 'ended');
        if (open.length === 0) return null;
        return (
          <div key={kind} className="grid gap-1.5">
            <p className="text-sm font-semibold">{SITE_ROLE_LABELS[kind]}</p>
            <ul className="grid gap-2">
              {open.map((role) => (
                <HeldRoleLine key={role.id} role={role} today={today} />
              ))}
            </ul>
          </div>
        );
      })}
      {ended.length > 0 && (
        <div className="grid gap-1.5">
          <p className="text-sm font-semibold">Früher</p>
          <ul className="grid gap-2">
            {ended.map((role) => (
              <li key={role.id} className="flex flex-wrap gap-x-2 text-muted-foreground">
                <span>{SITE_ROLE_LABELS[role.role]}:</span>
                <TextLink href={`/kunden/${role.siteClientId}#einsatzorte`}>{role.siteName}</TextLink>
                <span>{describeSiteRolePeriod(role, today, formatGermanDate)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
