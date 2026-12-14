import type { SaveClientContactInput, SaveClientSiteInput } from './actions';
import type { OptimisticList } from '@/hooks/use-optimistic-list';
import { compareByName } from '@/lib/format/name-order';
import type { ClientContact, ClientSite } from './types';

const textOrNull = (value: string | undefined): string | null => value?.trim() || null;

function newRecordFields(
  clientId: string,
): Pick<ClientContact, 'organizationId' | 'clientId' | 'isActive' | 'createdBy' | 'createdAt' | 'updatedAt'> {
  const now = new Date().toISOString();
  // The organization and author are the server's facts; the echo shows neither.
  return { organizationId: '', clientId, isActive: true, createdBy: null, createdAt: now, updatedAt: now };
}

/** The contact a saved dialog shows until the server confirms it. */
export function buildContactEcho(
  base: ClientContact | { id: string; clientId: string },
  draft: SaveClientContactInput,
): ClientContact {
  return {
    ...('name' in base ? base : { ...newRecordFields(base.clientId), id: base.id }),
    name: draft.name.trim(),
    role: textOrNull(draft.role),
    email: textOrNull(draft.email),
    phone: textOrNull(draft.phone),
    notes: textOrNull(draft.notes),
    siteId: draft.siteId ?? null,
    siteRole: draft.siteRole ?? null,
    isPrimary: draft.isPrimary ?? false,
  };
}

/** The work site a saved dialog shows until the server confirms it. */
export function buildSiteEcho(
  base: ClientSite | { id: string; clientId: string },
  draft: SaveClientSiteInput,
): ClientSite {
  return {
    ...('name' in base ? base : { ...newRecordFields(base.clientId), id: base.id }),
    name: draft.name.trim(),
    street: textOrNull(draft.street),
    postalCode: textOrNull(draft.postalCode),
    city: textOrNull(draft.city),
    sourceNumber: textOrNull(draft.sourceNumber),
    accessNotes: textOrNull(draft.accessNotes),
    notes: textOrNull(draft.notes),
    primaryContactId: draft.primaryContactId ?? null,
    isPrimary: draft.isPrimary ?? false,
  };
}

/** The reader's order of a customer's contacts and sites: primary first, then by name. */
export function compareRelations(
  left: { isPrimary: boolean; name: string },
  right: { isPrimary: boolean; name: string },
): number {
  return Number(right.isPrimary) - Number(left.isPrimary) || compareByName(left, right);
}

/**
 * Shows a saved contact or site at once. A primary one takes the mark from its
 * holder in the same list, as the server does, so both rows sort by their new
 * mark from the first frame. Returns the ids of the holders that lost the mark,
 * which the save reverts or settles with its own row.
 */
export function echoRelationSave<Item extends { id: string; isPrimary: boolean }>(
  list: Pick<OptimisticList<Item>, 'insert' | 'update'>,
  rows: readonly Item[],
  echo: Item,
  stored: boolean,
): string[] {
  const demoted = echo.isPrimary ? rows.filter((row) => row.isPrimary && row.id !== echo.id) : [];
  for (const row of demoted) list.update(row.id, { ...row, isPrimary: false });
  if (stored) list.update(echo.id, echo);
  else list.insert(echo.id, echo);
  return demoted.map((row) => row.id);
}
