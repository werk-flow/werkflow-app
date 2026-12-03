'use client';

import { useState } from 'react';

import { useBanner } from '@/components/ui/banner';
import { focusFirstInvalidField, REASON_MIN_3_MESSAGE } from '@/lib/ui/field-validation';
import { recordWorkArtifactAction, voidWorkArtifact } from '@/lib/work-artifacts/actions';
import type { WorkArtifactReviewActionType } from '@/lib/work-artifacts/types';
import type { WorkArtifactEditor } from './use-work-artifact-editor';

/** The shared action reason and the review transitions and voiding that require it. */
export function useWorkArtifactReviewActions(editor: WorkArtifactEditor) {
  const { detail, currentRevision, load, handleMutationFailure, runArtifactTask, setError } = editor;
  const { showBanner } = useBanner();
  const [actionReason, setActionReason] = useState('');
  const [actionReasonError, setActionReasonError] = useState<string | null>(null);

  // The reason feeds several actions below; an action that needs it marks the
  // field and takes focus there instead of sitting disabled without a hint.
  /** Marks the reason field and returns its message, or undefined when the reason is valid. */
  function checkActionReason(): string | undefined {
    const message = actionReason.trim().length >= 3 ? undefined : REASON_MIN_3_MESSAGE;
    setActionReasonError(message ?? null);
    return message;
  }

  function hasActionReason(): boolean {
    return !focusFirstInvalidField({ 'artifact-action-reason': checkActionReason() });
  }

  function act(actionType: WorkArtifactReviewActionType, reason?: string) {
    if (!detail || !currentRevision) return;
    if (reason !== undefined && !hasActionReason()) return;
    setError(null);
    void runArtifactTask(actionType, async () => {
      const result = await recordWorkArtifactAction({
        artifactId: detail.id,
        revisionId: currentRevision.id,
        actionId: crypto.randomUUID(),
        expectedVersion: detail.version,
        actionType,
        ...(reason !== undefined ? { reason } : {}),
      });
      if (!result.success && result.error === 'authorization_facts_required') {
        // Back to the form, where the save marks who, how and when.
        editor.setEditing(true);
        setError(
          'Ergänze bei der Kundenantwort, wer, wie und wann zu- oder abgesagt hat, und reiche dann ein.',
        );
        return;
      }
      if (
        await handleMutationFailure(
          result,
          'Die Aktion konnte nicht gespeichert werden. Prüfe Berechtigung und aktuellen Stand.',
        )
      )
        return;
      await load(detail.id);
      setActionReason('');
      showBanner({ variant: 'success', message: 'Aktion wurde gespeichert.' });
    });
  }

  function setVoid() {
    if (!detail || !hasActionReason()) return;
    setError(null);
    void runArtifactTask('void', async () => {
      const result = await voidWorkArtifact({
        artifactId: detail.id,
        actionId: crypto.randomUUID(),
        expectedVersion: detail.version,
        reason: actionReason,
      });
      if (await handleMutationFailure(result, 'Der Arbeitsnachweis konnte nicht ungültig gesetzt werden.'))
        return;
      await load(detail.id);
      setActionReason('');
      showBanner({ variant: 'success', message: 'Arbeitsnachweis wurde ungültig gesetzt.' });
    });
  }

  return {
    actionReason,
    setActionReason,
    actionReasonError,
    checkActionReason,
    hasActionReason,
    act,
    setVoid,
  };
}

export type WorkArtifactReviewActions = ReturnType<typeof useWorkArtifactReviewActions>;
