'use client';

import { Checkbox } from '@/components/ui/checkbox';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-layout';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  SITE_CONTACT_ROLES,
  SITE_CONTACT_ROLE_LABELS,
  siteContactRoleSchema,
} from '@/lib/clients/site-roles';
import { formatSiteAddress, type ClientSite } from '@/lib/clients/types';

import { clientRelationErrorMessage, type ContactDialogState } from './client-relation-drafts';
import { ContactRoleField } from './contact-role-field';
import { PHONE_KIND } from '@/lib/ui/forgiving-input';

const SITE_NOT_FOUND = clientRelationErrorMessage('site_not_found');

interface ClientContactDialogProps {
  /** The customer's stored Einsatzorte; a contact can be linked to an active one. */
  sites: ClientSite[];
  /** Null while the dialog is closed; the parent keeps the draft. */
  contactDialog: ContactDialogState | null;
  onContactDialogChange: (next: ContactDialogState | null) => void;
  onSave: () => void;
  /** Archives the opened stored contact; null while there is none to archive. */
  onArchive: (() => void) | null;
}

/** Phone, e-mail, notes and the primary flag of the open contact draft. */
function ClientContactDetailFields({
  contactDialog,
  onContactDialogChange,
}: {
  contactDialog: ContactDialogState;
  onContactDialogChange: (next: ContactDialogState | null) => void;
}) {
  return (
    <>
      <FormPair>
        <Field density="form" label="Telefon" htmlFor="contact-phone">
          <Input
            kind={PHONE_KIND}
            value={contactDialog.draft.phone ?? ''}
            onChange={(e) =>
              onContactDialogChange({
                ...contactDialog,
                draft: {
                  ...contactDialog.draft,
                  phone: e.target.value,
                },
              })
            }
          />
        </Field>
        <Field density="form" label="E-Mail" htmlFor="contact-email" error={contactDialog.emailError}>
          <Input
            type="text"
            inputMode="email"
            value={contactDialog.draft.email ?? ''}
            onChange={(e) =>
              onContactDialogChange({
                ...contactDialog,
                draft: {
                  ...contactDialog.draft,
                  email: e.target.value,
                },
                emailError: null,
              })
            }
          />
        </Field>
      </FormPair>
      <Field density="form" label="Notizen" htmlFor="contact-notes">
        <Textarea
          value={contactDialog.draft.notes ?? ''}
          onChange={(e) =>
            onContactDialogChange({
              ...contactDialog,
              draft: { ...contactDialog.draft, notes: e.target.value },
            })
          }
        />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          checked={contactDialog.draft.isPrimary ?? false}
          onCheckedChange={(checked) =>
            onContactDialogChange({
              ...contactDialog,
              draft: {
                ...contactDialog.draft,
                isPrimary: checked === true,
              },
            })
          }
        />
        Als Hauptkontakt festlegen
      </label>
    </>
  );
}

/** The Einsatzort a Mieter or Zugangskontakt belongs to, and that role. */
function ClientContactSiteFields({
  sites,
  contactDialog,
  onContactDialogChange,
}: {
  sites: ClientSite[];
  contactDialog: ContactDialogState;
  onContactDialogChange: (next: ContactDialogState | null) => void;
}) {
  const { draft } = contactDialog;
  // An archived Objekt takes no new contact, but the one the contact already
  // has stays shown by name.
  const options = sites.filter((site) => site.isActive || site.id === draft.siteId);
  const role = (
    <ContactRoleField
      role={draft.role ?? ''}
      onRoleChange={(role) => onContactDialogChange({ ...contactDialog, draft: { ...draft, role } })}
    />
  );
  // Hidden while empty: the customer has no site to choose.
  if (options.length === 0 && !draft.siteId) return role;
  return (
    <>
      <Field
        density="form"
        label="Einsatzort"
        htmlFor="contact-site"
        description="Für Mieter und Zugangskontakte."
      >
        <SearchableSelect
          options={options.map((site) => ({
            value: site.id,
            label: site.isActive ? site.name : `${site.name} (archiviert)`,
            description: formatSiteAddress(site) || undefined,
          }))}
          value={draft.siteId ?? ''}
          onChange={(value) =>
            onContactDialogChange({
              ...contactDialog,
              error:
                contactDialog.error === SITE_NOT_FOUND && value !== draft.siteId ? null : contactDialog.error,
              draft: {
                ...draft,
                siteId: value || null,
                siteRole: value ? (draft.siteRole ?? 'mieter') : null,
              },
            })
          }
          placeholder="Keiner"
          searchPlaceholder="Einsatzort suchen…"
          emptyMessage="Kein Einsatzort gefunden"
          allowNone
          noneLabel="Keiner"
        />
      </Field>
      {draft.siteId ? (
        <FormPair>
          {role}
          <SiteRoleField contactDialog={contactDialog} onContactDialogChange={onContactDialogChange} />
        </FormPair>
      ) : (
        role
      )}
    </>
  );
}

function SiteRoleField({
  contactDialog,
  onContactDialogChange,
}: {
  contactDialog: ContactDialogState;
  onContactDialogChange: ClientContactDialogProps['onContactDialogChange'];
}) {
  const { draft } = contactDialog;
  return (
    <Field density="form" label="Rolle am Einsatzort" htmlFor="contact-site-role">
      <Select
        value={draft.siteRole ?? 'mieter'}
        onValueChange={(value) => {
          const siteRole = siteContactRoleSchema.safeParse(value);
          if (siteRole.success)
            onContactDialogChange({ ...contactDialog, draft: { ...draft, siteRole: siteRole.data } });
        }}
      >
        <SelectTrigger id="contact-site-role">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SITE_CONTACT_ROLES.map((role) => (
            <SelectItem key={role} value={role}>
              {SITE_CONTACT_ROLE_LABELS[role]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

export function ClientContactDialog({
  sites,
  contactDialog,
  onContactDialogChange,
  onSave,
  onArchive,
}: ClientContactDialogProps) {
  if (!contactDialog) return null;
  const fields = (
    <>
      <Field density="form" label="Name" htmlFor="contact-name" required error={contactDialog.nameError}>
        <Input
          value={contactDialog.draft.name}
          onChange={(e) =>
            onContactDialogChange({
              ...contactDialog,
              draft: { ...contactDialog.draft, name: e.target.value },
              error: contactDialog.error === SITE_NOT_FOUND ? SITE_NOT_FOUND : null,
              nameError: null,
            })
          }
          placeholder="z. B. Sabine Krause"
        />
      </Field>
      <ClientContactSiteFields
        sites={sites}
        contactDialog={contactDialog}
        onContactDialogChange={onContactDialogChange}
      />
      <ClientContactDetailFields
        contactDialog={contactDialog}
        onContactDialogChange={onContactDialogChange}
      />
    </>
  );
  return (
    <DialogLayout
      open
      onOpenChange={(open) => {
        if (!open) onContactDialogChange(null);
      }}
      title={contactDialog?.contactId ? 'Ansprechpartner bearbeiten' : 'Ansprechpartner hinzufügen'}
      description="Ansprechpartner gehören zu diesem Kunden und können Aufträgen zugeordnet werden."
      size="form"
      state={{
        kind: 'form',
        ...(onArchive && { secondaryAction: { label: 'Archivieren', onClick: onArchive } }),
        form: {
          kind: 'ready',
          onSubmit: onSave,
          submit: { label: 'Speichern', pending: false },
          error: contactDialog.error,
          sections: [{ fields }],
        },
      }}
    />
  );
}
