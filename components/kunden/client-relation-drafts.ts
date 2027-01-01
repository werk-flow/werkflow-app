import { useLayoutEffect, useRef, useState } from 'react';
import type { RelationAttempt } from '@/lib/clients/relation-attempt';
import type { OptimisticListItem } from '@/hooks/use-optimistic-list';
import { CHANGED_MEANWHILE, describeFailure } from '@werkflow/copy/action-messages';
import type { SaveClientContactInput, SaveClientSiteInput } from '@/lib/clients/actions';
import type { ClientContact, ClientSite } from '@/lib/clients/types';
import { PHONE_KIND, POSTAL_CODE_KIND } from '@/lib/ui/forgiving-input';

const ERROR_MESSAGES: Record<string, string> = {
  name_required: 'Bitte gib einen Namen ein.',
  client_not_found: 'Der Kunde wurde nicht gefunden.',
  contact_not_found: 'Der Ansprechpartner wurde nicht gefunden.',
  site_not_found: 'Der Einsatzort wurde nicht gefunden.',
  no_changes: 'Keine Änderungen zum Speichern.',
  source_number_taken: 'Diese Objektnummer hat schon ein anderer Einsatzort.',
  contact_changed: CHANGED_MEANWHILE,
  site_changed: CHANGED_MEANWHILE,
};

export function clientRelationErrorMessage(error: string): string {
  return describeFailure(error, ERROR_MESSAGES, 'Speichern fehlgeschlagen. Bitte versuche es erneut.');
}

// A confirmed insert can be edited before the next list read. A row the
// server already sent also stays editable while its create is retried.
export function useRelationRows<Row extends { id: string }>(items: OptimisticListItem<Row>[], stored: Row[]) {
  const listed = new Set(stored.map(getRelationId));
  // The reply must not commit or revert a later edit once a read has
  // replaced the insert with the saved row.
  const latest = useRef(listed);
  useLayoutEffect(() => {
    latest.current = listed;
  });
  const pendingIds = new Set(
    items
      .filter(({ item, tempId, isOptimistic }) => isOptimistic && (item.id === tempId || listed.has(item.id)))
      .map(({ item }) => item.id),
  );
  return { pendingIds, isListed: (id: string) => latest.current.has(id) };
}

type ContactDraft = SaveClientContactInput;
type SiteDraft = SaveClientSiteInput;

/** The open contact dialog; `contactId` is null while a new contact is entered. */
export type ContactDialogState = {
  contactId: string | null;
  /** The stored contact the dialog first opened with, also after a refused save; null for a new one. */
  opened: ClientContact | null;
  draft: ContactDraft;
  attempt?: RelationAttempt<ContactDraft>;
  error: string | null;
  nameError?: string | null;
  emailError?: string | null;
};

/** The open site dialog; `siteId` is null while a new site is entered. */
export type SiteDialogState = {
  siteId: string | null;
  /** The stored site the dialog first opened with, also after a refused save; null for a new one. */
  opened: ClientSite | null;
  draft: SiteDraft;
  attempt?: RelationAttempt<SiteDraft>;
  error: string | null;
  nameError?: string | null;
};

/**
 * The open dialog, with the failed saves that wait behind it. A late failure never replaces newer input: its
 * dialog, with its values and retry key, opens once the open one closes.
 */
export function useRelationDialog<Dialog extends ContactDialogState | SiteDialogState>(): [
  dialog: Dialog | null,
  setDialog: (next: Dialog | null) => void,
  addFailedDialog: (failed: Dialog) => void,
] {
  const [dialogs, setDialogs] = useState<readonly Dialog[]>([]);
  return [
    dialogs[0] ?? null,
    (next) => setDialogs(([, ...waiting]) => (next ? [next, ...waiting] : waiting)),
    (failed) => setDialogs((current) => [...current, failed]),
  ];
}

export function failedRelationDialog<Dialog extends ContactDialogState | SiteDialogState>(
  dialog: Dialog,
  key: string,
  error: string,
): Dialog {
  return { ...dialog, error, ...(dialog.opened ? {} : { attempt: { key, draft: dialog.draft } }) };
}

/** A value as its field shows it, null when blank. Leaving a phone or postal code field rewrites its text, which is no edit. */
function fieldText(key: PropertyKey, value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const kind = key === 'phone' ? PHONE_KIND : key === 'postalCode' ? POSTAL_CODE_KIND : null;
  return kind?.normalize(value).value || value.trim() || null;
}

/**
 * The edit of a stored row: `input` is what the save sends, the changed fields and the stored value each
 * had when the dialog opened, which the server compares; `echo` is the row the list shows until then,
 * with what a colleague changed since. The fields in `together` mean nothing without each other, so a
 * change of one sends them all. Null when nothing changed.
 */
export function relationEdit<Row extends ClientContact | ClientSite>(
  opened: Row,
  edited: Row,
  together: ReadonlyArray<keyof Row>,
  rows: readonly Row[],
): { input: Partial<Row> & { expected: Partial<Row> }; echo: Row } | null {
  const isChanged = (key: keyof Row): boolean => fieldText(key, opened[key]) !== fieldText(key, edited[key]);
  const changes: Partial<Row> = { ...edited };
  const expected: Partial<Row> = { ...opened };
  for (const key in opened) {
    if (together.includes(key) ? together.some(isChanged) : isChanged(key)) continue;
    delete changes[key];
    delete expected[key];
  }
  if (Object.keys(changes).length === 0) return null;
  const stored = rows.find((row) => row.id === opened.id) ?? edited;
  return { input: { ...changes, expected }, echo: { ...stored, ...changes } };
}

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
