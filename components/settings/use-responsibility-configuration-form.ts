'use client';

import { useMemo, useState } from 'react';

import { ERROR_MESSAGES, responsibilityErrorMessage } from '@/components/settings/responsibility-display';
import { useBanner } from '@/components/ui/banner';
import { useRouterRefresh } from '@/components/ui/refresh-button';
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
  type ResponsibilityPerson,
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

const withPerson = (ids: string[], employeeRecordId: string, checked: boolean | 'indeterminate') =>
  checked ? [...ids, employeeRecordId] : ids.filter((id) => id !== employeeRecordId);

type Selection = { mode: ResponsibilityConfigurationMode; selectedIds: string[] };

/** Somebody who left has no checkbox any more, so nobody could take them out of the selection. */
const withoutFormerMembers = ({ mode, selectedIds }: Selection, people: ResponsibilityPerson[]) => ({
  mode,
  selectedIds: selectedIds.filter((id) => people.some((person) => person.employeeRecordId === id)),
});

/**
 * The chosen mode and holders and the preview of their effect; any change drops the preview. The saved rule
 * shows until the person chooses, and what they chose stays when somebody else saves another rule.
 */
function useHolderSelection({
  configurationId,
  saved,
  people,
  responsibility,
  isSaving,
}: {
  configurationId: string | null;
  saved: Selection;
  people: ResponsibilityPerson[];
  /** The answer of an own save brings its rule along; that one outdates nothing. */
  isSaving: boolean;
  responsibility: OrganizationResponsibility;
}) {
  const [chosen, setChosen] = useState<Selection | null>(null);
  const { mode, selectedIds } = chosen ?? saved;
  const [preview, setPreview] = useState<ResponsibilityPreview | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const changed = () => {
    setPreview(null);
    setError(null);
  };

  /** The rule changed meanwhile: its effect has to be seen again before anybody confirms it. */
  const outdated = () => {
    setPreview(null);
    setError(ERROR_MESSAGES.responsibility_configuration_changed);
  };
  const [shownConfigurationId, setShownConfigurationId] = useState(configurationId);
  if (shownConfigurationId !== configurationId) {
    setShownConfigurationId(configurationId);
    setChosen(chosen && withoutFormerMembers(chosen, people));
    if (!isSaving && preview && preview.expectedConfigurationId !== configurationId) outdated();
  }

  const reset = () => {
    setChosen(null);
    changed();
  };

  const changeMode = (nextMode: ResponsibilityConfigurationMode) => {
    setChosen({ mode: nextMode, selectedIds });
    changed();
  };

  const togglePerson = (employeeRecordId: string, nextChecked: boolean | 'indeterminate') => {
    setChosen({ mode, selectedIds: withPerson(selectedIds, employeeRecordId, nextChecked) });
    changed();
  };

  const handlePreview = async () => {
    // Looking at an effect is a choice too, even of the rule as it is.
    setChosen({ mode, selectedIds });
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
    outdated,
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
  const { run: runSave, isPending: isSaving } = useServerAction(applyResponsibilityConfiguration);
  const selection = useHolderSelection({
    configurationId: current.configurationId,
    saved: { mode: current.mode, selectedIds: baseHolderIds },
    people: data.people,
    responsibility,
    isSaving,
  });
  const { mode, selectedIds, preview, setError, outdated, reset } = selection;
  const { refresh } = useRouterRefresh();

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
        if (result.error === 'responsibility_configuration_changed') {
          outdated();
          refresh();
        } else setError(responsibilityErrorMessage(result.error));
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
