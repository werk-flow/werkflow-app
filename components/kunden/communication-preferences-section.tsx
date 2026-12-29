'use client';

import { RecordBody } from '@/components/shared/record-rows';
import { PendingAction } from './customer-section-parts';
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { MetadataSection, type MetadataField } from '@/components/shared/metadata-section';
import { Section } from '@/components/shared/section';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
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
import { DoNotContactNotice } from './do-not-contact-notice';
import { FactItem, FactWords } from './fact-parts';

function communicationTargetLabel(contactId: string | null, contacts: ClientContact[]): string {
  if (!contactId) return 'Kunde (Standard)';
  return contacts.find((contact) => contact.id === contactId)?.name ?? 'Archivierter Ansprechpartner';
}

/** The four general facts, read-only here: „Allgemein bearbeiten“ changes them together. */
function communicationFacts(
  settings: CustomerRelationshipBundle['communicationSettings'],
  contacts: ClientContact[],
): MetadataField[] {
  const unset = 'Nicht festgelegt';
  return [
    {
      label: 'Bevorzugter Kontakt',
      value: settings?.preferredContactId
        ? communicationTargetLabel(settings.preferredContactId, contacts)
        : unset,
    },
    {
      label: 'Bevorzugter Kanal',
      value: settings?.preferredChannel ? CHANNEL_LABELS[settings.preferredChannel] : unset,
    },
    { label: 'Kontaktzeit', value: settings?.contactTimeNote || unset },
    {
      label: 'Sprache / Barrierefreiheit',
      value: [settings?.languageNote, settings?.accessibilityNote].filter(Boolean).join(' · ') || unset,
    },
  ];
}

function renderCommunicationPreferences(bundle: CustomerRelationshipBundle, contacts: ClientContact[]) {
  const settings = bundle.communicationSettings;
  return (
    <>
      {settings?.doNotContactInstruction && (
        <DoNotContactNotice instruction={settings.doNotContactInstruction} />
      )}
      {/* The label column is narrower than one long German word. */}
      <div className="hyphens-auto">
        <MetadataSection
          variant="compact"
          fields={communicationFacts(settings, contacts)}
          isEditable={false}
        />
      </div>
      {bundle.communicationPreferences.length > 0 && (
        <ul className="divide-y border-y text-action">
          {bundle.communicationPreferences.map((preference) => (
            <FactItem key={preference.id} divided>
              <p className="wrap-anywhere">
                {communicationTargetLabel(preference.contactId, contacts)} ·{' '}
                {CHANNEL_LABELS[preference.channel]}
              </p>
              <FactWords
                words={[
                  PURPOSE_LABELS[preference.purpose],
                  preference.sourceNote && `Quelle: ${preference.sourceNote}`,
                ]}
              />
              <StatusPill domain="communicationPreference" state={preference.state}>
                {STATE_LABELS[preference.state]}
              </StatusPill>
            </FactItem>
          ))}
        </ul>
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
    if (!open) setPreferenceDraft(NEW_PREFERENCE);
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

interface CommunicationPreferencesSectionProps
  extends Omit<CommunicationPreferenceEditorsOptions, 'onSettingsOpenChange' | 'onPreferenceOpenChange'> {
  contacts: ClientContact[];
  isPending: boolean;
  /** A save was confirmed and the refreshed bundle has not landed yet. */
  isSettling: boolean;
}

export function CommunicationPreferencesSection(props: CommunicationPreferencesSectionProps) {
  const { contacts, bundle, isPending, isSettling } = props;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [preferenceOpen, setPreferenceOpen] = useState(false);
  const editors = useCommunicationPreferenceEditors({
    ...props,
    onSettingsOpenChange: setSettingsOpen,
    onPreferenceOpenChange: setPreferenceOpen,
  });
  const unconfigured = !bundle.communicationSettings && bundle.communicationPreferences.length === 0;

  return (
    <>
      <Section
        title="Kontaktvorgaben"
        density="fact"
        action={{ label: 'Präferenz', icon: Plus, onClick: () => editors.handlePreferenceOpenChange(true) }}
        state={{
          kind: 'ready',
          content: (
            <RecordBody>
              {unconfigured ? (
                <EmptyState
                  size="compact"
                  title="Noch keine Kontaktvorgaben hinterlegt."
                  reason="Unbekannt bedeutet weder erlaubt noch verboten."
                  nextStep="Vor einem Kontakt sollte die Situation geprüft werden."
                />
              ) : (
                renderCommunicationPreferences(bundle, contacts)
              )}
              <PendingAction>
                <Button variant="outline" size="sm" onClick={editors.openSettings}>
                  Allgemein bearbeiten
                </Button>
                <InlinePending active={isSettling} />
              </PendingAction>
            </RecordBody>
          ),
        }}
      />

      <CommunicationSettingsDialog
        open={settingsOpen}
        contacts={contacts}
        settingsDraft={editors.settingsDraft}
        settingsError={editors.settingsError}
        isPending={isPending}
        onDraftChange={editors.setSettingsDraft}
        onOpenChange={(open) => {
          if (!open) editors.setSettingsError(null);
          setSettingsOpen(open);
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
    </>
  );
}
