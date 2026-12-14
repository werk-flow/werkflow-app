import { describeFailure } from '@werkflow/copy/action-messages';
import type { SaveClientContactInput, SaveClientSiteInput } from '@/lib/clients/actions';

const ERROR_MESSAGES: Record<string, string> = {
  name_required: 'Bitte gib einen Namen ein.',
  client_not_found: 'Der Kunde wurde nicht gefunden.',
  contact_not_found: 'Der Ansprechpartner wurde nicht gefunden.',
  site_not_found: 'Der Einsatzort wurde nicht gefunden.',
  no_changes: 'Keine Änderungen zum Speichern.',
  source_number_taken: 'Diese Objektnummer hat schon ein anderer Einsatzort.',
};

export function clientRelationErrorMessage(error: string): string {
  return describeFailure(error, ERROR_MESSAGES, 'Speichern fehlgeschlagen. Bitte versuche es erneut.');
}

const PROVISIONAL_ID_PREFIX = 'pending-';

/** The id of a contact or site shown before the server stored it. */
export function provisionalRelationId(): string {
  return `${PROVISIONAL_ID_PREFIX}${crypto.randomUUID()}`;
}

/** A row the server has not stored yet: nothing may point at it. */
export function isProvisionalRelationId(id: string): boolean {
  return id.startsWith(PROVISIONAL_ID_PREFIX);
}

type ContactDraft = SaveClientContactInput;
type SiteDraft = SaveClientSiteInput;

/** The open contact dialog; `contactId` is null while a new contact is entered. */
export type ContactDialogState = {
  contactId: string | null;
  draft: ContactDraft;
  error: string | null;
  nameError?: string | null;
  emailError?: string | null;
};

/** The open site dialog; `siteId` is null while a new site is entered. */
export type SiteDialogState = {
  siteId: string | null;
  draft: SiteDraft;
  error: string | null;
  nameError?: string | null;
};

export const getRelationId = (relation: { id: string }): string => relation.id;

/** The list's rows in its order, split into the active and the inactive ones. */
export function splitByActive<Item extends { isActive: boolean }>(
  rows: ReadonlyArray<{ item: Item }>,
): { active: Item[]; inactive: Item[] } {
  const items = rows.map((row) => row.item);
  return { active: items.filter((item) => item.isActive), inactive: items.filter((item) => !item.isActive) };
}

export const EMPTY_CONTACT: ContactDraft = {
  name: '',
  role: '',
  email: '',
  phone: '',
  notes: '',
  siteId: null,
  siteRole: null,
  isPrimary: false,
};

export const EMPTY_SITE: SiteDraft = {
  name: '',
  street: '',
  postalCode: '',
  city: '',
  sourceNumber: '',
  accessNotes: '',
  notes: '',
  primaryContactId: null,
  isPrimary: false,
};
