'use client';

import type { ReactElement } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import type { MaintenancePlanItem, MaintenanceTemplateOption } from '@/lib/maintenance/types';
import type { MaintenancePlanFormState } from './maintenance-plan-form-state';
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
  const { form, setForm, fieldErrors, error, isPending, submit } = controller;
  const isRevision = Boolean(initial);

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
        isRevision={isRevision}
      />
      <MaintenancePlanNotesFields
        form={form}
        setForm={setForm}
        fieldErrors={fieldErrors}
        isRevision={isRevision}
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
            // Keep focus near the submit when it becomes disabled. The start status is a menu, so the
            // phone's keyboard stays closed. Enter keeps the current field.
            if (document.activeElement === event.currentTarget.querySelector('button[type="submit"]')) {
              const retryField = event.currentTarget.elements.namedItem(
                isRevision ? 'maintenance-reason' : 'maintenance-status',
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
