'use client';

import { useMemo, useRef, useState } from 'react';

import { useScopeActive } from '@/components/kalender/use-scope-active';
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
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

type ResponsibilityConfigurationForm = {
  mode: ResponsibilityConfigurationMode;
  selectedIds: string[];
  preview: ResponsibilityPreview | null;
  isLoadingPreview: boolean;
  isSaving: boolean;
  holderError: string | null;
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

type PreviewRequest = {
  read: ResponsibilitySettingsData;
  effect: ResponsibilityPreview;
};

function usePreviewResult(data: ResponsibilitySettingsData | null, isSaving: boolean) {
  const [result, setResult] = useState<PreviewRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const outdated = (message = ERROR_MESSAGES.responsibility_configuration_changed) => {
    setResult(null);
    setError(message);
  };
  // The read omits operational access for a proposed holder. A fresh read can therefore
  // change who inherits a delegation even if the visible rule and people look identical.
  if (result && !isSaving && result.read !== data) {
    // A failed read has its own retry. Drop the effect without replacing a save refusal.
    if (data && !error) outdated();
    else setResult(null);
  }
  return { preview: result?.effect ?? null, setResult, error, setError, outdated };
}

function useChosenHolders(people: ResponsibilityPerson[]) {
  const [chosen, setChosen] = useState<Selection | null>(null);
  // A former member no longer has a checkbox to remove them from the next preview.
  const activeIds = useMemo(() => new Set(people.map((person) => person.employeeRecordId)), [people]);
  if (chosen && chosen.selectedIds.some((id) => !activeIds.has(id))) {
    setChosen({ ...chosen, selectedIds: chosen.selectedIds.filter((id) => activeIds.has(id)) });
  }
  return { chosen, setChosen };
}

/**
 * The chosen mode and holders and the preview of their effect; any change drops the preview. The saved rule
 * shows until the person chooses, and what they chose stays when somebody else saves another rule.
 */
function useHolderSelection({
  saved,
  data,
  stale,
  responsibility,
  isSaving,
}: {
  saved: Selection;
  data: ResponsibilitySettingsData;
  stale: boolean;
  /** The answer of an own save brings its rule along; that one outdates nothing. */
  isSaving: boolean;
  responsibility: OrganizationResponsibility;
}) {
  const { chosen, setChosen } = useChosenHolders(data.people);
  const { mode, selectedIds } = chosen ?? saved;
  const result = usePreviewResult(stale ? null : data, isSaving);
  const { setError, setResult } = result;
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [holderError, setHolderError] = useState<string | null>(null);
  const revision = useRef(0);

  const choose = (next: Selection | null) => {
    setChosen(next);
    // The fields stay editable while the previous choice's preview is in flight.
    revision.current += 1;
    setResult(null);
    setHolderError(null);
    setError(null);
  };

  const changeMode = (nextMode: ResponsibilityConfigurationMode) => {
    choose({ mode: nextMode, selectedIds });
  };

  const togglePerson = (employeeRecordId: string, nextChecked: boolean | 'indeterminate') => {
    choose({ mode, selectedIds: withPerson(selectedIds, employeeRecordId, nextChecked) });
  };

  const handlePreview = async () => {
    if (mode === 'selected' && selectedIds.length === 0) {
      const message = ERROR_MESSAGES.responsibility_requires_active_holder;
      setHolderError(message);
      focusFirstInvalidField({ [`${responsibility}-people`]: message });
      return;
    }
    const requestedRevision = revision.current;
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
      if (requestedRevision !== revision.current) return;
      if (!result.success) {
        setError(responsibilityErrorMessage(result.error));
        return;
      }
      setResult({ read: data, effect: result.preview });
    } catch {
      if (requestedRevision === revision.current) setError(ERROR_MESSAGES.save_failed);
    } finally {
      setIsLoadingPreview(false);
    }
  };

  return {
    mode,
    selectedIds,
    ...result,
    isLoadingPreview,
    holderError,
    reset: () => choose(null),
    changeMode,
    togglePerson,
    handlePreview,
  };
}

/** Mode, selected holders and the previewed effect of one responsibility's configuration dialog. */
export function useResponsibilityConfigurationForm({
  data,
  stale,
  responsibility,
  onOpenChange,
}: {
  data: ResponsibilitySettingsData;
  stale: boolean;
  responsibility: OrganizationResponsibility;
  onOpenChange: (open: boolean) => void;
}): ResponsibilityConfigurationForm {
  const { showBanner } = useBanner();
  const { isScopeActive } = useScopeActive();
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
    saved: { mode: current.mode, selectedIds: baseHolderIds },
    data,
    stale,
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
    const result = await runSave({
      responsibility,
      mode,
      employeeRecordIds: mode === 'selected' ? selectedIds : [],
      expectedConfigurationId: preview.expectedConfigurationId,
    }).catch(() => null);
    if (!result?.success) {
      const message = result ? responsibilityErrorMessage(result.error) : ERROR_MESSAGES.save_failed;
      if (!isScopeActive()) showBanner({ variant: 'error', message });
      else if (
        result?.error === 'responsibility_configuration_changed' ||
        result?.error === 'responsibility_holder_not_active_member'
      ) {
        outdated(message);
        refresh();
      } else setError(message);
      return;
    }
    // The action's response renders the route with the saved holders.
    handleOpenChange(false);
    showBanner({
      message: `${RESPONSIBILITY_LABELS[responsibility]} wurden gespeichert.`,
      variant: 'success',
    });
  };

  return {
    mode,
    selectedIds,
    preview,
    isLoadingPreview: selection.isLoadingPreview,
    holderError: selection.holderError,
    isSaving,
    error: selection.error,
    changeMode: selection.changeMode,
    togglePerson: selection.togglePerson,
    handleOpenChange,
    handlePreview: selection.handlePreview,
    handleSave,
  };
}
