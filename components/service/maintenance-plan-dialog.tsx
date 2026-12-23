'use client';

import { useEffect, type ReactElement } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import type { MaintenancePlanItem, MaintenanceTemplateOption } from '@/lib/maintenance/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import {
  MAINTENANCE_PLAN_ERROR_MESSAGES,
  type MaintenancePlanFormState,
} from './maintenance-plan-form-state';
import {
  MaintenancePlanEquipmentFieldset,
  MaintenancePlanNotesFields,
  MaintenancePlanScheduleFields,
  MaintenancePlanScopeFields,
} from './maintenance-plan-form-sections';
import { useMaintenancePlanForm, type MaintenancePlanCreateSubmission } from './use-maintenance-plan-form';

export type {
  MaintenancePlanCreateSubmission,
  MaintenancePlanPendingDraft,
} from './use-maintenance-plan-form';

type MaintenancePlanDialogProps = {
  open: boolean;
  notice?: string | null;
  onOpenChange: (open: boolean) => void;
  /** Null: the catalog read failed, and the template field shows the failure. */
  templates: MaintenanceTemplateOption[] | null;
  initial?: MaintenancePlanItem;
  /** The values a new plan starts with, such as those of the plan a replacement ended. */
  prefill?: MaintenancePlanFormState;
  /**
   * Create from the workspace (feedback canon): the dialog closes at once and
   * the caller renders the pending card until `result` settles.
   */
  onSubmitted?: (submission: MaintenancePlanCreateSubmission) => void;
  /** Revision settled by the caller (a live-view refresh) instead of a route refresh. */
  onSaved?: () => void;
  /** The next step once the server saved a new plan, in place of closing the dialog. */
  onCreated?: () => void;
};

/** An overlap refusal belongs to the reason field. Other failures survive edits until the next attempt. */
function usePlanErrors(error: string | null, form: MaintenancePlanFormState) {
  const overlapMessage = MAINTENANCE_PLAN_ERROR_MESSAGES.maintenance_overlap_reason_required;
  const overlapRequired = error === overlapMessage;
  const overlapError =
    overlapRequired && form.equipmentIds.length > 0 && form.overlapReason.trim().length < 3
      ? overlapMessage
      : undefined;
  useEffect(() => {
    if (overlapError) focusFirstInvalidField({ 'maintenance-overlap': overlapError });
  }, [overlapError]);
  return { overlapError, error: overlapRequired ? null : error };
}

export function MaintenancePlanDialog({
  open,
  notice,
  onOpenChange,
  templates,
  initial,
  prefill,
  onSubmitted,
  onSaved,
  onCreated,
}: MaintenancePlanDialogProps): ReactElement {
  const controller = useMaintenancePlanForm({
    onOpenChange,
    templates,
    initial,
    prefill,
    onSubmitted,
    onSaved,
    onCreated,
  });
  const { form, setForm, fieldErrors, isPending, submit } = controller;
  const isRevision = Boolean(initial);
  const { overlapError, error } = usePlanErrors(controller.error, form);

  const fields = (
    <>
      {notice && (
        <p role="note" className="text-sm text-muted-foreground">
          {notice}
        </p>
      )}
      <MaintenancePlanScopeFields controller={controller} templates={templates} initial={initial} />
      <MaintenancePlanScheduleFields form={form} setForm={setForm} fieldErrors={fieldErrors} />
      <MaintenancePlanEquipmentFieldset
        site={controller.site}
        clientOption={controller.clientOption}
        form={form}
        setForm={setForm}
        fieldErrors={fieldErrors}
      />
      <MaintenancePlanNotesFields
        form={form}
        setForm={setForm}
        fieldErrors={fieldErrors}
        isRevision={isRevision}
        overlapError={overlapError}
      />
    </>
  );
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title={initial ? 'Wartungsplan überarbeiten' : 'Wartungsplan anlegen'}
      description="Der Plan gilt für genau einen Kunden und Einsatzort. Spätere Änderungen erzeugen eine neue Revision und verändern frühere Fälligkeiten nicht rückwirkend."
      showDescriptionOnPhone
      size="form"
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          sections: [{ fields }],
          onSubmit(event) {
            submit();
            // Keep focus in the form when its submit becomes disabled. Enter keeps the current field.
            if (document.activeElement === event.currentTarget.querySelector('button[type="submit"]')) {
              const retryField = event.currentTarget.elements.namedItem(
                isRevision ? 'maintenance-reason' : 'maintenance-overlap',
              );
              if (retryField instanceof HTMLElement) retryField.focus();
            }
          },
          submit: { label: initial ? 'Neue Revision speichern' : 'Wartungsplan anlegen', pending: isPending },
          error,
        },
      }}
    />
  );
}
