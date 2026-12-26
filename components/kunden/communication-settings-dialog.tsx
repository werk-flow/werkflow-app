'use client';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-body';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Textarea } from '@/components/ui/textarea';
import type { ClientContact } from '@/lib/clients/types';
import type { CommunicationSettingsInput } from '@/lib/customer-relationships/types';
import {
  CHANNEL_LABELS,
  COMMUNICATION_LIMITS,
  isCommunicationChannel,
} from './communication-preference-labels';

interface CommunicationSettingsDialogProps {
  open: boolean;
  contacts: ClientContact[];
  settingsDraft: CommunicationSettingsInput;
  settingsError: string | null;
  isPending: boolean;
  onDraftChange: (draft: CommunicationSettingsInput) => void;
  onOpenChange: (open: boolean) => void;
  onSave: () => void;
}

export function CommunicationSettingsDialog({
  open,
  contacts,
  settingsDraft,
  settingsError,
  isPending,
  onDraftChange,
  onOpenChange,
  onSave,
}: CommunicationSettingsDialogProps) {
  const field = { settingsDraft, onDraftChange };
  const fields = (
    <>
      <FormPair>
        <CommunicationSettingsContactField contacts={contacts} {...field} />
        <CommunicationSettingsChannelField {...field} />
      </FormPair>
      <CommunicationSettingsNoteFields {...field} />
      <Field density="form" label="Quelle der Angaben" htmlFor="settings-source">
        <Input
          value={settingsDraft.sourceNote ?? ''}
          onChange={(event) => onDraftChange({ ...settingsDraft, sourceNote: event.target.value })}
          placeholder="z. B. Kundengespräch am 10.08.2026"
        />
      </Field>
    </>
  );
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title="Allgemeine Kontaktvorgaben"
      description={`Halte praktische Hinweise und ihre Quelle fest. Leere Felder bleiben unkonfiguriert. ${COMMUNICATION_LIMITS}`}
      showDescriptionOnPhone
      size="form"
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: onSave,
          submit: { label: 'Speichern', pending: isPending },
          error: settingsError,
          sections: [{ fields }],
        },
      }}
    />
  );
}

interface CommunicationSettingsFieldProps {
  settingsDraft: CommunicationSettingsInput;
  onDraftChange: (draft: CommunicationSettingsInput) => void;
}

function CommunicationSettingsContactField({
  contacts,
  settingsDraft,
  onDraftChange,
}: CommunicationSettingsFieldProps & { contacts: ClientContact[] }) {
  return (
    <Field density="form" label="Bevorzugter Ansprechpartner" htmlFor="preferred-contact">
      <SearchableSelect
        options={contacts
          // The selected archived contact stays visible so editing
          // never shows a raw id or silently drops the selection.
          .filter((contact) => contact.isActive || contact.id === settingsDraft.preferredContactId)
          .map((contact) => ({
            value: contact.id,
            label: `${contact.name}${contact.isActive ? '' : ' · archiviert'}`,
          }))}
        value={settingsDraft.preferredContactId ?? ''}
        onChange={(value) => onDraftChange({ ...settingsDraft, preferredContactId: value || undefined })}
        placeholder="Nicht festgelegt"
        searchPlaceholder="Ansprechpartner suchen…"
        emptyMessage="Kein Ansprechpartner gefunden"
        allowNone
        noneLabel="Nicht festgelegt"
      />
    </Field>
  );
}

function CommunicationSettingsChannelField({
  settingsDraft,
  onDraftChange,
}: CommunicationSettingsFieldProps) {
  return (
    <Field density="form" label="Bevorzugter Kanal" htmlFor="preferred-channel">
      <Select
        value={settingsDraft.preferredChannel ?? '__none__'}
        onValueChange={(value) => {
          if (value === '__none__') onDraftChange({ ...settingsDraft, preferredChannel: undefined });
          else if (isCommunicationChannel(value))
            onDraftChange({ ...settingsDraft, preferredChannel: value });
        }}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="__none__">Nicht festgelegt</SelectItem>
          {Object.entries(CHANNEL_LABELS).map(([value, label]) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

function CommunicationSettingsNoteFields({ settingsDraft, onDraftChange }: CommunicationSettingsFieldProps) {
  return (
    <>
      <Field density="form" label="Nicht-kontaktieren-Hinweis" htmlFor="dnc-note">
        <Textarea
          value={settingsDraft.doNotContactInstruction ?? ''}
          onChange={(event) =>
            onDraftChange({ ...settingsDraft, doNotContactInstruction: event.target.value })
          }
        />
      </Field>
      <FormPair>
        <Field density="form" label="Geeignete Kontaktzeit" htmlFor="contact-time">
          <Input
            value={settingsDraft.contactTimeNote ?? ''}
            onChange={(event) => onDraftChange({ ...settingsDraft, contactTimeNote: event.target.value })}
          />
        </Field>
        <Field density="form" label="Sprache" htmlFor="language-note">
          <Input
            value={settingsDraft.languageNote ?? ''}
            onChange={(event) => onDraftChange({ ...settingsDraft, languageNote: event.target.value })}
          />
        </Field>
      </FormPair>
      <Field density="form" label="Barrierefreiheit / Unterstützungsbedarf" htmlFor="accessibility-note">
        <Textarea
          value={settingsDraft.accessibilityNote ?? ''}
          onChange={(event) => onDraftChange({ ...settingsDraft, accessibilityNote: event.target.value })}
        />
      </Field>
    </>
  );
}
