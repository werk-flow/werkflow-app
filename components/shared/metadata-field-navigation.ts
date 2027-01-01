import { useId, useMemo, useState, type ReactNode } from 'react';
import type { MetadataField, MetadataFieldConfig } from '@/components/shared/metadata-section';
import { useServerAction } from '@/hooks/use-server-action';

type PendingSaveConfirmation = {
  title: string;
  description: ReactNode;
  confirmLabel: string;
  loadingLabel: string;
  newValue: string;
  onSave: MetadataFieldConfig['onSave'];
};

/** Edit, discard and save-confirmation state of a metadata section. */
export function useMetadataSectionState(fields: MetadataField[]) {
  const [editingFieldLabel, setEditingFieldLabel] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [openedConfig, setOpenedConfig] = useState<MetadataFieldConfig | null>(null);
  const [pendingFieldLabel, setPendingFieldLabel] = useState<string | null>(null);
  const [showDiscardDialog, setShowDiscardDialog] = useState(false);
  const [pendingSaveConfirmation, setPendingSaveConfirmation] = useState<PendingSaveConfirmation | null>(
    null,
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const titleId = useId();
  // Pending state binds to the awaited server call and nothing else
  // (docs/technical/realtime-and-caching.md#add-a-mutation; the P1-16 defect this section fixed).
  const { run: runSave, isPending } = useServerAction((save: () => Promise<void>) => save());

  const currentEditingField = useMemo(
    () => fields.find((field) => field.label === editingFieldLabel) ?? null,
    [editingFieldLabel, fields],
  );
  const currentConfig = currentEditingField?.editableConfig;
  const hasUnsavedChanges = currentConfig ? editValue !== currentConfig.currentValue : false;

  return {
    editingFieldLabel,
    setEditingFieldLabel,
    editValue,
    setEditValue,
    openedConfig,
    setOpenedConfig,
    pendingFieldLabel,
    setPendingFieldLabel,
    showDiscardDialog,
    setShowDiscardDialog,
    pendingSaveConfirmation,
    setPendingSaveConfirmation,
    saveError,
    setSaveError,
    titleId,
    runSave,
    isPending,
    currentConfig,
    hasUnsavedChanges,
  };
}

export type MetadataSectionState = ReturnType<typeof useMetadataSectionState>;

/** Opening, switching, typing in and leaving a field's editor, with the discard question for unsaved changes. */
export function createFieldNavigationHandlers(fields: MetadataField[], state: MetadataSectionState) {
  const { editingFieldLabel, pendingFieldLabel, isPending, hasUnsavedChanges } = state;
  const { setEditingFieldLabel, setEditValue, setOpenedConfig } = state;
  const { setPendingFieldLabel, setShowDiscardDialog, setSaveError } = state;

  const openFieldEditor = (fieldLabel: string) => {
    const nextField = fields.find((field) => field.label === fieldLabel);
    if (!nextField?.editableConfig) return;

    setEditingFieldLabel(fieldLabel);
    setEditValue(nextField.editableConfig.currentValue);
    setOpenedConfig(nextField.editableConfig);
    setSaveError(null);
  };

  const requestStartEditing = (fieldLabel: string) => {
    if (isPending) return;
    if (fieldLabel === editingFieldLabel) return;

    if (editingFieldLabel && hasUnsavedChanges) {
      setPendingFieldLabel(fieldLabel);
      setShowDiscardDialog(true);
      return;
    }

    openFieldEditor(fieldLabel);
  };

  const handleDiscardAndContinue = () => {
    if (!pendingFieldLabel) return;
    openFieldEditor(pendingFieldLabel);
    setPendingFieldLabel(null);
    setShowDiscardDialog(false);
  };

  const handleDiscardDialogChange = (open: boolean) => {
    setShowDiscardDialog(open);
    if (!open) {
      setPendingFieldLabel(null);
    }
  };

  const handleEditValueChange = (value: string) => {
    setEditValue(value);
    setSaveError(null);
  };

  const handleCancelEditing = () => {
    setEditingFieldLabel(null);
    setEditValue('');
    setSaveError(null);
  };

  return {
    requestStartEditing,
    handleDiscardAndContinue,
    handleDiscardDialogChange,
    handleEditValueChange,
    handleCancelEditing,
  };
}
