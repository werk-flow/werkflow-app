'use client';

import { useState, type ReactElement } from 'react';

import type { EmbeddedFormState } from '@/components/shared/form-layout';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import type { ActionResult } from '@/lib/action-result';
import type { EquipmentDetailActions } from './use-equipment-detail-actions';

/** Refusals of the chosen job, project, document or state. Any other refusal is about the Anlage itself. */
const CHOICE_REFUSALS: ReadonlySet<string> = new Set([
  'installed_equipment_job_target_invalid',
  'installed_equipment_project_target_invalid',
  'installed_equipment_source_target_invalid',
  'installed_equipment_document_version_invalid',
  'installed_equipment_transition_not_allowed',
]);

/**
 * Puts a refused choice at its field and drops the message once another choice is made. Every other
 * failure, such as a stale version, stays above the buttons until the next save.
 */
export function useChoiceRefusal(choice: string, failure: string | null) {
  const [refusedChoice, setRefusedChoice] = useState<string | null>(null);
  return {
    choiceError: failure && refusedChoice === choice ? failure : undefined,
    formError: refusedChoice === null ? failure : null,
    async watchChoice(result: Promise<ActionResult>): Promise<ActionResult> {
      setRefusedChoice(null);
      const answer = await result;
      if (!answer.success && CHOICE_REFUSALS.has(answer.error)) setRefusedChoice(choice);
      return answer;
    },
  };
}

type EquipmentActionScope = Parameters<EquipmentDetailActions['perform']>[0];

/** The required reason of one action. It enters the Anlage's history and holds what the server accepts. */
export function EquipmentActionReasonField({
  actions,
  scope,
  id,
  label = 'Begründung',
  placeholder,
}: {
  actions: EquipmentDetailActions;
  scope: EquipmentActionScope;
  id: string;
  label?: string;
  placeholder?: string;
}): ReactElement {
  const { reason, setReason, reasonError, attempted } = actions;
  return (
    <Field
      density="form"
      label={label}
      htmlFor={id}
      required
      error={attempted === scope ? reasonError : undefined}
    >
      <Textarea
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        maxLength={1000}
        placeholder={placeholder}
      />
    </Field>
  );
}

type EquipmentActionForm = {
  actions: EquipmentDetailActions;
  scope: EquipmentActionScope;
  fields: ReactElement;
  /** The control that keeps the focus while the save runs. */
  focusField: string;
  submitLabel: string;
  onSubmit: () => void;
  /** The failure above the buttons; the scope's own when omitted. */
  error?: string | null;
};

/** The form of one equipment action, with the pending state and the failure of its scope. */
export function equipmentActionForm({
  actions,
  scope,
  fields,
  focusField,
  submitLabel,
  onSubmit,
  error = actions.errorFor(scope),
}: EquipmentActionForm): EmbeddedFormState {
  return {
    kind: 'ready',
    sections: [{ fields }],
    onSubmit(event) {
      onSubmit();
      // The pressed submit is disabled while the save runs, which would drop the focus onto the dialog's frame.
      if (document.activeElement !== event.currentTarget.querySelector('button[type="submit"]')) return;
      const control = event.currentTarget.elements.namedItem(focusField);
      if (control instanceof HTMLElement) control.focus();
    },
    submit: { label: submitLabel, pending: actions.busy.isBusy(scope) },
    error,
  };
}
