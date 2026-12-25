'use client';

import { SettingsCheckboxWithNote } from '@/components/settings/settings-checkbox-with-note';
import {
  BREAK_FIELDS,
  BREAK_GROUP,
  BREAK_READ_GROUP,
  BREAK_SUBMIT,
  BreakRuleFrame,
  SECOND_STEP_LABEL,
  SECOND_STEP_NOTE_ID,
  secondStepNote,
} from '@/components/settings/time-settings-parts';
import { useSavedValues } from '@/components/settings/use-saved-values';
import type { FormGroupProps } from '@/components/shared/form-body';
import { useBanner } from '@/components/ui/banner';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ListCheckbox } from '@/components/ui/list-checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useServerAction } from '@/hooks/use-server-action';
import { NOTHING_TO_SAVE } from '@/lib/settings/save-answers';
import { updateTimeTrackingSettings } from '@/lib/time-tracking/settings-actions';
import {
  BREAK_MODE_OPTIONS,
  breakPolicyFormValues,
  timeTrackingSettingsSchema,
  type TimeTrackingSettingsValues,
} from '@/lib/time-tracking/break-rule-form';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { describeFailure } from '@werkflow/copy/action-messages';

const ERROR_MESSAGES = {
  org_not_found: 'Die aktive Organisation konnte nicht gefunden werden.',
  not_authorized: 'Nur Admins können diese Regeln ändern.',
  invalid_input: 'Bitte prüfe die Pausenregeln.',
  update_failed: 'Die Zeiterfassungsregeln konnten nicht gespeichert werden.',
} satisfies Record<string, string>;

type MinutesKey = keyof typeof BREAK_FIELDS.minutes;
const FIELD_IDS = {
  breakMode: 'break-rule-mode',
  autoBreakThresholdMinutes: 'break-rule-threshold',
  autoBreakDurationMinutes: 'break-rule-duration',
  secondStepThresholdMinutes: 'break-rule-second-threshold',
  secondStepDurationMinutes: 'break-rule-second-duration',
} as const satisfies Record<MinutesKey | 'breakMode', string>;

/** The first problem of each field by its control, in the order the fields stand. */
type Errors = Readonly<Record<string, string | undefined>>;
type Values = { form: TimeTrackingSettingsValues; errors: Errors; failure: string | null };

function errorsOf(form: TimeTrackingSettingsValues): Errors {
  const issues = timeTrackingSettingsSchema.safeParse(form).error?.issues ?? [];
  return Object.fromEntries(
    Object.entries(FIELD_IDS).map(([key, id]) => [
      id,
      issues.find((issue) => issue.path[0] === key)?.message,
    ]),
  );
}
const isRefused = (errors: Errors) => Object.values(errors).some(Boolean);

