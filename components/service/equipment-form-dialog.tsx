'use client';

import type { ReactElement, ReactNode } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-body';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  EQUIPMENT_CATEGORIES,
  EQUIPMENT_CATEGORY_LABELS,
  EQUIPMENT_STATE_LABELS,
  EQUIPMENT_SUBTYPE_LABELS,
  EQUIPMENT_SUBTYPES_BY_CATEGORY,
  type EquipmentCategory,
  type EquipmentDetail,
  type EquipmentRow,
  type EquipmentState,
} from '@/lib/installed-equipment/types';
import { keepFocusOffSubmit } from '@/lib/ui/submit-focus';
import type { EquipmentCarryOverController } from './equipment-carry-over';
import {
  EquipmentAssignmentFields,
  EquipmentTechnicalFields,
  EquipmentWarrantyFields,
} from './equipment-form-sections';
import type { EquipmentFormMode } from './equipment-form-state';
import {
  useEquipmentForm,
  type EquipmentCreateSubmission,
  type EquipmentFormController,
} from './use-equipment-form';

export type { EquipmentCreateSubmission, EquipmentPendingDraft } from './use-equipment-form';

type EquipmentFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: EquipmentFormMode;
  initial?: EquipmentDetail | null;
  /**
   * Create from a list (feedback canon): the dialog closes at once and the
   * caller renders the pending row until `result` settles. Without it a
   * create navigates to the new record.
   */
  onSubmitted?: (submission: EquipmentCreateSubmission) => void;
  /** Edit settled by the caller (a live-view refresh) instead of a route refresh. */
  onSaved?: () => void;
  /**
   * A replacement's choice per running plan and component and the section that
   * shows it. EquipmentReplaceDialog passes both, so the list, which every
   * route's skeleton loads, never bundles the carry-over UI.
   */
  carryOver?: {
    controller: EquipmentCarryOverController;
    render: (showErrors: boolean) => ReactElement | null;
    /** The ended plans that can be renewed after saving the replacement. */
    result?: ReactNode;
    /** Takes the saved successor; true keeps the dialog open on its result instead of opening the successor. */
    onReplaced?: (successor: EquipmentRow, replacementKey: string) => boolean;
  };
};

