'use client';

import { useRouter } from 'next/navigation';

import { useBanner } from '@/components/ui/banner';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { createClientContact, updateClientContact } from '@/lib/clients/actions';
import { contactEmailError } from '@/lib/clients/contact-email';
import { previousRelationKey } from '@/lib/clients/relation-attempt';
import { buildContactEcho, demotePrimaryHolders } from '@/lib/clients/relation-echo';
import type { ClientContact } from '@/lib/clients/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

import {
  EMPTY_CONTACT,
  clientRelationErrorMessage,
  getRelationId,
  splitByActive,
  useRelationDialog,
  useRelationRows,
  failedRelationDialog,
  relationEdit,
  type ContactDialogState,
} from './client-relation-drafts';
import { CONTACT_PLACEMENT } from './list-placements';
import { archiveOpenedRelation, toggleRelationActive } from './toggle-relation-active';
import type { RelationRowTasks } from './use-relation-row-tasks';

interface ClientContactsState {
  activeContacts: ClientContact[];
  inactiveContacts: ClientContact[];
  pendingIds: Set<string>;
  contactDialog: ContactDialogState | null;
  setContactDialog: (next: ContactDialogState | null) => void;
  openNewContact: () => void;
  openContactEditor: (contact: ClientContact) => void;
  saveContact: () => void;
  toggleContactActive: (contact: ClientContact) => void;
  /** Closes the editor and archives its contact; null while none is open or it is archived already. */
  archiveContact: (() => void) | null;
}

/** A new contact's dialog; the first active contact starts as the primary one. */
function newContactDialogState(isPrimary: boolean): ContactDialogState {
  return {
    contactId: null,
    opened: null,
    draft: {
      ...EMPTY_CONTACT,
      isPrimary,
    },
    error: null,
  };
}

/** The dialog of a stored contact, its draft filled from the contact. */
function contactEditorDialogState(contact: ClientContact): ContactDialogState {
  return {
    contactId: contact.id,
    opened: contact,
    draft: {
      name: contact.name,
      role: contact.role ?? '',
      email: contact.email ?? '',
      phone: contact.phone ?? '',
      notes: contact.notes ?? '',
      siteId: contact.siteId,
      siteRole: contact.siteRole,
      isPrimary: contact.isPrimary,
    },
    error: null,
  };
}

/** The dialog with its field errors, the first invalid field focused; null when every field is valid. */
function withFieldErrors(dialog: ContactDialogState): ContactDialogState | null {
  const nameError = dialog.draft.name.trim() ? undefined : 'Bitte gib einen Namen ein.';
  const emailError = contactEmailError(dialog.draft.email);
  if (!focusFirstInvalidField({ 'contact-name': nameError, 'contact-email': emailError })) return null;
  return { ...dialog, nameError: nameError ?? null, emailError: emailError ?? null };
}

/** The row a save shows until the server confirms it, and the edit it sends; no edit for a new or unchanged contact. */
function contactSave(
  { opened, draft, attempt }: ContactDialogState,
  clientId: string,
  contacts: ClientContact[],
): { edit: ReturnType<typeof relationEdit<ClientContact>>; echo: ClientContact } {
  const edited = buildContactEcho(
    opened ?? { id: previousRelationKey(draft, attempt) ?? crypto.randomUUID(), clientId },
    draft,
  );
  const edit = opened && relationEdit(opened, edited, ['siteId', 'siteRole'], contacts);
  return { edit, echo: edit?.echo ?? edited };
}

interface ClientContactsInput {
  clientId: string;
  contacts: ClientContact[];
  rowTasks: RelationRowTasks;
  setSectionError: (error: string | null) => void;
}

/** The optimistic contact list of one customer with its dialog and row actions. */
export function useClientContacts({
  clientId,
  contacts,
  rowTasks,
  setSectionError,
}: ClientContactsInput): ClientContactsState {
  const router = useRouter();
  const contactList = useOptimisticList({
    items: contacts,
    getId: getRelationId,
    placement: CONTACT_PLACEMENT,
  });
  const { pendingIds, isListed } = useRelationRows(contactList.items, contacts);
  const waitForContacts = useSettleOnChange(contacts);
  const { showBanner } = useBanner();
  const showSaved = () => showBanner({ variant: 'success', message: 'Ansprechpartner gespeichert.' });
  const [contactDialog, setContactDialog, addFailedDialog] = useRelationDialog<ContactDialogState>();

  const { active: activeContacts, inactive: inactiveContacts } = splitByActive(contactList.items);

  const openNewContact = () => setContactDialog(newContactDialogState(activeContacts.length === 0));
  const openContactEditor = (contact: ClientContact) => setContactDialog(contactEditorDialogState(contact));

  function saveContact(): void {
    if (!contactDialog) return;
    const invalid = withFieldErrors(contactDialog);
    if (invalid) return setContactDialog(invalid);
    const { contactId, opened, draft } = contactDialog;
    const { edit, echo } = contactSave(contactDialog, clientId, contacts);
    if (opened && !edit) return setContactDialog(null);
    if (!opened && isListed(echo.id)) {
      setContactDialog(null);
      showSaved();
      return;
    }
    const demoted = demotePrimaryHolders(contactList, echo);
    // The opened id decides, never the list: a contact missing from it must not become a second one.
    if (contactId) contactList.update(echo.id, echo);
    else contactList.insert(echo.id, echo);
    setContactDialog(null);
    const save = async (): Promise<void> => {
      const result = await (
        contactId && edit
          ? updateClientContact(contactId, edit.input)
          : createClientContact(clientId, draft, echo.id)
      ).catch(() => ({ success: false as const, error: 'unexpected_error' }));

      // A listed create was saved, also when the answer to its retry got lost.
      const isStored = !opened && isListed(echo.id);
      if (!result.success && !isStored) {
        // The dialog returns with the entered values and the reason.
        const reopen = (error: string) =>
          addFailedDialog(failedRelationDialog(contactDialog, echo.id, error));
        contactList.revert([echo.id, ...demoted], clientRelationErrorMessage(result.error), reopen);
        return;
      }
      showSaved();
      for (const id of demoted) contactList.settle(id);
      if (contactId) return rowTasks.settleRow(contactList, echo.id, waitForContacts);
      if (result.success && !isStored) contactList.commit(echo.id, result.contact);
      router.refresh();
    };
    // A created row the list does not carry yet waits for its edit as well.
    void (contactId ? rowTasks.runRowTask(contactId, save) : save());
  }

  function toggleContactActive(contact: ClientContact): void {
    toggleRelationActive(contact, {
      list: contactList,
      rowTasks,
      waitForRows: waitForContacts,
      setSectionError,
      saveIsActive: (contactId, isActive) => updateClientContact(contactId, { isActive }),
    });
  }

  const id = contactDialog?.contactId;
  return {
    activeContacts,
    inactiveContacts,
    pendingIds,
    contactDialog,
    setContactDialog,
    openNewContact,
    openContactEditor,
    saveContact,
    toggleContactActive,
    archiveContact: archiveOpenedRelation(activeContacts, id, setContactDialog, toggleContactActive),
  };
}
