'use client';

import { useLayoutEffect, useRef } from 'react';

import { Checkbox } from '@/components/ui/checkbox';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-layout';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Textarea } from '@/components/ui/textarea';
import type { ClientContact } from '@/lib/clients/types';

import { clientRelationErrorMessage, type SiteDialogState } from './client-relation-drafts';
import { POSTAL_CODE_KIND } from '@/lib/ui/forgiving-input';

interface ClientSiteDialogProps {
  /** Null while the dialog is closed; the parent keeps the draft. */
  siteDialog: SiteDialogState | null;
  contacts: ClientContact[];
  onSiteDialogChange: (next: SiteDialogState | null) => void;
  onSave: () => void;
  /** Archives the opened stored site; null while there is none to archive. */
  onArchive: (() => void) | null;
}

const NUMBER_TAKEN = clientRelationErrorMessage('source_number_taken');

function focusRejectedSiteNumber(input: HTMLInputElement | null) {
  if (!input) return;
  // Let the dialog remember its opener before moving focus to the refusal.
  const frame = requestAnimationFrame(() => input.focus());
  return () => cancelAnimationFrame(frame);
}

interface ClientSiteFieldsProps {
  siteDialog: SiteDialogState;
  onSiteDialogChange: (next: SiteDialogState | null) => void;
}

function ClientSiteAddressFields({ siteDialog, onSiteDialogChange }: ClientSiteFieldsProps) {
  const numberConflict = siteDialog.error === NUMBER_TAKEN;
  return (
    <>
      <Field density="form" label="Straße und Hausnummer" htmlFor="site-street">
        <Input
          value={siteDialog.draft.street ?? ''}
          onChange={(e) =>
            onSiteDialogChange({
              ...siteDialog,
              draft: { ...siteDialog.draft, street: e.target.value },
            })
          }
        />
      </Field>
      <FormPair>
        <Field density="form" label="PLZ" htmlFor="site-postal-code">
          <Input
            kind={POSTAL_CODE_KIND}
            value={siteDialog.draft.postalCode ?? ''}
            onChange={(e) =>
              onSiteDialogChange({
                ...siteDialog,
                draft: {
                  ...siteDialog.draft,
                  postalCode: e.target.value,
                },
              })
            }
          />
        </Field>
        <Field density="form" label="Ort" htmlFor="site-city">
          <Input
            value={siteDialog.draft.city ?? ''}
            onChange={(e) =>
              onSiteDialogChange({
                ...siteDialog,
                draft: { ...siteDialog.draft, city: e.target.value },
              })
            }
          />
        </Field>
      </FormPair>
      <Field
        density="form"
        label="Objektnummer im Altsystem"
        htmlFor="site-source-number"
        error={numberConflict && NUMBER_TAKEN}
        description="Die Nummer, unter der das bisherige Programm den Einsatzort führt."
      >
        <Input
          ref={numberConflict ? focusRejectedSiteNumber : undefined}
          value={siteDialog.draft.sourceNumber ?? ''}
          onChange={(e) =>
            onSiteDialogChange({
              ...siteDialog,
              error: numberConflict ? null : siteDialog.error,
              draft: { ...siteDialog.draft, sourceNumber: e.target.value },
            })
          }
        />
      </Field>
    </>
  );
}

function ClientSiteContactField({
  siteDialog,
  contacts,
  onSiteDialogChange,
}: ClientSiteFieldsProps & { contacts: ClientContact[] }) {
  return (
    <Field density="form" label="Ansprechpartner vor Ort" htmlFor="site-primary-contact">
      <SearchableSelect
        options={contacts
          // Archived contacts stay visible only while they are the
          // current selection, so editing never silently drops them.
          .filter((contact) => contact.isActive || contact.id === siteDialog.draft.primaryContactId)
          .map((contact) => ({
            value: contact.id,
            label: `${contact.name}${contact.role ? ` (${contact.role})` : ''}${!contact.isActive ? ' · archiviert' : ''}`,
          }))}
        value={siteDialog.draft.primaryContactId ?? ''}
        onChange={(value) =>
          onSiteDialogChange({
            ...siteDialog,
            draft: {
              ...siteDialog.draft,
              primaryContactId: value || null,
            },
          })
        }
        placeholder="Nicht festgelegt"
        searchPlaceholder="Ansprechpartner suchen…"
        emptyMessage="Kein Ansprechpartner gefunden"
        allowNone
        noneLabel="Nicht festgelegt"
      />
    </Field>
  );
}

