import type { ReactElement } from 'react';

import type { EmbeddedFormState } from '@/components/shared/form-body';

import { personnelLifecycleErrorMessage } from './personnel-lifecycle-errors';
import type { PersonnelLifecycleController } from './use-personnel-lifecycle-view';

type LifecycleForm = {
  fields: ReactElement;
  submit: { label: string; pendingLabel?: string };
  onSubmit: () => Promise<void>;
  /** False once the viewer lost the permission while the dialog was open; the server refuses the save anyway. */
  allowed?: boolean;
};

function blockedSave(allowed: boolean, isStale: boolean): string | null {
  if (!allowed) return personnelLifecycleErrorMessage('not_authorized');
  return isStale ? 'Der Personalprozess konnte nicht aktualisiert werden.' : null;
}

/** What every lifecycle dialog's form shares: one pending save, one refusal, and no save on a stale view or without permission. */
export function lifecycleForm(
  { isPending, error, view }: PersonnelLifecycleController,
  { fields, submit, onSubmit, allowed = true }: LifecycleForm,
): EmbeddedFormState {
  const blockedReason = blockedSave(allowed, view.isStale);
  return {
    kind: 'ready',
    sections: [{ fields }],
    onSubmit: () => void onSubmit(),
    submit: {
      ...submit,
      pending: isPending,
      ...(blockedReason && { blockedReason }),
    },
    // The refusal of a save that was running then is the same sentence; it stands once.
    error: error === blockedReason ? null : error,
  };
}

/** While the view is stale, the dialog itself reads it again: closing it first would drop what is filled in. */
export function retryWhileStale({ view }: PersonnelLifecycleController) {
  if (!view.isStale) return {};
  return {
    secondaryAction: {
      label: 'Erneut versuchen',
      onClick: () => void view.replace(),
      pending: view.isRefreshing,
    },
  };
}

/** An edit answers these fields, so their messages do not outlive their cause. */
export function clearFieldErrors(
  { setFieldErrors }: PersonnelLifecycleController,
  ...fieldIds: readonly string[]
): void {
  setFieldErrors((errors) =>
    Object.fromEntries(Object.entries(errors).filter(([fieldId]) => !fieldIds.includes(fieldId))),
  );
}
