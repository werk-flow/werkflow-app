import type { ReactElement } from 'react';

import type { EmbeddedFormState } from '@/components/shared/form-body';

import type { PersonnelLifecycleController } from './use-personnel-lifecycle-view';

type LifecycleForm = {
  fields: ReactElement;
  submit: { label: string; pendingLabel?: string };
  onSubmit: () => Promise<void>;
};

/** What every lifecycle dialog's form shares: one pending save, one refusal, and no save on a stale view. */
export function lifecycleForm(
  { isPending, error, view }: PersonnelLifecycleController,
  { fields, submit, onSubmit }: LifecycleForm,
): EmbeddedFormState {
  return {
    kind: 'ready',
    sections: [{ fields }],
    onSubmit: () => void onSubmit(),
    submit: {
      ...submit,
      pending: isPending,
      ...(view.isStale && { blockedReason: 'Der Personalprozess konnte nicht aktualisiert werden.' }),
    },
    error,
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