/** Notes and the primary flag of the open site draft. */
function ClientSiteNotesFields({ siteDialog, onSiteDialogChange }: ClientSiteFieldsProps) {
  return (
    <>
      <Field density="form" label="Notizen" htmlFor="site-notes">
        <Textarea
          value={siteDialog.draft.notes ?? ''}
          onChange={(e) =>
            onSiteDialogChange({
              ...siteDialog,
              draft: { ...siteDialog.draft, notes: e.target.value },
            })
          }
        />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          checked={siteDialog.draft.isPrimary ?? false}
          onCheckedChange={(checked) =>
            onSiteDialogChange({
              ...siteDialog,
              draft: {
                ...siteDialog.draft,
                isPrimary: checked === true,
              },
            })
          }
        />
        Als Hauptstandort festlegen
      </label>
    </>
  );
}

export function ClientSiteDialog({
  siteDialog,
  contacts,
  onSiteDialogChange,
  onSave,
  onArchive,
}: ClientSiteDialogProps) {
  // The optimistic save closes the dialog and disables the edit button. On
  // refusal it becomes available again before the reopened dialog takes focus.
  const opener = useRef<{ id: string; control: HTMLElement } | null>(null);
  const siteId = siteDialog?.siteId;
  useLayoutEffect(() => {
    if (!siteId) return;
    const control = document.activeElement;
    if (control instanceof HTMLElement && control !== document.body) opener.current = { id: siteId, control };
    else if (opener.current?.id === siteId) opener.current.control.focus({ preventScroll: true });
  }, [siteId]);
  if (!siteDialog) return null;
  const fields = (
    <>
      <Field density="form" label="Bezeichnung" htmlFor="site-name" required error={siteDialog.nameError}>
        <Input
          value={siteDialog.draft.name}
          onChange={(e) =>
            onSiteDialogChange({
              ...siteDialog,
              draft: { ...siteDialog.draft, name: e.target.value },
              error: siteDialog.error === NUMBER_TAKEN ? NUMBER_TAKEN : null,
              nameError: null,
            })
          }
          placeholder="z. B. Hauptgebäude, Wohnung 3. OG"
        />
      </Field>
      <ClientSiteAddressFields siteDialog={siteDialog} onSiteDialogChange={onSiteDialogChange} />
      <Field density="form" label="Zugang & Schlüssel" htmlFor="site-access-notes">
        <Textarea
          value={siteDialog.draft.accessNotes ?? ''}
          onChange={(e) =>
            onSiteDialogChange({
              ...siteDialog,
              draft: {
                ...siteDialog.draft,
                accessNotes: e.target.value,
              },
            })
          }
          placeholder="z. B. Schlüssel bei Hausmeister, Parken im Hof"
        />
      </Field>
      <ClientSiteContactField
        siteDialog={siteDialog}
        contacts={contacts}
        onSiteDialogChange={onSiteDialogChange}
      />
      <ClientSiteNotesFields siteDialog={siteDialog} onSiteDialogChange={onSiteDialogChange} />
    </>
  );
  return (
    <DialogLayout
      open
      onOpenChange={(open) => {
        if (!open) onSiteDialogChange(null);
      }}
      title={siteDialog?.siteId ? 'Einsatzort bearbeiten' : 'Einsatzort hinzufügen'}
      description="Ein Einsatzort ist ein dauerhafter Arbeitsort dieses Kunden, z. B. ein Gebäude oder eine Wohnung."
      size="form"
      state={{
        kind: 'form',
        ...(onArchive && { secondaryAction: { label: 'Archivieren', onClick: onArchive } }),
        form: {
          kind: 'ready',
          onSubmit: onSave,
          submit: { label: 'Speichern', pending: false },
          error: siteDialog.error === NUMBER_TAKEN ? null : siteDialog.error,
          sections: [{ fields }],
        },
      }}
    />
  );
}
