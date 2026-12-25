'use client';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-body';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SearchableSelect } from '@/components/ui/searchable-select';

import { clearFieldErrors, lifecycleForm, retryWhileStale } from './personnel-lifecycle-form';
import { REQUIREMENT_TYPES } from './personnel-lifecycle-options';
import type {
  PersonnelLifecyclePlan,
  PersonnelLifecycleRequirements,
} from './use-personnel-lifecycle-onboarding';
import type { PersonnelLifecycleController } from './use-personnel-lifecycle-view';

type PersonnelLifecyclePlanDialogProps = {
  lifecycle: PersonnelLifecycleController;
  plan: PersonnelLifecyclePlan;
};

function PersonnelLifecyclePlanFields({ lifecycle, plan }: PersonnelLifecyclePlanDialogProps) {
  const { data, isPending, fieldErrors } = lifecycle;
  return (
    <>
      <Field density="form" label="Bezeichnung" htmlFor="plan-name" required error={fieldErrors['plan-name']}>
        <Input
          value={plan.planName}
          onChange={(event) => {
            clearFieldErrors(lifecycle, 'plan-name');
            plan.setPlanName(event.target.value);
          }}
          disabled={isPending}
        />
      </Field>
      <FormPair>
        <Field density="form" label="Vorlage" htmlFor="onboarding-plan-template">
          <SearchableSelect
            options={[
              { value: '', label: 'Ohne Vorlage' },
              ...data.templates.map((template) => ({
                value: template.currentVersionId,
                label: `${template.name} · Version ${template.currentVersionNumber}`,
              })),
            ]}
            value={plan.planTemplateVersionId}
            onChange={plan.setPlanTemplateVersionId}
            searchPlaceholder="Vorlage suchen…"
            disabled={isPending}
          />
        </Field>
        <Field density="form" label="Zieldatum" htmlFor="onboarding-plan-target-date">
          <DatePicker
            value={plan.planStartDate}
            onChange={plan.setPlanStartDate}
            disabled={isPending}
            ariaLabel="Zieldatum"
          />
        </Field>
      </FormPair>
      {data.templates.length === 0 ? (
        <p className="text-xs text-muted-foreground">Keine veröffentlichte Vorlage. Der Plan startet leer.</p>
      ) : null}
    </>
  );
}

export function PersonnelLifecyclePlanDialog({ lifecycle, plan }: PersonnelLifecyclePlanDialogProps) {
  return (
    <DialogLayout
      open={plan.planOpen}
      onOpenChange={plan.setPlanOpen}
      title="Onboardingplan anlegen"
      description="Du kannst leer beginnen oder eine veröffentlichte Vorlage als bearbeitbare Kopie verwenden. Bestandsdaten gelten nie automatisch als erledigt."
      state={{
        kind: 'form',
        ...retryWhileStale(lifecycle),
        form: lifecycleForm(lifecycle, {
          fields: <PersonnelLifecyclePlanFields lifecycle={lifecycle} plan={plan} />,
          submit: { label: 'Plan anlegen', pendingLabel: 'Wird angelegt…' },
          onSubmit: plan.submitPlan,
        }),
      }}
    />
  );
}

type PersonnelLifecycleRequirementDialogProps = {
  lifecycle: PersonnelLifecycleController;
  requirements: PersonnelLifecycleRequirements;
};

function RequirementCheckbox({
  id,
  label,
  checked,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(value) => onChange(value === true)}
        disabled={disabled}
      />
      <Label htmlFor={id} className="text-sm font-normal">
        {label}
      </Label>
    </div>
  );
}

function PersonnelLifecycleRequirementFields({
  lifecycle,
  requirements,
}: PersonnelLifecycleRequirementDialogProps) {
  const { isPending, fieldErrors } = lifecycle;
  return (
    <>
      <Field density="form" label="Art" htmlFor="onboarding-requirement-type">
        <SearchableSelect
          options={REQUIREMENT_TYPES}
          value={requirements.requirementType}
          onChange={(value) => {
            const nextType = REQUIREMENT_TYPES.find((option) => option.value === value);
            if (nextType) requirements.setRequirementType(nextType.value);
          }}
          searchPlaceholder="Art suchen…"
          disabled={isPending}
        />
      </Field>
      <Field
        density="form"
        label="Titel"
        htmlFor="requirement-title"
        required
        error={fieldErrors['requirement-title']}
      >
        <Input
          value={requirements.requirementTitle}
          onChange={(event) => {
            clearFieldErrors(lifecycle, 'requirement-title');
            requirements.setRequirementTitle(event.target.value);
          }}
          disabled={isPending}
        />
      </Field>
      <RequirementCheckbox
        id="requirement-required"
        label="Erforderlich"
        checked={requirements.requirementRequired}
        onChange={requirements.setRequirementRequired}
        disabled={isPending}
      />
      <RequirementCheckbox
        id="requirement-blocks-access"
        label="Blockiert die Zugangsaktivierung"
        checked={requirements.requirementBlocksAccess}
        onChange={requirements.setRequirementBlocksAccess}
        disabled={isPending}
      />
    </>
  );
}

export function PersonnelLifecycleRequirementDialog({
  lifecycle,
  requirements,
}: PersonnelLifecycleRequirementDialogProps) {
  return (
    <DialogLayout
      open={requirements.requirementOpen}
      onOpenChange={requirements.setRequirementOpen}
      title="Anforderung ergänzen"
      description="Die Anforderung verweist später auf vorhandene Nachweise. Sie kopiert keine Fachdaten."
      state={{
        kind: 'form',
        ...retryWhileStale(lifecycle),
        form: lifecycleForm(lifecycle, {
          fields: <PersonnelLifecycleRequirementFields lifecycle={lifecycle} requirements={requirements} />,
          submit: { label: 'Speichern', pendingLabel: 'Wird gespeichert…' },
          onSubmit: requirements.submitRequirement,
        }),
      }}
    />
  );
}
