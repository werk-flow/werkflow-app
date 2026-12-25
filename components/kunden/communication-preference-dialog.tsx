'use client';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-body';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import type { ClientContact } from '@/lib/clients/types';
import type { CommunicationPreferenceInput } from '@/lib/customer-relationships/types';
import {
  CHANNEL_LABELS,
  COMMUNICATION_LIMITS,
  PURPOSE_LABELS,
  STATE_LABELS,
  isCommunicationChannel,
  isCommunicationPreferenceState,
  isCommunicationPurpose,
} from './communication-preference-labels';

interface CommunicationPreferenceDialogProps {
  open: boolean;
  contacts: ClientContact[];
  preferenceDraft: CommunicationPreferenceInput;
  preferenceError: string | null;
  isPending: boolean;
  onDraftChange: (draft: CommunicationPreferenceInput) => void;
  onOpenChange: (open: boolean) => void;
  onSave: () => void;
}

export function CommunicationPreferenceDialog({
  open,
  contacts,
  preferenceDraft,
  preferenceError,
  isPending,
  onDraftChange,
  onOpenChange,
  onSave,
}: CommunicationPreferenceDialogProps) {
  const field = { preferenceDraft, onDraftChange };
  const fields = (
    <>
      <CommunicationPreferenceContactField contacts={contacts} {...field} />
      <CommunicationPreferenceChannelStateFields {...field} />
      <FormPair>
        <CommunicationPreferencePurposeField {...field} />
        <Field density="form" label="Quelle der Angabe" htmlFor="preference-source">
          <Input
            value={preferenceDraft.sourceNote ?? ''}
            onChange={(event) => onDraftChange({ ...preferenceDraft, sourceNote: event.target.value })}
            placeholder="z. B. ausdrückliche Angabe im Telefonat"
          />
        </Field>
      </FormPair>
    </>
  );
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title="Kontaktpräferenz festhalten"
      description={`Die Vorgabe gilt für den gewählten Zweck und Kanal. Ansprechpartner-spezifische Angaben überschreiben den Kundenstandard. ${COMMUNICATION_LIMITS}`}
      showDescriptionOnPhone
      size="form"
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: onSave,
          submit: { label: 'Speichern', pending: isPending },
          error: preferenceError,
          sections: [{ fields }],
        },
      }}
    />
  );
}

interface CommunicationPreferenceFieldProps {
  preferenceDraft: CommunicationPreferenceInput;
  onDraftChange: (draft: CommunicationPreferenceInput) => void;
}

function CommunicationPreferenceContactField({
  contacts,
  preferenceDraft,
  onDraftChange,
}: CommunicationPreferenceFieldProps & { contacts: ClientContact[] }) {
  return (
    <Field density="form" label="Gilt für" htmlFor="preference-contact">
      <SearchableSelect
        options={contacts
          .filter((contact) => contact.isActive || contact.id === preferenceDraft.contactId)
          .map((contact) => ({
            value: contact.id,
            label: `${contact.name}${contact.isActive ? '' : ' · archiviert'}`,
          }))}
        value={preferenceDraft.contactId ?? ''}
        onChange={(value) => onDraftChange({ ...preferenceDraft, contactId: value || undefined })}
        placeholder="Kunde (Standard)"
        searchPlaceholder="Ansprechpartner suchen…"
        emptyMessage="Kein Ansprechpartner gefunden"
        allowNone
        noneLabel="Kunde (Standard)"
      />
    </Field>
  );
}

function CommunicationPreferenceChannelStateFields({
  preferenceDraft,
  onDraftChange,
}: CommunicationPreferenceFieldProps) {
  return (
    <FormPair>
      <Field density="form" label="Kanal" htmlFor="preference-channel">
        <Select
          value={preferenceDraft.channel}
          onValueChange={(value) => {
            if (isCommunicationChannel(value)) onDraftChange({ ...preferenceDraft, channel: value });
          }}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(CHANNEL_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field density="form" label="Status" htmlFor="preference-state">
        <Select
          value={preferenceDraft.state}
          onValueChange={(value) => {
            if (isCommunicationPreferenceState(value)) onDraftChange({ ...preferenceDraft, state: value });
          }}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(STATE_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </FormPair>
  );
}

function CommunicationPreferencePurposeField({
  preferenceDraft,
  onDraftChange,
}: CommunicationPreferenceFieldProps) {
  return (
    <Field density="form" label="Zweck" htmlFor="preference-purpose">
      <Select
        value={preferenceDraft.purpose}
        onValueChange={(value) => {
          if (isCommunicationPurpose(value)) onDraftChange({ ...preferenceDraft, purpose: value });
        }}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(PURPOSE_LABELS).map(([value, label]) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}
