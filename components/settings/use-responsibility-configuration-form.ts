'use client';

import { useMemo, useState } from 'react';

import { ERROR_MESSAGES, responsibilityErrorMessage } from '@/components/settings/responsibility-display';
import { useBanner } from '@/components/ui/banner';
import { useServerAction } from '@/hooks/use-server-action';
import {
  applyResponsibilityConfiguration,
  previewResponsibilityConfiguration,
  type ResponsibilityPreview,
} from '@/lib/responsibilities/actions';
import type { ResponsibilitySettingsData } from '@/lib/responsibilities/server';
import {
  RESPONSIBILITY_LABELS,
  type OrganizationResponsibility,
  type ResponsibilityConfigurationMode,
} from '@/lib/responsibilities/types';

type ResponsibilityConfigurationForm = {
  mode: ResponsibilityConfigurationMode;
  selectedIds: string[];
  preview: ResponsibilityPreview | null;
  isLoadingPreview: boolean;
  isSaving: boolean;
  /** The refusal of the last preview or save. */
  error: string | null;
  changeMode: (nextMode: ResponsibilityConfigurationMode) => void;
  togglePerson: (employeeRecordId: string, nextChecked: boolean | 'indeterminate') => void;
  handleOpenChange: (nextOpen: boolean) => void;
  handlePreview: () => Promise<void>;
  handleSave: () => Promise<void>;
};

/** The chosen mode and holders and the preview of their effect; any change drops the preview. */
function useHolderSelection({
  initialMode,
  baseHolderIds,
  responsibility,
}: {
  initialMode: ResponsibilityConfigurationMode;
  baseHolderIds: string[];
  responsibility: OrganizationResponsibility;
}) {
  const [mode, setMode] = useState<ResponsibilityConfigurationMode>(initialMode);
  const [selectedIds, setSelectedIds] = useState<string[]>(baseHolderIds);
  const [preview, setPreview] = useState<ResponsibilityPreview | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const changed = () => {
    setPreview(null);
    setError(null);
  };

  const reset = () => {
    setMode(initialMode);
    setSelectedIds(baseHolderIds);
    changed();
  };

  const changeMode = (nextMode: ResponsibilityConfigurationMode) => {
    setMode(nextMode);
    changed();
  };

  const togglePerson = (employeeRecordId: string, nextChecked: boolean | 'indeterminate') => {
    setSelectedIds((currentIds) =>
      nextChecked ? [...currentIds, employeeRecordId] : currentIds.filter((id) => id !== employeeRecordId),
    );
    changed();
  };

  const handlePreview = async () => {
    setIsLoadingPreview(true);
    setError(null);
    try {
      const result = await previewResponsibilityConfiguration({
        responsibility,
        mode,
        employeeRecordIds: mode === 'selected' ? selectedIds : [],
      });
      if (!result.success) {
        setError(responsibilityErrorMessage(result.error));
        return;
      }
      setPreview(result.preview);
    } catch {
      setError(ERROR_MESSAGES.save_failed);
    } finally {
      setIsLoadingPreview(false);
    }
  };

  return {
    mode,
    selectedIds,
    preview,
    isLoadingPreview,
    error,
    setError,
    reset,
    changeMode,
    togglePerson,
    handlePreview,
  };
}

/** Mode, selected holders and the previewed effect of one responsibility's configuration dialog. */
export function useResponsibilityConfigurationForm({
  data,
  responsibility,
  onOpenChange,
}: {
  data: ResponsibilitySettingsData;
  responsibility: OrganizationResponsibility;
  onOpenChange: (open: boolean) => void;
}): ResponsibilityConfigurationForm {
  const { showBanner } = useBanner();
  const current = data.effective[responsibility];
  const baseHolderIds = useMemo(
    () =>
      current.holders
        .filter((holder) => holder.source.kind !== 'delegation')
        .map((holder) => holder.employeeRecordId),
    [current.holders],
  );
  const selection = useHolderSelection({ initialMode: current.mode, baseHolderIds, responsibility });
  const { mode, selectedIds, preview, setError, reset } = selection;
  const { run: runSave, isPending: isSaving } = useServerAction(applyResponsibilityConfiguration);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) reset();
    onOpenChange(nextOpen);
  };

  const handleSave = async () => {
    if (!preview) return;
    setError(null);
    try {
      const result = await runSave({
        responsibility,
        mode,
        employeeRecordIds: mode === 'selected' ? selectedIds : [],
        expectedConfigurationId: preview.expectedConfigurationId,
      });
      if (!result.success) {
        setError(responsibilityErrorMessage(result.error));
        return;
      }
      // The action's response renders the route with the saved holders.
      handleOpenChange(false);
      showBanner({
        message: `${RESPONSIBILITY_LABELS[responsibility]} wurden gespeichert.`,
        variant: 'success',
      });
    } catch {
      setError(ERROR_MESSAGES.save_failed);
    }
  };

  return {
    mode,
    selectedIds,
    preview,
    isLoadingPreview: selection.isLoadingPreview,
    isSaving,
    error: selection.error,
    changeMode: selection.changeMode,
    togglePerson: selection.togglePerson,
    handleOpenChange,
    handlePreview: selection.handlePreview,
    handleSave,
  };
}
