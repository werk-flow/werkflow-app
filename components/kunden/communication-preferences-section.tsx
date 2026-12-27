'use client';

import { useState } from 'react';
import { CircleAlert, MessageSquareWarning, Plus } from 'lucide-react';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';
import { useBanner } from '@/components/ui/banner';
import {
  saveCustomerCommunicationPreference,
  saveCustomerCommunicationSettings,
} from '@/lib/customer-relationships/actions';
import type {
  CommunicationPreferenceInput,
  CommunicationSettingsInput,
  CustomerRelationshipBundle,
  RelationshipActionResult,
} from '@/lib/customer-relationships/types';
import type { ClientContact } from '@/lib/clients/types';
import { ANSWER_LOST } from '@werkflow/copy/action-messages';
import { CommunicationPreferenceDialog } from './communication-preference-dialog';
import { CHANNEL_LABELS, PURPOSE_LABELS, STATE_LABELS } from './communication-preference-labels';
import { CommunicationSettingsDialog } from './communication-settings-dialog';

function communicationTargetLabel(contactId: string | null, contacts: ClientContact[]): string {
  if (!contactId) return 'Kunde (Standard)';
  return contacts.find((contact) => contact.id === contactId)?.name ?? 'Archivierter Ansprechpartner';
}

function renderCommunicationPreferences(bundle: CustomerRelationshipBundle, contacts: ClientContact[]) {
  const settings = bundle.communicationSettings;
  const preferredContactName = settings?.preferredContactId
    ? (contacts.find((contact) => contact.id === settings.preferredContactId)?.name ??
      'Archivierter Ansprechpartner')
    : null;

  return (
    <>
      {settings?.doNotContactInstruction && (
        <div className="flex gap-2 rounded-md border bg-panel px-3 py-2 text-sm">
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-medium">Nicht kontaktieren ohne Prüfung</p>
            <p className="text-muted-foreground">{settings.doNotContactInstruction}</p>
          </div>
        </div>
      )}
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted-foreground">Bevorzugter Kontakt</dt>
          <dd>{preferredContactName ?? 'Nicht festgelegt'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Bevorzugter Kanal</dt>
          <dd>
            {settings?.preferredChannel ? CHANNEL_LABELS[settings.preferredChannel] : 'Nicht festgelegt'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Kontaktzeit</dt>
          <dd>{settings?.contactTimeNote || 'Nicht festgelegt'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Sprache / Barrierefreiheit</dt>
          <dd>
            {[settings?.languageNote, settings?.accessibilityNote].filter(Boolean).join(' · ') ||
              'Nicht festgelegt'}
          </dd>
        </div>
      </dl>
      {bundle.communicationPreferences.length > 0 && (
        <div className="divide-y border-t">
          {bundle.communicationPreferences.map((preference) => (
            <div
              key={preference.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
            >
              <div>
                <p>
                  {communicationTargetLabel(preference.contactId, contacts)} ·{' '}
                  {CHANNEL_LABELS[preference.channel]}
                </p>
                <p className="text-xs text-muted-foreground">
                  {PURPOSE_LABELS[preference.purpose]}
                  {preference.sourceNote ? ` · Quelle: ${preference.sourceNote}` : ''}
                </p>
              </div>
              <StatusPill domain="communicationPreference" state={preference.state}>
                {STATE_LABELS[preference.state]}
              </StatusPill>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/** The settings dialog's draft, filled from the stored settings. */
function communicationSettingsDraft(
  settings: CustomerRelationshipBundle['communicationSettings'],
): CommunicationSettingsInput {
  return {
    preferredContactId: settings?.preferredContactId ?? undefined,
    preferredChannel: settings?.preferredChannel ?? undefined,
    doNotContactInstruction: settings?.doNotContactInstruction ?? '',
    contactTimeNote: settings?.contactTimeNote ?? '',
    languageNote: settings?.languageNote ?? '',
    accessibilityNote: settings?.accessibilityNote ?? '',
    sourceNote: settings?.sourceNote ?? '',
  };
}

interface CommunicationPreferenceEditorsOptions {
  clientId: string;
  bundle: CustomerRelationshipBundle;
  onSettingsOpenChange: (open: boolean) => void;
  onPreferenceOpenChange: (open: boolean) => void;
  onSaved: () => void;
  runTask: (task: () => Promise<void>) => Promise<void | null>;
}

/** What a new Kontaktpräferenz starts with. */
const NEW_PREFERENCE: CommunicationPreferenceInput = {
  channel: 'phone',
  purpose: 'appointment_service',
  state: 'unknown',
};

/**
 * Without a success the database may hold the values already: the answer was lost on its way here, or
 * between the database and the server, which then reports a failure. The next save says it is a repeat,
 * so the same values leave no second history entry.
 */
function useRepeatMark() {
  const [repeat, setRepeat] = useState(false);
  function noteAnswer(result: RelationshipActionResult | null) {
    setRepeat(!result?.success);
  }
  return { repeat, noteAnswer };
}

/** The drafts, errors and saves behind the two communication dialogs. */
function useCommunicationPreferenceEditors({
  clientId,
  bundle,
  onSettingsOpenChange,
  onPreferenceOpenChange,
  onSaved,
  runTask,
}: CommunicationPreferenceEditorsOptions) {
  const settings = bundle.communicationSettings;
  const { showBanner } = useBanner();
  const [settingsDraft, setSettingsDraft] = useState<CommunicationSettingsInput>({});
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [preferenceError, setPreferenceError] = useState<string | null>(null);
  const settingsRepeat = useRepeatMark();
  const preferenceRepeat = useRepeatMark();
  const [preferenceDraft, setPreferenceDraft] = useState(NEW_PREFERENCE);

  function handlePreferenceOpenChange(open: boolean) {
    if (!open) {
      setPreferenceDraft(NEW_PREFERENCE);
    }
    setPreferenceError(null);
    onPreferenceOpenChange(open);
  }

  function openSettings() {
    setSettingsDraft(communicationSettingsDraft(settings));
    onSettingsOpenChange(true);
  }

  function saveSettings() {
    setSettingsError(null);
    void runTask(async () => {
      const result = await saveCustomerCommunicationSettings(
        clientId,
        settingsDraft,
        settingsRepeat.repeat,
      ).catch(() => null);
      settingsRepeat.noteAnswer(result);
      if (!result?.success) {
        setSettingsError(
          result ? 'Die allgemeinen Kontaktvorgaben konnten nicht gespeichert werden.' : ANSWER_LOST,
        );
        return;
      }
      onSettingsOpenChange(false);
      showBanner({ variant: 'success', message: 'Kontaktvorgaben gespeichert.' });
      onSaved();
    });
  }

  function savePreference() {
    setPreferenceError(null);
    void runTask(async () => {
      const result = await saveCustomerCommunicationPreference(
        clientId,
        preferenceDraft,
        preferenceRepeat.repeat,
      ).catch(() => null);
      preferenceRepeat.noteAnswer(result);
      if (!result?.success) {
        setPreferenceError(result ? 'Die Kontaktpräferenz konnte nicht gespeichert werden.' : ANSWER_LOST);
        return;
      }
      handlePreferenceOpenChange(false);
      showBanner({ variant: 'success', message: 'Kontaktpräferenz gespeichert.' });
      onSaved();
    });
  }

  return {
    settingsDraft,
    setSettingsDraft,
    settingsError,
    setSettingsError,
    preferenceDraft,
    setPreferenceDraft,
    preferenceError,
    handlePreferenceOpenChange,
    openSettings,
    saveSettings,
    savePreference,
  };
}

/** The section heading with the two editor openers. */
function CommunicationPreferencesHeader({
  isSettling,
  onEditSettings,
  onAddPreference,
}: {
  isSettling: boolean;
  onEditSettings: () => void;
  onAddPreference: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h3 id="communication-heading" className="flex items-center gap-2 text-sm font-semibold">
          <MessageSquareWarning className="size-4 text-muted-foreground" />
          Kontaktvorgaben
          <InlinePending active={isSettling} />
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Hinweise für zukünftige Kontakte. Es werden keine Nachrichten versendet.
        </p>
      </div>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={onEditSettings}>
          Allgemein bearbeiten
        </Button>
        <Button variant="outline" size="sm" onClick={onAddPreference}>
          <Plus className="size-3.5" /> Präferenz
        </Button>
      </div>
    </div>
  );
}

interface CommunicationPreferencesSectionProps extends CommunicationPreferenceEditorsOptions {
  contacts: ClientContact[];
  settingsOpen: boolean;
  preferenceOpen: boolean;
  isPending: boolean;
  /** A save was confirmed and the refreshed bundle has not landed yet. */
  isSettling: boolean;
}

export function CommunicationPreferencesSection(props: CommunicationPreferencesSectionProps) {
  const { contacts, bundle, settingsOpen, preferenceOpen, isPending, isSettling, onSettingsOpenChange } =
    props;
  const editors = useCommunicationPreferenceEditors(props);

  return (
    <section id="kontaktvorgaben" className="scroll-mt-4 space-y-3" aria-labelledby="communication-heading">
      <CommunicationPreferencesHeader
        isSettling={isSettling}
        onEditSettings={editors.openSettings}
        onAddPreference={() => editors.handlePreferenceOpenChange(true)}
      />

      {!bundle.communicationSettings && bundle.communicationPreferences.length === 0 ? (
        <div className="rounded-md border border-dashed px-3 py-3">
          <p className="text-sm font-medium">Noch nicht konfiguriert</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Unbekannt bedeutet weder erlaubt noch verboten. Vor einem Kontakt sollte die Situation geprüft
            werden.
          </p>
        </div>
      ) : (
        <div className="space-y-3 rounded-lg border bg-card p-4">
          {renderCommunicationPreferences(bundle, contacts)}
        </div>
      )}
      <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
        <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
        Diese Angaben sind betriebliche Kontaktvorgaben und keine Aussage zur rechtlichen Zulässigkeit.
      </p>

      <CommunicationSettingsDialog
        open={settingsOpen}
        contacts={contacts}
        settingsDraft={editors.settingsDraft}
        settingsError={editors.settingsError}
        isPending={isPending}
        onDraftChange={editors.setSettingsDraft}
        onOpenChange={(open) => {
          if (!open) editors.setSettingsError(null);
          onSettingsOpenChange(open);
        }}
        onSave={editors.saveSettings}
      />

      <CommunicationPreferenceDialog
        open={preferenceOpen}
        contacts={contacts}
        preferenceDraft={editors.preferenceDraft}
        preferenceError={editors.preferenceError}
        isPending={isPending}
        onDraftChange={editors.setPreferenceDraft}
        onOpenChange={editors.handlePreferenceOpenChange}
        onSave={editors.savePreference}
      />
    </section>
  );
}
