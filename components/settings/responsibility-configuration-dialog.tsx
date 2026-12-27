'use client';

import {
  ResponsibilityEffectPreview,
  ResponsibilityHolderChecklist,
} from '@/components/settings/responsibility-configuration-sections';
import { useResponsibilityConfigurationForm } from '@/components/settings/use-responsibility-configuration-form';
import type { ResponsibilityDialogProps } from '@/components/settings/responsibility-settings';
import { ResponsibilityFields } from '@/components/settings/personnel-settings-parts';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { Field } from '@/components/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  RESPONSIBILITY_LABELS,
  type OrganizationResponsibility,
  type ResponsibilityConfigurationMode,
} from '@/lib/responsibilities/types';

// Each rule a responsibility can follow, labelled. The record names every mode the database
// enum knows, so a chosen value is checked against it without the generated enum table,
// which would otherwise ship in this page's chunk.
const MODE_CHOICES: Readonly<Record<ResponsibilityConfigurationMode, string>> = {
  role_default: 'Standardrollen: Admin und Büro',
  selected: 'Bestimmte Personen',
};

function isConfigurationMode(value: string): value is ResponsibilityConfigurationMode {
  return Object.hasOwn(MODE_CHOICES, value);
}

/** Changes who holds a responsibility: first the effect, then the save. Every further change needs a new preview. */
export function ConfigurationDialog({
  data,
  stale,
  responsibility,
  open,
  onOpenChange,
}: ResponsibilityDialogProps) {
  const form = useResponsibilityConfigurationForm({ data, stale: stale.stale, responsibility, onOpenChange });
  const { mode, preview } = form;
  const choice = (
    <ResponsibilityFields stale={stale}>
      <ModeField responsibility={responsibility} mode={mode} onChange={form.changeMode} />
      {mode === 'selected' ? (
        <ResponsibilityHolderChecklist
          responsibility={responsibility}
          people={data.people}
          selectedIds={form.selectedIds}
          error={form.holderError}
          onToggle={form.togglePerson}
        />
      ) : null}
    </ResponsibilityFields>
  );
  const effect = preview && {
    title: 'Wirkung ab heute',
    fields: <ResponsibilityEffectPreview preview={preview} people={data.people} />,
  };
  return (
    <DialogLayout
      open={open}
      onOpenChange={form.handleOpenChange}
      size="form"
      title={`${RESPONSIBILITY_LABELS[responsibility]} ändern`}
      description="Wähle zuerst die Regel. Danach zeigt WerkFlow die effektive Wirkung, bevor etwas gespeichert wird."
      showDescriptionOnPhone
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          sections: [{ fields: choice }, ...(effect ? [effect] : [])],
          onSubmit: () => void (preview ? form.handleSave() : form.handlePreview()),
          submit: {
            disabled: stale.stale,
            label: preview ? 'Änderung bestätigen' : 'Wirkung prüfen',
            requiresSeparateClick: preview !== null,
            pending: form.isSaving || form.isLoadingPreview,
          },
          error: stale.stale ? null : form.error,
        },
      }}
    />
  );
}

function ModeField({
  responsibility,
  mode,
  onChange,
}: {
  responsibility: OrganizationResponsibility;
  mode: ResponsibilityConfigurationMode;
  onChange: (mode: ResponsibilityConfigurationMode) => void;
}) {
  return (
    <Field density="form" label="Verantwortliche Personen" htmlFor={`${responsibility}-mode`}>
      <Select
        value={mode}
        onValueChange={(value) => {
          if (isConfigurationMode(value)) onChange(value);
        }}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(MODE_CHOICES).map(([value, label]) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}