function BreakModeField({
  mode,
  disabled,
  onChange,
}: {
  mode: TimeTrackingSettingsValues['breakMode'];
  disabled: boolean;
  onChange: (mode: TimeTrackingSettingsValues['breakMode']) => void;
}) {
  return (
    <Field
      density="form"
      label={BREAK_FIELDS.mode.label}
      required
      htmlFor={FIELD_IDS.breakMode}
      description={BREAK_MODE_OPTIONS.find((option) => option.value === mode)?.description}
    >
      <Select
        disabled={disabled}
        value={mode}
        onValueChange={(value) => onChange(value === 'automatic' ? 'automatic' : 'manual')}
      >
        <SelectTrigger id={FIELD_IDS.breakMode}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {BREAK_MODE_OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

function BreakRuleFields({
  values: { form, errors },
  update,
  saving,
  canEdit,
  startsWithSave,
}: {
  values: Values;
  update: (patch: Partial<TimeTrackingSettingsValues>) => void;
  saving: boolean;
  canEdit: boolean;
  /** The second step is off in the saved rule: switching it on starts with the save. */
  startsWithSave: boolean;
}) {
  const manual = form.breakMode !== 'automatic';
  return (
    <BreakRuleFrame
      canEdit={canEdit}
      mode={
        <BreakModeField
          mode={form.breakMode}
          disabled={!canEdit || saving}
          onChange={(breakMode) => update({ breakMode })}
        />
      }
      secondStep={
        <SettingsCheckboxWithNote
          label={SECOND_STEP_LABEL}
          note={secondStepNote(startsWithSave)}
          noteId={SECOND_STEP_NOTE_ID}
          checkbox={
            <ListCheckbox
              checked={form.secondStepEnabled}
              // The switch stays available in manual mode: an invalid second step can be switched off there.
              disabled={!canEdit || saving}
              aria-describedby={SECOND_STEP_NOTE_ID}
              onCheckedChange={(checked) => update({ secondStepEnabled: checked === true })}
            />
          }
        />
      }
      minutes={(key, { label, required, description }) => {
        const secondStep = key === 'secondStepThresholdMinutes' || key === 'secondStepDurationMinutes';
        return (
          <Field
            density="form"
            label={label}
            required={required ?? false}
            description={description}
            htmlFor={FIELD_IDS[key]}
            error={errors[FIELD_IDS[key]]}
          >
            <Input
              inputMode="numeric"
              value={form[key]}
              onChange={(event) => update({ [key]: Number(event.target.value.replace(/[^0-9]/g, '') || 0) })}
              // Read-only and not disabled while it saves, so the field keeps the focus.
              readOnly={saving}
              disabled={!canEdit || manual || (secondStep && !form.secondStepEnabled)}
            />
          </Field>
        );
      }}
    />
  );
}

/**
 * How breaks are booked: the Admin's form, Büro's values to read. New saved rules, such as another admin's
 * save, start the form anew.
 */
export function useBreakRuleGroup({
  settings,
  canEdit,
}: {
  settings: TimeTrackingSettingsValues;
  canEdit: boolean;
}): FormGroupProps<typeof BREAK_GROUP.id> {
  const { showBanner } = useBanner();
  const saved = JSON.stringify(settings);
  const { values, change } = useSavedValues<Values>(saved, () => ({
    form: settings,
    errors: {},
    failure: null,
  }));
  const { form, errors, failure } = values;
  const { run, isPending } = useServerAction(updateTimeTrackingSettings);

  const submit = async () => {
    const found = errorsOf(form);
    change({ errors: found });
    if (focusFirstInvalidField(found)) return;
    if (JSON.stringify(form) === saved) {
      showBanner(NOTHING_TO_SAVE);
      return;
    }
    change({ failure: null });
    const result = await run(form).catch(() => null);
    if (result?.success) {
      // The action's response renders the route with the saved rules.
      change({ form: breakPolicyFormValues(result.policy) });
      showBanner({ message: 'Die Regeln für die Zeiterfassung wurden gespeichert.', variant: 'success' });
      return;
    }
    if (result?.error === 'no_changes') showBanner(NOTHING_TO_SAVE);
    else
      change({
        failure: describeFailure(
          result?.error ?? 'update_failed',
          ERROR_MESSAGES,
          ERROR_MESSAGES.update_failed,
        ),
      });
  };

  const fields = (
    <BreakRuleFields
      values={values}
      update={(patch) => {
        const next = { ...form, ...patch };
        // Once a save was refused, each change says at once whether it helped.
        change({ form: next, errors: isRefused(errors) ? errorsOf(next) : errors });
      }}
      saving={isPending}
      canEdit={canEdit}
      startsWithSave={!settings.secondStepEnabled}
    />
  );
  if (!canEdit) return { ...BREAK_READ_GROUP, state: { kind: 'read', content: fields } };
  return {
    ...BREAK_GROUP,
    state: {
      kind: 'ready',
      sections: [{ fields }],
      submit: { ...BREAK_SUBMIT, pending: isPending, pendingLabel: 'Speichert…' },
      error: failure,
      onSubmit: () => void submit(),
    },
  };
}