function EquipmentCategoryField({
  controller,
  mode,
}: {
  controller: EquipmentFormController;
  mode: EquipmentFormMode;
}): ReactElement {
  const { form, setForm } = controller;
  // A successor takes the predecessor's parent (replace_installed_equipment), so a
  // replacement keeps the predecessor's component-or-not category class.
  const categoryOptions =
    mode === 'replace'
      ? EQUIPMENT_CATEGORIES.filter(
          (category) => (category === 'system_component') === Boolean(form.parentEquipmentId),
        )
      : EQUIPMENT_CATEGORIES;
  return (
    <Field density="form" label="Kategorie" htmlFor="equipment-category">
      <Select
        value={form.category}
        onValueChange={(value: EquipmentCategory) =>
          setForm((current) => ({
            ...current,
            category: value,
            subtype: null,
            ...(value === 'system_component' ? {} : { parentEquipmentId: null }),
          }))
        }
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {categoryOptions.map((category) => (
            <SelectItem key={category} value={category}>
              {EQUIPMENT_CATEGORY_LABELS[category]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

// Stays in this file: the subtype Select is registered here as a bounded
// runtime choice (lib/ui/select-registry.test.ts).
function EquipmentSubtypeField({ controller }: { controller: EquipmentFormController }): ReactElement {
  const { form, updateField } = controller;
  const subtypeOptions = EQUIPMENT_SUBTYPES_BY_CATEGORY[form.category];
  return (
    <Field density="form" label="Untertyp" htmlFor="equipment-subtype">
      <Select
        value={form.subtype ?? 'none'}
        onValueChange={(value) => {
          if (value === 'none') {
            updateField('subtype', null);
            return;
          }
          const subtype = subtypeOptions.find((option) => option === value);
          if (subtype) updateField('subtype', subtype);
        }}
        disabled={subtypeOptions.length === 0}
      >
        <SelectTrigger>
          <SelectValue placeholder="Nicht angegeben" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">Nicht angegeben</SelectItem>
          {subtypeOptions.map((subtype) => (
            <SelectItem key={subtype} value={subtype}>
              {EQUIPMENT_SUBTYPE_LABELS[subtype]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

function EquipmentClassificationFields({
  controller,
  mode,
}: {
  controller: EquipmentFormController;
  mode: EquipmentFormMode;
}): ReactElement {
  const { form, updateField, fieldErrors, clientOption, parentOptions } = controller;
  const location = (
    <Field density="form" label="Position am Einsatzort" htmlFor="equipment-location">
      <Input
        value={form.locationDetail ?? ''}
        onChange={(event) => updateField('locationDetail', event.target.value)}
        placeholder="z. B. Heizraum, Keller"
      />
    </Field>
  );
  return (
    <>
      <FormPair>
        <EquipmentCategoryField controller={controller} mode={mode} />
        <EquipmentSubtypeField controller={controller} />
      </FormPair>
      {form.category === 'system_component' && (
        <Field
          density="form"
          label="Übergeordnete Anlage"
          htmlFor="equipment-parent"
          required
          error={fieldErrors.parentEquipmentId}
        >
          <SearchableSelect
            value={form.parentEquipmentId ?? ''}
            disabled={mode === 'replace'}
            onChange={(value) => updateField('parentEquipmentId', value || null)}
            options={parentOptions}
            loading={clientOption.loading}
            loadFailure={clientOption.loadFailure}
            placeholder="Anlage auswählen"
            searchPlaceholder="Anlage suchen…"
          />
        </Field>
      )}
      {mode === 'edit' ? (
        location
      ) : (
        <FormPair>
          <Field density="form" label="Aktueller Zustand" htmlFor="equipment-state">
            <Select value={form.state} onValueChange={(value: EquipmentState) => updateField('state', value)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(['unknown', 'active', 'inactive'] as const).map((state) => (
                  <SelectItem key={state} value={state}>
                    {EQUIPMENT_STATE_LABELS[state]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {location}
        </FormPair>
      )}
    </>
  );
}

/** Why an edit or a replacement happens; both require it. */
function EquipmentReasonField({ controller }: { controller: EquipmentFormController }): ReactElement {
  const { form, updateField, fieldErrors } = controller;
  return (
    <Field
      density="form"
      label="Grund der Änderung"
      htmlFor="equipment-reason"
      required
      error={fieldErrors.reason}
    >
      <Textarea
        value={form.reason ?? ''}
        onChange={(event) => updateField('reason', event.target.value)}
        placeholder="Warum wird diese Änderung vorgenommen?"
      />
    </Field>
  );
}

/** The dialog's title and description: the mode's, or a replacement's result once it shows. */
function dialogCopy(mode: EquipmentFormMode, showsResult: boolean): { title: string; description: string } {
  if (showsResult) {
    return {
      title: 'Anlage ersetzt',
      description:
        'Die neue Anlage ist angelegt. Für jeden beendeten Wartungsplan kannst du jetzt einen neuen Vertrag anlegen, vorausgefüllt aus dem alten.',
    };
  }
  if (mode === 'replace') {
    return {
      title: 'Anlage ersetzen',
      description:
        'Die bisherige Anlage und ihre Historie bleiben erhalten. Die neue Anlage erhält eine eigene Nummer.',
    };
  }
  return {
    title: mode === 'create' ? 'Anlage erfassen' : 'Anlagendaten bearbeiten',
    description:
      mode === 'edit'
        ? 'Kunde und Einsatzort bleiben bei der Änderung gleich.'
        : 'Ordne die Anlage einem vorhandenen Kunden und Einsatzort zu.',
  };
}

export function EquipmentFormDialog({
  open,
  onOpenChange,
  mode,
  initial,
  onSubmitted,
  onSaved,
  carryOver,
}: EquipmentFormDialogProps): ReactElement {
  const controller = useEquipmentForm({
    onOpenChange,
    mode,
    initial,
    onSubmitted,
    onSaved,
    carryOver: carryOver?.controller,
    onReplaced: carryOver?.onReplaced,
  });
  const { form, updateField, isPending, handleSubmit } = controller;
  const result = carryOver?.result;
  const choices = mode === 'replace' && carryOver?.render(controller.attempted);
  const { title, description } = dialogCopy(mode, Boolean(result));

  return (
    <DialogLayout
      dismissal={result ? 'saved' : undefined}
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      showDescriptionOnPhone={mode === 'replace'}
      size="form"
      state={
        result
          ? {
              kind: 'ready',
              content: result,
              action: { label: 'Zum Nachfolger', onClick: () => onOpenChange(false) },
            }
          : {
              kind: 'form',
              form: {
                kind: 'ready',
                sections: [
                  {
                    fields: (
                      <>
                        <EquipmentAssignmentFields controller={controller} mode={mode} />
                        <EquipmentClassificationFields controller={controller} mode={mode} />
                        <EquipmentTechnicalFields form={form} updateField={updateField} mode={mode} />
                        <EquipmentWarrantyFields
                          form={form}
                          updateField={updateField}
                          fieldErrors={controller.fieldErrors}
                          refusedDates={controller.refusedDates}
                        />
                        {mode !== 'create' && <EquipmentReasonField controller={controller} />}
                      </>
                    ),
                  },
                  ...(choices ? [{ title: 'Wartungspläne und Komponenten', fields: choices }] : []),
                ],
                error: controller.error,
                onSubmit(event) {
                  void handleSubmit();
                  // The current state is a menu, so the phone's keyboard stays closed.
                  keepFocusOffSubmit(
                    event.currentTarget,
                    mode === 'create' ? 'equipment-state' : 'equipment-reason',
                  );
                },
                submit: {
                  label: mode === 'replace' ? 'Nachfolger anlegen' : 'Speichern',
                  pending: isPending,
                },
              },
            }
      }
    />
  );
}
